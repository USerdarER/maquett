import type { Building, RoofShape } from "../scene/buildings";
import type { BBox, Projection } from "./types";

export type BuildingOptions = {
  /** Vertical offset above terrain in metres (Simple-3D-Buildings parts). */
  baseY?: number;
  /** Explicit metric height. When set, overrides floors derivation. */
  height?: number;
  /** Roof cap shape (Phase C extends to parents under `detail.roofShapes`). */
  roofShape?: RoofShape;
  /** Cap height in metres. */
  roofHeight?: number;
  /**
   * Courtyards (ADR-036, made unconditional in ADR-039): inner ring
   * lon/lat footprints. Projected to world XZ inside `polygonToBuilding`
   * and stashed on `Building.holes`. Sanitised the same way as the
   * outer ring (closing-duplicate strip, <3-vertex drop). Caller passes
   * `[]` or omits to skip.
   */
  holes?: Array<Array<[number, number]>>;
  /**
   * Phase C (ADR-036) ridge / slope direction in degrees, 0 = along world X.
   * Stashed on `Building.roofDirection` for the renderer to consume.
   */
  roofDirection?: number;
  /**
   * Phase C (ADR-036) terrain hug flag. Stashed on `Building.terrainHug`
   * so the polygon-extrusion path knows to per-vertex sample `getHeight`.
   */
  terrainHug?: boolean;
};

const MIN_FOOTPRINT = 0.5; // world metres; discard degenerate buildings below this

const METRES_PER_DEG_LAT = 110_540;
const METRES_PER_DEG_LON_AT_EQUATOR = 111_320;

/**
 * Build a linear projection from a WGS84 bounding box to world XZ in metres.
 * 1 world unit == 1 metre, origin at the bbox NW corner.
 *
 * Convention: +X is east (lon increasing → X increasing), +Z is south (lat
 * increasing → Z DECREASING). The camera leans toward +Z, so on-screen +Z
 * is the bottom — south at the bottom, north at the top, matching the
 * static "N ↑" compass.
 *
 * Uses an equirectangular approximation with metres-per-degree evaluated at
 * the bbox centre latitude. Accurate to <0.5 % across a 1–2 km bbox.
 */
export function bboxToProjection(bbox: BBox): Projection {
  const centreLat = (bbox.north + bbox.south) / 2;
  const metresPerDegLon = METRES_PER_DEG_LON_AT_EQUATOR * Math.cos((centreLat * Math.PI) / 180);
  const lonSpan = bbox.east - bbox.west;
  const latSpan = bbox.north - bbox.south;
  return {
    west: bbox.west,
    north: bbox.north,
    scaleX: metresPerDegLon,
    scaleZ: METRES_PER_DEG_LAT,
    worldWidth: Math.max(1, lonSpan * metresPerDegLon),
    worldHeight: Math.max(1, latSpan * METRES_PER_DEG_LAT),
  };
}

/**
 * Project a WGS84 lon/lat coordinate to [worldX, worldZ] in metres from the
 * bbox NW corner (1 world unit == 1 metre, per ADR-012).
 * Z increases southward (lat increasing → Z decreasing) so the on-screen
 * top of the model corresponds to the geographic north of the bbox.
 */
export function lonLatToWorld(
  lon: number,
  lat: number,
  proj: Projection,
): [number, number] {
  const x = (lon - proj.west) * proj.scaleX;
  const z = (proj.north - lat) * proj.scaleZ;
  return [x, z];
}

/**
 * Compute the approximate width and height of a bbox in metres using the
 * haversine formula. Useful for dimension readouts and size validation.
 */
export function bboxMetres(bbox: BBox): { width: number; height: number } {
  const R = 6_371_000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const lat = (bbox.north + bbox.south) / 2;
  const width =
    R *
    Math.abs(toRad(bbox.east - bbox.west)) *
    Math.cos(toRad(lat));
  const height = R * Math.abs(toRad(bbox.north - bbox.south));
  return { width, height };
}

