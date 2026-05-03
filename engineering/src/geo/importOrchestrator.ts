import polygonClipping from "polygon-clipping";
import { bboxToProjection, lonLatRingToWorld } from "./coordinateConvert";
import { fetchElevationGrid } from "./elevationImport";
import { isTimeoutError } from "./httpClient";
import {
  fetchOsmData,
  osmFeaturesToBuildings,
  osmFeaturesToRoadPaths,
  osmFeaturesToLandscape,
  osmFeaturesToTrees,
  pointInRing,
  clipPolylineToPolygon,
} from "./osmImport";
import { setPolygonClippingIntersection } from "../scene/terrainClip";
import { ImportError } from "./types";
import type { BBox, ImportedScene, Polygon } from "./types";

// Wire polygon-clipping into the terrainClip helpers. This module is only
// loaded when the user triggers an import (dynamic import per ADR-027), so
// the eager scene/* tree never pulls polygon-clipping into the cold bundle.
setPolygonClippingIntersection(polygonClipping.intersection);

/**
 * Coarse progress phase reported back to the UI while an import is running.
 *
 *   "elevation" — both fetches kicked off; elevation typically pending.
 *   "osm"       — elevation has resolved; OSM may still be in flight.
 *   "building"  — both fetches resolved; converting features → scene.
 *
 * Banner labels and step counters live in the consumer (App.tsx).
 */
export type ImportStep = "elevation" | "osm" | "building";

/**
 * Orchestrate all geo fetches for a bounding box and assemble an
 * ImportedScene ready to dispatch into the editor state.
 *
 * Fetch plan:
 *   - elevationGrid → 4 GET requests to Open-Meteo (10×10 grid, 25 pts/request)
 *   - osmData       → one POST to Overpass API
 *   The two are independent and run in parallel via Promise.all, cutting
 *   wall-clock by ~30-50% versus the previous sequential awaits.
 *
 * A single Projection is derived from the bbox and shared with all converters
 * so coordinate mapping is consistent throughout.
 *
 * `onProgress` is optional — when provided it fires at coarse phase
 * boundaries (see `ImportStep`). The callback may run multiple times for
 * the same step in pathological cases (e.g. retry); the consumer should
 * treat it as last-write-wins.
 *
 * Throws ImportError with a human-readable message on any failure.
 */
