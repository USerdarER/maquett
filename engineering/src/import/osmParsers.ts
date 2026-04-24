import type { OverpassElement, OverpassResult } from "./overpassClient";
import type { Building } from "../scene/buildings";
import type { Bbox } from "./geoTransform";
import { lngLatToWorld } from "./geoTransform";
import { TERRAIN_SIZE } from "../scene/terrain";

const FLOOR_HEIGHT = 3.2;
const DEFAULT_FLOORS = 3;

type LngLat = { lon: number; lat: number };

function wayGeometry(el: OverpassElement): LngLat[] | null {
  if (el.type !== "way" || !el.geometry || el.geometry.length < 3) return null;
  return el.geometry as LngLat[];
}

function axisAlignedBbox(
  pts: [number, number][]
): { cx: number; cz: number; w: number; d: number } | null {
  if (pts.length === 0) return null;
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const [x, z] of pts) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  const w = maxX - minX;
  const d = maxZ - minZ;
  if (w < 0.5 || d < 0.5) return null; // too small to render
  return { cx: (minX + maxX) / 2, cz: (minZ + maxZ) / 2, w, d };
}

export function parseBuildings(
  result: OverpassResult,
  bbox: Bbox
): Building[] {
  const buildings: Building[] = [];

  for (const el of result.elements) {
    const geo = wayGeometry(el);
    if (!geo) continue;

    const tags = el.type === "way" ? (el.tags ?? {}) : {};

    // Derive floor count from tags
    let floors = DEFAULT_FLOORS;
    const heightTag = tags["building:height"] ?? tags["height"];
    const levelsTag = tags["building:levels"];
    if (heightTag) {
      const h = parseFloat(heightTag);
      if (!isNaN(h) && h > 0) floors = Math.max(1, Math.round(h / FLOOR_HEIGHT));
    } else if (levelsTag) {
      const lvl = parseInt(levelsTag, 10);
      if (!isNaN(lvl) && lvl > 0) floors = lvl;
    }

    // Convert polygon nodes to world coords
    const worldPts: [number, number][] = geo.map(({ lon, lat }) =>
      lngLatToWorld(lon, lat, bbox)
    );

    const bb = axisAlignedBbox(worldPts);
    if (!bb) continue;

    // Clip to scene bounds
    if (
      bb.cx < 0 || bb.cx > TERRAIN_SIZE ||
      bb.cz < 0 || bb.cz > TERRAIN_SIZE
    ) continue;

    buildings.push({
      id: crypto.randomUUID(),
      x: bb.cx,
      z: bb.cz,
      w: Math.min(bb.w, TERRAIN_SIZE),
      d: Math.min(bb.d, TERRAIN_SIZE),
      floors,
    });
  }

  return buildings;
}

export function parseRoads(
  result: OverpassResult,
  bbox: Bbox
): Array<[number, number][]> {
  const paths: Array<[number, number][]> = [];

  for (const el of result.elements) {
    const geo = wayGeometry(el);
    if (!geo || geo.length < 2) continue;

    const pts: [number, number][] = geo.map(({ lon, lat }) =>
      lngLatToWorld(lon, lat, bbox)
    );

    // Keep only segments where at least one endpoint is inside the scene
    const clipped: [number, number][] = pts.filter(
      ([x, z]) => x >= 0 && x <= TERRAIN_SIZE && z >= 0 && z <= TERRAIN_SIZE
    );

    if (clipped.length >= 2) paths.push(clipped);
  }

  return paths;
}