/**
 * Convert a GeoJSON polygon exterior ring (array of [lon, lat] pairs) to a
 * Maquett Building.
 *
 * Strategy:
 *  1. Project every ring vertex to world XZ — this becomes the building's
 *     true polygon footprint, used downstream by ExtrudeGeometry.
 *  2. Compute centroid (`x`, `z`) and axis-aligned extents (`w`, `d`) for
 *     compatibility with the Draw tool, selection raycast fallbacks, and any
 *     code that needs a rectangular handle on the building.
 *
 * Buildings whose bbox dimension < MIN_FOOTPRINT are discarded (returns null).
 * Floor count is derived from the provided tag values; falls back to defaultFloors.
 *
 * The returned `footprint` is open (last vertex != first); ExtrudeGeometry's
 * Shape closes it implicitly, and a duplicated vertex causes a degenerate edge.
 */
export function polygonToBuilding(
  ring: Array<[number, number]>,
  proj: Projection,
  tags: Record<string, string>,
  defaultFloors: number,
  options?: BuildingOptions,
): Building | null {
  if (ring.length < 3) return null;

  const FLOOR_HEIGHT = 3.2;

  // Project all vertices and drop a closing duplicate if present.
  const projected: Array<[number, number]> = ring.map(([lon, lat]) =>
    lonLatToWorld(lon, lat, proj),
  );
  if (projected.length >= 2) {
    const first = projected[0];
    const last = projected[projected.length - 1];
    if (first[0] === last[0] && first[1] === last[1]) projected.pop();
  }
  if (projected.length < 3) return null;

  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  let sumX = 0;
  let sumZ = 0;

  for (const [wx, wz] of projected) {
    if (wx < minX) minX = wx;
    if (wx > maxX) maxX = wx;
    if (wz < minZ) minZ = wz;
    if (wz > maxZ) maxZ = wz;
    sumX += wx;
    sumZ += wz;
  }

  const n = projected.length;
  const cx = sumX / n;
  const cz = sumZ / n;
  const w = maxX - minX;
  const d = maxZ - minZ;

  if (w < MIN_FOOTPRINT || d < MIN_FOOTPRINT) return null;

  // When the importer hands us an explicit metric height (Simple-3D-Buildings
  // part), bypass the tag-driven floors derivation entirely.
  const explicitHeight = options?.height;
  let floors = defaultFloors;
  if (explicitHeight && explicitHeight > 0) {
    floors = Math.max(1, Math.round(explicitHeight / FLOOR_HEIGHT));
  } else if (tags["building:height"]) {
    const metres = parseFloat(tags["building:height"]);
    if (Number.isFinite(metres) && metres > 0) {
      floors = Math.max(1, Math.round(metres / FLOOR_HEIGHT));
    }
  } else if (tags["height"]) {
    const metres = parseFloat(tags["height"]);
    if (Number.isFinite(metres) && metres > 0) {
      floors = Math.max(1, Math.round(metres / FLOOR_HEIGHT));
    }
  } else if (tags["building:levels"]) {
    const levels = parseInt(tags["building:levels"], 10);
    if (Number.isFinite(levels) && levels > 0) {
      floors = Math.min(80, levels);
    }
  }

  const out: Building = {
    id: crypto.randomUUID(),
    x: cx,
    z: cz,
    w,
    d,
    floors,
    footprint: projected,
  };
  if (options?.baseY && options.baseY > 0) out.baseY = options.baseY;
  if (explicitHeight && explicitHeight > 0) out.height = explicitHeight;
  if (options?.roofShape) out.roofShape = options.roofShape;
  if (options?.roofHeight && options.roofHeight > 0) out.roofHeight = options.roofHeight;
  // Phase C (ADR-036): project + sanitise hole rings the same way as the
  // outer ring (closing-duplicate strip, <3-vertex drop). The output sits
  // on Building.holes for `THREE.Shape.holes` to consume.
  if (options?.holes && options.holes.length > 0) {
    const projectedHoles: Array<Array<[number, number]>> = [];
    for (const holeLonLat of options.holes) {
      if (holeLonLat.length < 3) continue;
      const ring: Array<[number, number]> = holeLonLat.map(([lon, lat]) =>
        lonLatToWorld(lon, lat, proj),
      );
      if (ring.length >= 2) {
        const first = ring[0];
        const last = ring[ring.length - 1];
        if (first[0] === last[0] && first[1] === last[1]) ring.pop();
      }
      if (ring.length >= 3) projectedHoles.push(ring);
    }
    if (projectedHoles.length > 0) out.holes = projectedHoles;
  }
  if (options?.roofDirection !== undefined && Number.isFinite(options.roofDirection)) {
    out.roofDirection = options.roofDirection;
  }
  if (options?.terrainHug) out.terrainHug = true;
  return out;
}
