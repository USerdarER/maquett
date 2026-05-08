// Pure CDT terrain builder.
//
// Given the bbox, water carvings, and a height function, produces a Constrained
// Delaunay Triangulation that:
//   - has the carving rings as exact triangle edges (no staircase cliff);
//   - omits triangles inside any carving ring (water mesh covers that area);
//   - keeps perimeter sample points so the wall geometry in terrain.ts can stitch
//     to the top mesh seamlessly.
//
// No Three.js — outputs raw vertex / triangle / height arrays. terrain.ts wraps
// this into a BufferGeometry. Tests can exercise it directly without spinning
// up a renderer. See ADR-031.

import cdt2d from "cdt2d";
import cleanPSLG from "clean-pslg";
import { pointInRingXZ } from "./geometry";

export interface TerrainCdtCarving {
  readonly ring: ReadonlyArray<readonly [number, number]>;
  readonly aabb: readonly [number, number, number, number]; // minX, minZ, maxX, maxZ
  readonly surfaceY: number;
}

export interface TerrainCdt {
  /** Per-vertex XZ position, indexed 0..N-1. */
  vertices: Array<[number, number]>;
  /** Triangle indices into `vertices`. Inside-carving triangles already filtered. */
  triangles: Array<[number, number, number]>;
  /** Per-vertex Y height, length === vertices.length. */
  heights: Float32Array;
  /** Indices of perimeter sample points, in CCW order (in (x, z) math view)
   *  along each side. Used by terrain.ts wall builder to quad-strip vertical
   *  walls onto the top mesh.
   *
   *  Field names track the geographic edge under the `+Z = south` convention
   *  (coordinateConvert.ts): the z=0 edge is the NORTH side of the imported
   *  bbox and z=H is the SOUTH side.
   */
  perimeterIndices: {
    north: number[]; // x ascending, z=0   (geographic north)
    east: number[];  // z ascending, x=W   (geographic east)
    south: number[]; // x descending, z=H  (geographic south)
    west: number[];  // z descending, x=0  (geographic west)
  };
}

/** Coarse phases of `buildTerrainCdt`. Emitted in order via `TerrainCdtOpts.onProgress`. */
export type TerrainBuildPhase = "pslg" | "cleanPSLG" | "cdt2d" | "heights";

export interface TerrainCdtOpts {
  width: number;
  height: number;
  cellSize: number;
  carvings: ReadonlyArray<TerrainCdtCarving>;
  heightFn: (x: number, z: number) => number;
  /** Distance below `surfaceY` to place the basin floor. WATER_DEPTH from terrain.ts. */
  basinDepth: number;
  /** Optional phase callback for sub-step UI labels. Fires before each phase begins. */
  onProgress?: (phase: TerrainBuildPhase) => void;
}

/**
 * Builds the terrain CDT. The pipeline:
 *
 *   1. Collect input as a Planar Straight Line Graph (PSLG):
 *        - perimeter sample points every `cellSize` along each side, with
 *          constraint edges between consecutive ones (so the bbox outline is
 *          subdivided, giving walls a fine quad strip);
 *        - carving ring vertices + closing edges (inner loops);
 *        - interior grid sample points, skipping any inside a carving.
 *
 *   2. cleanPSLG mutates points/edges in place to repair real-world OSM
 *      messiness (duplicates, T-junctions, self-intersections).
 *
 *   3. cdt2d(..., {exterior:false}) returns triangle indices for the
 *      punctured-rectangle region only (parity rule).
 *
 *   4. Heights are sampled per vertex. Vertices on or inside any carving ring
 *      get `surfaceY - basinDepth` (basin floor); others get `heightFn(x, z)`.
 *
 * cleanPSLG can renumber vertices when it splits T-junctions, so perimeter
 * indices are re-collected from the cleaned point list rather than tracked
 * during construction.
 *
 * Logs a single `[terrainMesh] cdt N points, M tris in T ms` line per call
 * so import perf is visible in the browser console.
 */
