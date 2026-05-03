import { Earcut } from "three/src/extras/Earcut.js";

/**
 * One disjoint piece returned by `clipGridByPolygon`. `outer` is CCW; each
 * hole is CW (matches `polygon-clipping`'s convention). All rings are open
 * (no closing duplicate vertex), matching the rest of the codebase.
 */
export type ClippedPolygon = {
  outer: Array<[number, number]>;
  holes: Array<Array<[number, number]>>;
};

// Shape of polygon-clipping's intersection function (avoids a static import
// of `polygon-clipping` so terrain.ts can import these helpers without
// pulling the library into the eager bundle — ADR-027).
type Pair = [number, number];
type Ring = Pair[];
type Polygon = Ring[];
type MultiPolygon = Polygon[];
type PolygonClippingIntersection = (
  subject: MultiPolygon,
  clipper: MultiPolygon,
) => MultiPolygon;

let _intersectionFn: PolygonClippingIntersection | null = null;

/**
 * Wire `polygon-clipping`'s intersection function into the terrainClip
 * helpers. Called once from `importOrchestrator.ts` (a dynamically-imported
 * chunk that already pays the polygon-clipping bundle cost), so the eager
 * scene/* tree never statically imports the library. ADR-027.
 */
export function setPolygonClippingIntersection(
  fn: PolygonClippingIntersection,
): void {
  _intersectionFn = fn;
}

function intersect(
  subject: MultiPolygon,
  clipper: MultiPolygon,
): MultiPolygon {
  const fn = _intersectionFn;
  if (!fn) {
    throw new Error(
      "terrainClip: polygon-clipping not wired. Call setPolygonClippingIntersection (typically from importOrchestrator).",
    );
  }
  return fn(subject, clipper);
}

/**
 * Intersect a rectangular grid footprint with the user polygon. Returns
 * one piece per disjoint region; holes are preserved so the bottom face
 * can be earcut as a single solid.
 *
 * Inputs are open rings; output rings are also open.
 */
export function clipGridByPolygon(
  gridRect: Array<[number, number]>,
  polygon: Array<[number, number]>,
): ClippedPolygon[] {
  if (gridRect.length < 3 || polygon.length < 3) return [];
  const result = intersect([[closeRing(gridRect)]], [[closeRing(polygon)]]);
  const out: ClippedPolygon[] = [];
  for (const poly of result) {
    if (poly.length === 0) continue;
    const outer = openRing(poly[0]);
    if (outer.length < 3) continue;
    const holes: Array<Array<[number, number]>> = [];
    for (let i = 1; i < poly.length; i++) {
      const h = openRing(poly[i]);
      if (h.length >= 3) holes.push(h);
    }
    out.push({ outer, holes });
  }
  return out;
}

/**
 * Per-cell intersection of a small rectangular cell with the user polygon.
 * Returns the cell's clipped pieces (each a CCW outer ring, no holes —
 * grid cells are too small to contain a hole unless the user polygon
 * itself has one, which the MapPicker doesn't allow).
 */
export function clipCellByPolygon(
  cellRect: Array<[number, number]>,
  polygon: Array<[number, number]>,
): Array<Array<[number, number]>> {
  if (cellRect.length < 3 || polygon.length < 3) return [];
  const result = intersect([[closeRing(cellRect)]], [[closeRing(polygon)]]);
  const out: Array<Array<[number, number]>> = [];
  for (const poly of result) {
    if (poly.length === 0) continue;
    const outer = openRing(poly[0]);
    if (outer.length >= 3) out.push(outer);
  }
  return out;
}

/**
 * Triangulate a polygon (outer + optional holes) via Earcut. Returns flat
 * coords `[x, z, x, z, ...]` and triangle indices into them. Caller
 * computes Y separately (`getCarvedHeight` for the top, constant for the
 * bottom). Outer expected CCW, holes CW (matches `polygon-clipping`).
 */
export function triangulateClippedPolygon(
  outer: Array<[number, number]>,
  holes: Array<Array<[number, number]>>,
): { coords: number[]; indices: number[] } {
  const coords: number[] = [];
  for (const [x, z] of outer) coords.push(x, z);
  const holeStarts: number[] = [];
  for (const hole of holes) {
    holeStarts.push(coords.length / 2);
    for (const [x, z] of hole) coords.push(x, z);
  }
  const indices = Earcut.triangulate(coords, holeStarts, 2);
  return { coords, indices };
}

function closeRing(ring: Array<[number, number]>): Array<[number, number]> {
  if (ring.length === 0) return ring;
  const [fx, fz] = ring[0];
  const [lx, lz] = ring[ring.length - 1];
  if (fx === lx && fz === lz) return ring;
  return [...ring, [fx, fz]];
}

function openRing(ring: Array<[number, number]>): Array<[number, number]> {
  if (ring.length === 0) return [];
  const [fx, fz] = ring[0];
  const [lx, lz] = ring[ring.length - 1];
  if (fx === lx && fz === lz && ring.length > 1) {
    return ring.slice(0, -1).map((p) => [p[0], p[1]] as [number, number]);
  }
  return ring.map((p) => [p[0], p[1]] as [number, number]);
}