export async function importFromBbox(
  bbox: BBox,
  onProgress?: (step: ImportStep) => void,
  polygonLonLat?: Polygon,
): Promise<ImportedScene> {
  const proj = bboxToProjection(bbox);

  onProgress?.("elevation");

  // Each fetch carries its own catch → ImportError transform so whichever
  // promise loses the Promise.all race surfaces a user-readable message.
  // Attaching .catch up-front also means a late rejection on the loser
  // never bubbles up as an unhandled promise rejection.
  const elevationPromise = fetchElevationGrid(bbox).catch((err) => {
    throw new ImportError(
      isTimeoutError(err)
        ? "Elevation request timed out. Try a smaller area or try again later."
        : "Could not fetch elevation data. Check your connection and try again.",
      err,
    );
  });
  const osmPromise = fetchOsmData(bbox, polygonLonLat).catch((err) => {
    throw new ImportError(
      isTimeoutError(err)
        ? "OpenStreetMap request timed out. Try a smaller area or try again later."
        : "Could not fetch map data from OpenStreetMap. Check your connection and try again.",
      err,
    );
  });

  // Side effect: advance the banner to "osm" the moment elevation resolves
  // (OSM may still be in flight — that's fine; the step is a phase marker,
  // not a per-request counter). The inner .catch is a no-op so this side
  // effect never triggers an unhandled rejection — Promise.all below owns
  // the error path.
  elevationPromise.then(
    () => onProgress?.("osm"),
    () => {},
  );

  const [elevationGrid, osmData] = await Promise.all([elevationPromise, osmPromise]);

  onProgress?.("building");

  const buildings = osmFeaturesToBuildings(osmData, proj);
  const roadPaths = osmFeaturesToRoadPaths(osmData, proj);
  const landscape = osmFeaturesToLandscape(osmData, proj);
  const trees = osmFeaturesToTrees(osmData, proj);

  const polygon = polygonLonLat ? lonLatRingToWorld(polygonLonLat, proj) : undefined;

  // When a polygon is active:
  //   - drop any imported building whose footprint isn't fully inside
  //     (no half-buildings, no multi-polygon split logic);
  //   - drop any tree whose trunk point is outside;
  //   - clip road polylines to the polygon, splitting at every boundary
  //     crossing into one RoadPath per inside-interval (class preserved);
  //   - intersect each landscape area (park / water) with the polygon
  //     using polygon-clipping (Martinez-Rueda), emitting one area per
  //     outer ring of the result (kind preserved).
  // Buildings without a footprint are passed through — they can't appear
  // at import time, but the guard keeps this safe for any future
  // synthetic source.
  let filteredBuildings = buildings;
  let filteredTrees = trees;
  let filteredRoadPaths = roadPaths;
  let filteredLandscape = landscape;
  if (polygon && polygon.length >= 3) {
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const [x, z] of polygon) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;
    }
    const polyAabb: [number, number, number, number] = [minX, minZ, maxX, maxZ];
    filteredBuildings = buildings.filter(
      (b) =>
        !b.footprint ||
        b.footprint.length < 3 ||
        buildingFullyInsidePolygon(b.footprint, polygon, polyAabb),
    );
    filteredTrees = trees.filter((t) => pointInsidePolygon(t.x, t.z, polygon, polyAabb));
    filteredRoadPaths = roadPaths.flatMap((p) =>
      clipPolylineToPolygon(p.coords, polygon).map((coords) => ({
        coords,
        class: p.class,
      })),
    );
    const closedClipper = closeRing(polygon);
    filteredLandscape = landscape.flatMap((area) => {
      const closedSubject = closeRing(area.ring);
      const result = polygonClipping.intersection([[closedSubject]], [[closedClipper]]);
      const out: typeof landscape = [];
      for (const poly of result) {
        if (poly.length === 0) continue;
        const outer = poly[0];
        // polygon-clipping returns closed rings (last vertex == first);
        // strip the closing duplicate to match our open-ring convention.
        // Need >= 4 points (3 unique + closing) to form a valid polygon.
        if (outer.length < 4) continue;
        const open: Array<[number, number]> = [];
        for (let i = 0; i < outer.length - 1; i++) {
          open.push([outer[i][0], outer[i][1]]);
        }
        if (open.length < 3) continue;
        out.push({ kind: area.kind, ring: open });
      }
      return out;
    });
  }

  return {
    buildings: filteredBuildings,
    roadPaths: filteredRoadPaths,
    elevationGrid,
    worldWidth: proj.worldWidth,
    worldHeight: proj.worldHeight,
    landscape: filteredLandscape,
    trees: filteredTrees,
    bbox,
    polygon,
  };
}

function closeRing(ring: Array<[number, number]>): Array<[number, number]> {
  if (ring.length === 0) return ring;
  const [fx, fz] = ring[0];
  const [lx, lz] = ring[ring.length - 1];
  if (fx === lx && fz === lz) return ring;
  return [...ring, [fx, fz]];
}

function pointInsidePolygon(
  x: number,
  z: number,
  polygon: Array<[number, number]>,
  polyAabb: [number, number, number, number],
): boolean {
  if (x < polyAabb[0] || x > polyAabb[2] || z < polyAabb[1] || z > polyAabb[3]) return false;
  return pointInRing(x, z, polygon);
}

export function buildingFullyInsidePolygon(
  footprint: Array<[number, number]>,
  polygon: Array<[number, number]>,
  polyAabb: [number, number, number, number],
): boolean {
  for (const [x, z] of footprint) {
    if (x < polyAabb[0] || x > polyAabb[2] || z < polyAabb[1] || z > polyAabb[3]) return false;
    if (!pointInRing(x, z, polygon)) return false;
  }
  return true;
}