export function buildTerrainCdt(opts: TerrainCdtOpts): TerrainCdt {
  const t0 = performance.now();
  const { width: W, height: H, cellSize, carvings, heightFn, basinDepth, onProgress } = opts;

  const points: Array<[number, number]> = [];
  const edges: Array<[number, number]> = [];

  onProgress?.("pslg");

  // (a) Perimeter sample points + perimeter constraint loop.
  const stepsX = Math.max(1, Math.round(W / cellSize));
  const stepsZ = Math.max(1, Math.round(H / cellSize));
  const perimeterStartIndices: number[] = [];
  // South: x ascending, z=0  (i = 0..stepsX inclusive)
  for (let i = 0; i <= stepsX; i++) {
    perimeterStartIndices.push(points.length);
    points.push([(i / stepsX) * W, 0]);
  }
  // East: z ascending, x=W  (j = 1..stepsZ — skip the SE corner already in south)
  for (let j = 1; j <= stepsZ; j++) {
    perimeterStartIndices.push(points.length);
    points.push([W, (j / stepsZ) * H]);
  }
  // North: x descending, z=H  (i = 1..stepsX — skip the NE corner already in east)
  for (let i = 1; i <= stepsX; i++) {
    perimeterStartIndices.push(points.length);
    points.push([W - (i / stepsX) * W, H]);
  }
  // West: z descending, x=0  (j = 1..stepsZ-1 — skip both NW and SW corners)
  for (let j = 1; j < stepsZ; j++) {
    perimeterStartIndices.push(points.length);
    points.push([0, H - (j / stepsZ) * H]);
  }
  // Constraint edges around the perimeter (closing back to the SW corner).
  for (let k = 0; k < perimeterStartIndices.length; k++) {
    const a = perimeterStartIndices[k];
    const b = perimeterStartIndices[(k + 1) % perimeterStartIndices.length];
    edges.push([a, b]);
  }

  // (b) Carving rings as inner constraint loops.
  for (const c of carvings) {
    const start = points.length;
    for (const [x, z] of c.ring) points.push([x, z]);
    for (let k = 0; k < c.ring.length; k++) {
      edges.push([start + k, start + ((k + 1) % c.ring.length)]);
    }
  }

  // (c) Interior grid sample points — uniform lattice, skip points inside any
  // carving so cdt2d doesn't bother triangulating the basin interior.
  for (let j = 1; j < stepsZ; j++) {
    for (let i = 1; i < stepsX; i++) {
      const x = (i / stepsX) * W;
      const z = (j / stepsZ) * H;
      let skip = false;
      for (const c of carvings) {
        if (x < c.aabb[0] || x > c.aabb[2] || z < c.aabb[1] || z > c.aabb[3]) continue;
        if (pointInRingXZ(x, z, c.ring as Array<[number, number]>)) {
          skip = true;
          break;
        }
      }
      if (!skip) points.push([x, z]);
    }
  }

  // (d) Repair the PSLG. Mutates points/edges in place.
  onProgress?.("cleanPSLG");
  cleanPSLG(points, edges);

  // (e) Re-collect perimeter index arrays AFTER cleanPSLG. cleanPSLG may have
  // inserted T-junction split points or merged duplicates, so the indices we
  // captured before step (d) are no longer reliable. We rebuild them by
  // walking the cleaned point list, picking points whose XZ matches each side
  // plane within an epsilon, and sorting along the side.
  const SIDE_EPS = 1e-6;
  // Field names follow the geographic edge under `+Z = south`: z=0 is north,
  // z=H is south. The walk order around the bbox stays the same (CCW in
  // (x, z) math view: z=0 right → x=W up → z=H left → x=0 down) so the
  // wall quads in terrain.ts still come out with outward-facing normals.
  const perimeterIndices = {
    north: pickSide(points, (p) => Math.abs(p[1] - 0) < SIDE_EPS, (a, b) => a[0] - b[0]),
    east:  pickSide(points, (p) => Math.abs(p[0] - W) < SIDE_EPS, (a, b) => a[1] - b[1]),
    south: pickSide(points, (p) => Math.abs(p[1] - H) < SIDE_EPS, (a, b) => b[0] - a[0]),
    west:  pickSide(points, (p) => Math.abs(p[0] - 0) < SIDE_EPS, (a, b) => b[1] - a[1]),
  };

  // (f) Triangulate. exterior:false drops triangles outside the outer
  // perimeter loop AND inside the carving inner loops (cdt2d uses the
  // even-odd parity rule) — we get just the punctured-rectangle region.
  onProgress?.("cdt2d");
  const triangles = cdt2d(points, edges, { exterior: false }) as Array<[number, number, number]>;

  // (g) Sample heights. Vertices inside any carving sit at the basin floor
  // (mostly hidden under the water mesh). Others sample the natural surface.
  //
  // Boundary points are deterministically classified as "in carving":
  // pointInRingXZ flips arbitrarily for points exactly on a ring edge
  // (PNPoly tie-break), so ring vertices and cleanPSLG-inserted T-junction
  // splits would otherwise alternately get basin-floor or terrain height —
  // producing the sawtooth wall coverage we saw on large-water shorelines
  // (intermittent cliff panels with flat-grass gaps between them). The
  // pointOnRingSegmentXZ check makes the basin-floor step apply to ALL
  // boundary points, so adjacent boundary triangles all produce the cliff.
  onProgress?.("heights");
  const RING_EPS = 1e-3; // metres — tolerant of cleanPSLG numeric drift
  const heights = new Float32Array(points.length);
  for (let i = 0; i < points.length; i++) {
    const [x, z] = points[i];
    let inCarving: TerrainCdtCarving | null = null;
    for (const c of carvings) {
      if (x < c.aabb[0] || x > c.aabb[2] || z < c.aabb[1] || z > c.aabb[3]) continue;
      if (
        pointInRingXZ(x, z, c.ring as Array<[number, number]>) ||
        pointOnRingSegmentXZ(x, z, c.ring as Array<[number, number]>, RING_EPS)
      ) {
        inCarving = c;
        break;
      }
    }
    heights[i] = inCarving ? inCarving.surfaceY - basinDepth : heightFn(x, z);
  }

  const dt = (performance.now() - t0).toFixed(1);
  console.log(
    `[terrainMesh] cdt ${points.length} points, ${triangles.length} tris in ${dt} ms`,
  );

  return { vertices: points, triangles, heights, perimeterIndices };
}

