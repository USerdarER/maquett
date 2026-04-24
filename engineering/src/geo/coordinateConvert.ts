import type { Building } from "../scene/buildings";
import type { BBox, Projection } from "./types";

const WORLD_SIZE = 100;
const MIN_FOOTPRINT = 0.5; // world units; discard degenerate buildings below this

/**
 * Build a linear projection from a WGS84 bounding box to 0–100 world space.
 * At city-block scale (~200 m) Mercator distortion is negligible so we use
 * a simple linear mapping.
 */
export function bboxToProjection(bbox: BBox): Projection {
  const lonSpan = bbox.east - bbox.west;
  const latSpan = bbox.north - bbox.south;
  return {
    west: bbox.west,
    south: bbox.south,
    scaleX: lonSpan > 0 ? WORLD_SIZE / lonSpan : 1,
    scaleZ: latSpan > 0 ? WORLD_SIZE / latSpan : 1,
  };
}

/**
 * Project a WGS84 lon/lat coordinate to [worldX, worldZ] in 0–100 space.
 * Z increases northward (lat increasing → Z increasing).
 */
export function lonLatToWorld(
  lon: number,
  lat: number,
  proj: Projection,
): [number, number] {
  const x = (lon - proj.west) * proj.scaleX;
  const z = (lat - proj.south) * proj.scaleZ;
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
 * Maquett Building with an axis-aligned footprint.
 *
 * Strategy:
 *  1. Project all vertices to world XZ.
 *  2. Compute centroid and min/max extents.
 *  3. Return a Building with those dimensions.
 *
 * Buildings with either dimension < MIN_FOOTPRINT are discarded (returns null).
 * Floor count is derived from the provided tag values; falls back to defaultFloors.
 */
export function polygonToBuilding(
  ring: Array<[number, number]>,
  proj: Projection,
  tags: Record<string, string>,
  defaultFloors: number,
): Building | null {
  if (ring.length < 3) return null;

  const FLOOR_HEIGHT = 3.2;

  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  let sumX = 0;
  let sumZ = 0;

  for (const [lon, lat] of ring) {
    const [wx, wz] = lonLatToWorld(lon, lat, proj);
    if (wx < minX) minX = wx;
    if (wx > maxX) maxX = wx;
    if (wz < minZ) minZ = wz;
    if (wz > maxZ) maxZ = wz;
    sumX += wx;
    sumZ += wz;
  }

  const n = ring.length;
  const cx = sumX / n;
  const cz = sumZ / n;
  const w = maxX - minX;
  const d = maxZ - minZ;

  if (w < MIN_FOOTPRINT || d < MIN_FOOTPRINT) return null;

  // Height resolution: building:height (metres) → building:levels → default
  let floors = defaultFloors;
  if (tags["building:height"]) {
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

  return {
    id: crypto.randomUUID(),
    x: cx,
    z: cz,
    w,
    d,
    floors,
  };
}
