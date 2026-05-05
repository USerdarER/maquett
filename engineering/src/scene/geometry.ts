// Pure geometry helpers shared across the scene + UI layers.
//
// Kept React-free and Three.js-free so this module can be imported from any
// layer without dragging the rendering or React stacks behind it. `cdt2d` is
// a pure-geometry triangulation lib — fine.

import cdt2d from "cdt2d";

/**
 * Signed-area shoelace formula on the XZ plane, returned as an absolute
 * value. Accepts a closed or open ring — the last → first edge is included
 * either way.
 */
export function polygonAreaXZ(ring: Array<[number, number]>): number {
  let a = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    a += (ring[j][0] + ring[i][0]) * (ring[j][1] - ring[i][1]);
  }
  return Math.abs(a) / 2;
}

/**
 * Standard ray-casting point-in-polygon test for an open ring of (x, z)
 * tuples. The closing edge (last → first) is implicit. O(n) per query.
 *
 * Returns true when the point (px, pz) lies strictly inside the ring.
 * Points exactly on an edge are implementation-defined (avoid relying on
 * them — the ray-cast boundary case is intentionally unspecified here).
 */
export function pointInRingXZ(
  px: number,
  pz: number,
  ring: Array<[number, number]>,
): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i];
    const [xj, zj] = ring[j];
    const intersects =
      zi > pz !== zj > pz &&
      px < ((xj - xi) * (pz - zi)) / (zj - zi || Number.EPSILON) + xi;
    if (intersects) inside = !inside;
  }
  return inside;
}

/** AABB of a ring as [minX, minZ, maxX, maxZ]. */
export function ringAabb(
  ring: Array<[number, number]>,
): [number, number, number, number] {
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  for (const [x, z] of ring) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  return [minX, minZ, maxX, maxZ];
}

/**
 * Shoelace formula for an open ring of (x, z) tuples. Positive = CCW in 2D
 * (standard math view); negative = CW. Note this is in (x, z) plane — the
 * second coordinate is Z, not Y.
 */
export function ringSignedAreaXZ(ring: Array<[number, number]>): number {
  let s = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    s += (ring[j][0] + ring[i][0]) * (ring[i][1] - ring[j][1]);
  }
  return s / 2;
}

/**
 * Sutherland–Hodgman polygon clipping. Returns subject ∩ clipper as a list of
 * (x, z) tuples. Clipper must be convex and CCW in (x, z) — we always pass an
 * axis-aligned cell so this is satisfied. Subject can be any simple polygon
 * (winding is preserved in the output, regardless of input orientation).
 *
 * On self-intersecting subjects the algorithm doesn't throw — it produces a
 * possibly-degenerate output that the caller's vertex-dedup + index-dedup
 * checks will skip if it can't form valid triangles.
 */
export function sutherlandHodgmanClip(
  subject: Array<[number, number]>,
  clipper: Array<[number, number]>,
): Array<[number, number]> {
  let output: Array<[number, number]> = subject.slice();
  const n = clipper.length;

  for (let i = 0; i < n; i++) {
    if (output.length === 0) return output;
    const input = output;
    output = [];
    const a = clipper[i];
    const b = clipper[(i + 1) % n];

    for (let j = 0; j < input.length; j++) {
      const p1 = input[(j - 1 + input.length) % input.length];
      const p2 = input[j];
      const p1Inside = isInsideEdge(p1, a, b);
      const p2Inside = isInsideEdge(p2, a, b);

      if (p2Inside) {
        if (!p1Inside) output.push(lineIntersect(p1, p2, a, b));
        output.push(p2);
      } else if (p1Inside) {
        output.push(lineIntersect(p1, p2, a, b));
      }
    }
  }

  return output;
}

/** Half-plane test for a CCW clipper edge: "inside" = on the left of edge a→b. */
function isInsideEdge(
  p: [number, number],
  a: [number, number],
  b: [number, number],
): boolean {
  return (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) >= 0;
}

/**
 * Line p1–p2 intersected with line a–b. The lines aren't parallel in the
 * cases we hit (a polygon edge crossing a cell edge); on the off chance they
 * are parallel (polygon edge exactly along a cell edge), we fall back to p2
 * to avoid NaN propagation — the index-dedup in addTriangle absorbs the
 * resulting degenerate triangle.
 */
function lineIntersect(
  p1: [number, number],
  p2: [number, number],
  a: [number, number],
  b: [number, number],
): [number, number] {
  const x1 = p1[0], z1 = p1[1];
  const x2 = p2[0], z2 = p2[1];
  const x3 = a[0],  z3 = a[1];
  const x4 = b[0],  z4 = b[1];

  const denom = (x1 - x2) * (z3 - z4) - (z1 - z2) * (x3 - x4);
  if (Math.abs(denom) < 1e-12) return [p2[0], p2[1]];

  const t = ((x1 - x3) * (z3 - z4) - (z1 - z3) * (x3 - x4)) / denom;
  return [x1 + t * (x2 - x1), z1 + t * (z2 - z1)];
}

/**
 * Triangulate a possibly-concave ring via cdt2d, emitting each triangle to
 * the caller. Works for L-shapes / U-shapes that fan triangulation can't
 * handle. cdt2d returns triangles in arbitrary winding, so we normalise each
 * triangle's signed area to match `targetSign` (the sign of the source
 * ring's signed area) before emitting. That keeps face normals pointing +Y
 * regardless of input winding.
 */
export function triangulateConcaveRing(
  ring: Array<[number, number]>,
  targetSign: 1 | -1,
  emit: (a: [number, number], b: [number, number], c: [number, number]) => void,
): void {
  const n = ring.length;
  if (n < 3) return;
  const points: Array<[number, number]> = ring.map(([x, z]) => [x, z]);
  const edges: Array<[number, number]> = [];
  for (let i = 0; i < n; i++) edges.push([i, (i + 1) % n]);
  const tris = cdt2d(points, edges, { exterior: false });
  for (const t of tris) {
    const a = ring[t[0]];
    const b = ring[t[1]];
    const c = ring[t[2]];
    // Triangle signed area in (x, z): positive = CCW (math).
    const signedArea =
      (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
    if (signedArea === 0) continue; // degenerate
    if (Math.sign(signedArea) === targetSign) emit(a, b, c);
    else emit(a, c, b);
  }
}
