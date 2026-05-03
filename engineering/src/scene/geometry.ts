// Pure geometry helpers shared across the scene + UI layers.
//
// Kept dependency-free (no THREE, no React) so it can be imported from any
// layer without dragging the rendering or React stacks behind it.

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