/**
 * Picks point indices that satisfy `on(p)` and sorts them by `cmp`.
 * Used to rebuild perimeter index arrays after cleanPSLG renumbers points.
 */
function pickSide(
  points: ReadonlyArray<[number, number]>,
  on: (p: [number, number]) => boolean,
  cmp: (a: [number, number], b: [number, number]) => number,
): number[] {
  const idx: number[] = [];
  for (let i = 0; i < points.length; i++) {
    if (on(points[i])) idx.push(i);
  }
  idx.sort((a, b) => cmp(points[a], points[b]));
  return idx;
}

/**
 * True when (px, pz) lies within `eps` of any segment of the closed ring
 * (last → first edge included). Catches ring vertices and any boundary point
 * cleanPSLG inserted, regardless of PNPoly's edge tie-break behaviour.
 */
function pointOnRingSegmentXZ(
  px: number,
  pz: number,
  ring: Array<[number, number]>,
  eps: number,
): boolean {
  const eps2 = eps * eps;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i];
    const [xj, zj] = ring[j];
    const dx = xi - xj;
    const dz = zi - zj;
    const lenSq = dx * dx + dz * dz;
    if (lenSq === 0) {
      const ex = px - xj;
      const ez = pz - zj;
      if (ex * ex + ez * ez < eps2) return true;
      continue;
    }
    let t = ((px - xj) * dx + (pz - zj) * dz) / lenSq;
    if (t < 0) t = 0;
    else if (t > 1) t = 1;
    const cx = xj + t * dx;
    const cz = zj + t * dz;
    const ddx = px - cx;
    const ddz = pz - cz;
    if (ddx * ddx + ddz * ddz < eps2) return true;
  }
  return false;
}
