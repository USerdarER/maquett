import * as THREE from "three";
import { theme } from "../theme";

function makeNoise() {
  const perm = new Uint8Array(512);
  const p = new Uint8Array(256);
  for (let i = 0; i < 256; i++) p[i] = i;
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [p[i], p[j]] = [p[j], p[i]];
  }
  for (let i = 0; i < 512; i++) perm[i] = p[i & 255];

  const grad2: Array<[number, number]> = [
    [1, 1], [-1, 1], [1, -1], [-1, -1],
    [1, 0], [-1, 0], [0, 1], [0, -1],
  ];
  const dot2 = (g: [number, number], x: number, y: number) => g[0] * x + g[1] * y;
  const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
  const lerp = (a: number, b: number, t: number) => a + t * (b - a);

  return function noise2D(x: number, y: number): number {
    const X = Math.floor(x) & 255;
    const Y = Math.floor(y) & 255;
    const xf = x - Math.floor(x);
    const yf = y - Math.floor(y);
    const u = fade(xf);
    const v = fade(yf);
    const aa = perm[perm[X] + Y];
    const ab = perm[perm[X] + Y + 1];
    const ba = perm[perm[X + 1] + Y];
    const bb = perm[perm[X + 1] + Y + 1];
    return lerp(
      lerp(dot2(grad2[aa % 8], xf, yf), dot2(grad2[ba % 8], xf - 1, yf), u),
      lerp(dot2(grad2[ab % 8], xf, yf - 1), dot2(grad2[bb % 8], xf - 1, yf - 1), u),
      v,
    );
  };
}

const noise = makeNoise();
const noise2 = makeNoise();
const noise3 = makeNoise();

function noiseGetHeight(x: number, z: number): number {
  const s = 0.018;
  let h = noise(x * s, z * s) * 8;
  h += noise2(x * s * 2.2, z * s * 2.2) * 3;
  h += noise3(x * s * 4.5, z * s * 4.5) * 1.2;
  const cx = (x - 50) / 50;
  const cz = (z - 50) / 50;
  const r = Math.sqrt(cx * cx + cz * cz);
  h += Math.max(0, (1 - r) * 5);
  return h;
}

// ---------------------------------------------------------------------------
// Module-level mutable height function.
//
// CONSTRAINT: this is global state. It assumes a single live <TopoModel>
// component instance at a time. Two concurrent instances (e.g. split-pane,
// side-by-side comparison) would race on `setHeightFn` / `resetHeightFn`.
// Two concurrent imports would also race — the second `setHeightFn` overwrites
// the first while the first's `rebuildBuildingsGroup` is mid-loop.
//
// Today this is safe because:
//   - The app renders exactly one TopoModel at the root
//   - The Toolbar Import button is disabled while `isImporting` is true,
//     preventing overlapping imports
//
// If split views or parallel imports are added later, thread `getHeight` as a
// parameter through buildTerrainMesh / buildContourGroup / buildRoadGroup /
// rebuildBuildingsGroup and remove this global.
// ---------------------------------------------------------------------------
let activeGetHeight: (x: number, z: number) => number = noiseGetHeight;

/** Returns the terrain height at world XZ. Backed by noise or an imported elevation grid. */
export function getHeight(x: number, z: number): number {
  return activeGetHeight(x, z);
}

/** Replace the height function with an imported one (e.g. from a real-world elevation grid). */
export function setHeightFn(fn: (x: number, z: number) => number): void {
  activeGetHeight = fn;
}

/** Restore the default Perlin-noise height function. */
export function resetHeightFn(): void {
  activeGetHeight = noiseGetHeight;
}

export const TERRAIN_RES = 200;
export const CONTOUR_RES = 150;
export const CONTOUR_INTERVAL = 1;

const DEFAULT_TERRAIN_W = 100;
const DEFAULT_TERRAIN_H = 100;

// Mutable terrain bounds, mirrors the setHeightFn pattern. Same single-instance
// caveat applies — see comment above `activeGetHeight`.
let activeTerrainW = DEFAULT_TERRAIN_W;
let activeTerrainH = DEFAULT_TERRAIN_H;

/** Backwards-compat: the procedural-mode terrain side length. */
export const TERRAIN_SIZE = DEFAULT_TERRAIN_W;

/** Current terrain bounds in world metres ([0, w] × [0, h] in XZ). */
export function getTerrainBounds(): { width: number; height: number } {
  return { width: activeTerrainW, height: activeTerrainH };
}

/** Resize the terrain plane (called by the import effect). */
export function setTerrainBounds(width: number, height: number): void {
  activeTerrainW = Math.max(10, width);
  activeTerrainH = Math.max(10, height);
}

/** Restore default 100×100 procedural-mode bounds. */
export function resetTerrainBounds(): void {
  activeTerrainW = DEFAULT_TERRAIN_W;
  activeTerrainH = DEFAULT_TERRAIN_H;
}

// ---------------------------------------------------------------------------
// Water-polygon carving.
//
// Each registered water polygon comes with an `surfaceY` (the elevation grid
// value sampled inside the polygon, before carving). buildTerrainMesh and
// buildContourGroup query getCarvedHeight, which returns
// `surfaceY - WATER_DEPTH` for any (x, z) inside a registered ring. The
// terrain mesh therefore sits in a real basin below the water mesh — the
// bilinear-interp ripples that pulled embankment heights toward the shore
// can no longer poke through the water surface from above.
//
// Same single-instance caveat as activeGetHeight applies. The registry is
// reset implicitly on each import (the orchestrator overwrites it before
// rebuilding terrain).
// ---------------------------------------------------------------------------

export type WaterCarvingInput = {
  ring: Array<[number, number]>;
  surfaceY: number;
};

type WaterCarving = WaterCarvingInput & {
  aabb: [number, number, number, number]; // minX, minZ, maxX, maxZ
};

const WATER_DEPTH = 1.5; // metres — basin depth carved under each water polygon

let activeWaterCarvings: WaterCarving[] = [];

export function setWaterCarvings(carvings: WaterCarvingInput[]): void {
  activeWaterCarvings = carvings.map((c) => {
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const [x, z] of c.ring) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;
    }
    return { ring: c.ring, surfaceY: c.surfaceY, aabb: [minX, minZ, maxX, maxZ] };
  });
}

export function resetWaterCarvings(): void {
  activeWaterCarvings = [];
}

// ---------------------------------------------------------------------------
// Terrain clip polygon (polygon-import spike).
//
// When set, `buildTerrainMesh` drops top-grid triangles whose centroid falls
// outside the polygon and skips wall + bottom emission entirely (the trimmed
// terrain renders as an open shell). Same single-instance caveat as
// activeGetHeight / activeWaterCarvings applies.
// ---------------------------------------------------------------------------

let activeClipPolygon: Array<[number, number]> | null = null;

export function setTerrainClipPolygon(ring: Array<[number, number]> | null): void {
  activeClipPolygon = ring && ring.length >= 3 ? ring : null;
}

export function resetTerrainClipPolygon(): void {
  activeClipPolygon = null;
}

function pointInRingXZ(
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

/**
 * Terrain elevation with water carving applied. Identical to `getHeight`
 * outside any water polygon; returns `surfaceY - WATER_DEPTH` inside one.
 * Used by the terrain mesh and contour generator so they share one carved
 * surface; landscape's water mesh queries the surface elevation directly,
 * not via this function.
 */
function getCarvedHeight(x: number, z: number): number {
  for (const c of activeWaterCarvings) {
    if (x < c.aabb[0] || x > c.aabb[2] || z < c.aabb[1] || z > c.aabb[3]) continue;
    if (pointInRingXZ(x, z, c.ring)) return c.surfaceY - WATER_DEPTH;
  }
  return activeGetHeight(x, z);
}

// ---------------------------------------------------------------------------
// Polygon-clipped terrain mesh (polygon-import spike).
//
// Builds a closed solid whose top conforms to the user-drawn polygon. Each
// top-grid triangle is clipped against the polygon (Sutherland–Hodgman), so
// the boundary follows the polygon edge exactly instead of stair-stepping
// along grid intersections. Walls are dropped from each boundary edge of the
// top mesh down to the bottom plinth — they share the top-mesh boundary
// vertices, so there are no seams between top and walls. The bottom is
// triangulated from the same boundary loop via THREE.ShapeUtils, closing the
// solid.
//
// Limitation: SH-clip works correctly only for CONVEX clipper polygons. For
// concave polygons, output may include artefacts on the concave portions.
// Spike scope — promote with polygon-clipping/earcut when productionising.
// ---------------------------------------------------------------------------

/** Signed area of an XZ ring; positive = CCW when viewed from +Y looking down. */
function polygonSignedAreaXZ(ring: Array<[number, number]>): number {
  let s = 0;
  for (let i = 0; i < ring.length; i++) {
    const [x0, z0] = ring[i];
    const [x1, z1] = ring[(i + 1) % ring.length];
    s += x0 * z1 - x1 * z0;
  }
  return s * 0.5;
}

/** True if `p` is on the left of (or on) the directed line from `a` to `b`. */
function isOnLeftOrOn(
  p: [number, number],
  a: [number, number],
  b: [number, number],
): boolean {
  return (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) >= 0;
}

/**
 * Line-line intersection of subject (p1→p2) and clipper (p3→p4) in 2D.
 * Parameterises along the CLIPPER so the returned point lies exactly on the
 * clipper line (subject is only used to find the parameter). This matters
 * for SH-clip across many grid cells: when the same polygon edge crops
 * different grid edges, every resulting boundary vertex is colinear with
 * the polygon edge — no float-precision zig-zag along sloped walls.
 * Falls back to `p2` on parallel lines.
 */
function intersectXZ(
  p1: [number, number],
  p2: [number, number],
  p3: [number, number],
  p4: [number, number],
): [number, number] {
  const x1 = p1[0], z1 = p1[1];
  const x2 = p2[0], z2 = p2[1];
  const x3 = p3[0], z3 = p3[1];
  const x4 = p4[0], z4 = p4[1];
  const denom = (x1 - x2) * (z3 - z4) - (z1 - z2) * (x3 - x4);
  if (Math.abs(denom) < 1e-12) return p2;
  const u = ((x1 - x3) * (z1 - z2) - (z1 - z3) * (x1 - x2)) / denom;
  return [x3 + u * (x4 - x3), z3 + u * (z4 - z3)];
}

/**
 * Sutherland–Hodgman: clip CCW triangle `tri` against CCW convex clipper
 * `polygon`. Returns the clipped polygon (3..N vertices) or empty if fully
 * outside. Clipper assumed convex; concave clippers produce incorrect output.
 */
function clipTriangleByPolygon(
  tri: Array<[number, number]>,
  polygon: Array<[number, number]>,
): Array<[number, number]> {
  let output: Array<[number, number]> = [...tri];
  for (let pi = 0; pi < polygon.length; pi++) {
    if (output.length === 0) break;
    const a = polygon[pi];
    const b = polygon[(pi + 1) % polygon.length];
    const input = output;
    output = [];
    let s = input[input.length - 1];
    for (const e of input) {
      const sIn = isOnLeftOrOn(s, a, b);
      const eIn = isOnLeftOrOn(e, a, b);
      if (eIn) {
        if (!sIn) output.push(intersectXZ(s, e, a, b));
        output.push(e);
      } else if (sIn) {
        output.push(intersectXZ(s, e, a, b));
      }
      s = e;
    }
  }
  return output;
}

function buildPolygonClippedTerrainMesh(
  W: number,
  H: number,
  segs: number,
  longest: number,
  rawPolygon: Array<[number, number]>,
): THREE.Mesh {
  const N = segs + 1;
  // Normalise to CCW so isOnLeftOrOn() treats the interior as the kept side.
  const polygon: Array<[number, number]> =
    polygonSignedAreaXZ(rawPolygon) < 0 ? [...rawPolygon].reverse() : rawPolygon;

  const positions: number[] = [];
  const indices: number[] = [];

  // Cache grid-vertex emit so adjacent triangles share indices.
  const gridIdxCache = new Map<number, number>();
  const getOrAddGridVert = (i: number, j: number): number => {
    const key = j * N + i;
    const cached = gridIdxCache.get(key);
    if (cached !== undefined) return cached;
    const x = (i / segs) * W;
    const z = (j / segs) * H;
    const y = getCarvedHeight(x, z);
    const idx = positions.length / 3;
    positions.push(x, y, z);
    gridIdxCache.set(key, idx);
    return idx;
  };

  // Edge-intersection vertices are computed independently per cell, so two
  // adjacent cells generate the SAME XZ crossing twice with different
  // indices. That breaks boundary extraction (directed-edge counts never
  // cancel) and spawns spurious wall segments along every grid line the
  // polygon crosses. Quantise to 0.1 mm and cache by XZ so adjacent cells
  // reuse the same vertex.
  const edgeVertCache = new Map<string, number>();
  const addEdgeVert = (x: number, z: number): number => {
    const key = `${Math.round(x * 10000)},${Math.round(z * 10000)}`;
    const cached = edgeVertCache.get(key);
    if (cached !== undefined) return cached;
    const y = getCarvedHeight(x, z);
    const idx = positions.length / 3;
    positions.push(x, y, z);
    edgeVertCache.set(key, idx);
    return idx;
  };

  // Sample minH/maxH over the polygon interior + polygon vertices for the
  // plinth depth. Without this, bottomY would derive from the full grid and
  // could sit far below the imported terrain.
  let minH = Infinity;
  let maxH = -Infinity;
  for (let j = 0; j <= segs; j++) {
    for (let i = 0; i <= segs; i++) {
      const x = (i / segs) * W;
      const z = (j / segs) * H;
      if (!pointInRingXZ(x, z, polygon)) continue;
      const y = getCarvedHeight(x, z);
      if (y < minH) minH = y;
      if (y > maxH) maxH = y;
    }
  }
  for (const [x, z] of polygon) {
    const y = getCarvedHeight(x, z);
    if (y < minH) minH = y;
    if (y > maxH) maxH = y;
  }
  if (minH === Infinity) {
    minH = 0;
    maxH = 1;
  }
  const baseDepth = Math.max(2, Math.min((maxH - minH) * 0.5, longest * 0.05));
  const bottomY = minH - baseDepth;

  // ----- TOP: per-cell triangle clip against the polygon -----
  const eps = 1e-3;
  for (let j = 0; j < segs; j++) {
    for (let i = 0; i < segs; i++) {
      const x0 = (i / segs) * W;
      const x1 = ((i + 1) / segs) * W;
      const z0 = (j / segs) * H;
      const z1 = ((j + 1) / segs) * H;

      // Same effective triangulation as bbox-rect path (each quad splits
      // along the SW→NE diagonal). Both triangles wound CCW around +Y.
      const cells: Array<{
        pts: Array<[number, number]>;
        gridIJ: Array<[number, number]>;
      }> = [
        {
          pts: [
            [x0, z0],
            [x0, z1],
            [x1, z0],
          ],
          gridIJ: [
            [i, j],
            [i, j + 1],
            [i + 1, j],
          ],
        },
        {
          pts: [
            [x1, z0],
            [x0, z1],
            [x1, z1],
          ],
          gridIJ: [
            [i + 1, j],
            [i, j + 1],
            [i + 1, j + 1],
          ],
        },
      ];

      for (const cell of cells) {
        const inside = cell.pts.map((p) => pointInRingXZ(p[0], p[1], polygon));
        if (inside.every((b) => b)) {
          const a = getOrAddGridVert(cell.gridIJ[0][0], cell.gridIJ[0][1]);
          const b = getOrAddGridVert(cell.gridIJ[1][0], cell.gridIJ[1][1]);
          const c = getOrAddGridVert(cell.gridIJ[2][0], cell.gridIJ[2][1]);
          indices.push(a, b, c);
          continue;
        }
        if (inside.every((b) => !b)) {
          // All three triangle vertices outside polygon. The polygon could
          // still pass entirely through the triangle, but for sub-grid-scale
          // polygon fragments this is an edge case we accept losing.
          continue;
        }
        const clipped = clipTriangleByPolygon(cell.pts, polygon);
        if (clipped.length < 3) continue;
        const vIdx: number[] = clipped.map(([x, z]) => {
          // Re-use the cell's grid vertex indices when SH-clip output
          // coincides with a triangle corner (avoids duplicate verts that
          // would split the boundary loop later).
          for (let k = 0; k < 3; k++) {
            if (
              Math.abs(cell.pts[k][0] - x) < eps &&
              Math.abs(cell.pts[k][1] - z) < eps
            ) {
              return getOrAddGridVert(cell.gridIJ[k][0], cell.gridIJ[k][1]);
            }
          }
          return addEdgeVert(x, z);
        });
        // Fan-triangulate (clipped polygon stays convex relative to triangle).
        for (let k = 1; k < vIdx.length - 1; k++) {
          indices.push(vIdx[0], vIdx[k], vIdx[k + 1]);
        }
      }
    }
  }

  // ----- Boundary extraction from top mesh -----
  // Each interior edge appears twice with opposite winding (cancels); each
  // boundary edge appears once. We track signed counts per ordered edge so
  // we recover the boundary winding (interior-on-left for CCW polygon).
  const directedCount = new Map<string, number>();
  const directedKeyBoth = (a: number, b: number): { key: string; sign: number } => {
    if (a < b) return { key: `${a},${b}`, sign: 1 };
    return { key: `${b},${a}`, sign: -1 };
  };
  const triCount = indices.length / 3;
  for (let t = 0; t < triCount; t++) {
    const a = indices[t * 3];
    const b = indices[t * 3 + 1];
    const c = indices[t * 3 + 2];
    for (const [u, v] of [
      [a, b],
      [b, c],
      [c, a],
    ] as Array<[number, number]>) {
      const { key, sign } = directedKeyBoth(u, v);
      directedCount.set(key, (directedCount.get(key) ?? 0) + sign);
    }
  }
  // Boundary edges with proper winding (next-vertex-after-current along loop).
  const nextOnBoundary = new Map<number, number>();
  for (const [key, count] of directedCount.entries()) {
    if (count === 0) continue; // interior
    const [aStr, bStr] = key.split(",");
    const a = parseInt(aStr, 10);
    const b = parseInt(bStr, 10);
    if (count > 0) nextOnBoundary.set(a, b);
    else nextOnBoundary.set(b, a);
  }

  // ----- WALLS: each boundary edge becomes a flat quad with its OWN 4 verts -----
  // Vertex duplication is intentional: the bbox-rect path does the same so
  // computeVertexNormals produces sharp 90° edges instead of averaging top,
  // wall, and adjacent-wall normals into a smeared surface (which is what
  // caused the visible ribbing in the first attempt).
  for (const [t0, t1] of nextOnBoundary.entries()) {
    const o0 = t0 * 3;
    const o1 = t1 * 3;
    const wt0 = positions.length / 3;
    positions.push(positions[o0], positions[o0 + 1], positions[o0 + 2]); // top0
    positions.push(positions[o1], positions[o1 + 1], positions[o1 + 2]); // top1
    positions.push(positions[o0], bottomY, positions[o0 + 2]);            // bot0
    positions.push(positions[o1], bottomY, positions[o1 + 2]);            // bot1
    const wt1 = wt0 + 1;
    const wb0 = wt0 + 2;
    const wb1 = wt0 + 3;
    // Outward winding: for CCW polygon, interior is on the left of t0→t1, so
    // outward is on the right. Y × (t1-t0) gives the outward normal.
    indices.push(wt0, wt1, wb0);
    indices.push(wt1, wb1, wb0);
  }

  // ----- BOTTOM: walk the boundary loop, fan-triangulate from vertex 0 -----
  // Dedicated bottom vertices (not shared with walls) so the bottom face is
  // flat-shaded -Y. Fan-triangulation matches SH-clip's convex-clipper
  // assumption — concave polygons produce wrong triangles here too.
  if (nextOnBoundary.size >= 3) {
    const startTop = nextOnBoundary.keys().next().value as number;
    const loopTop: number[] = [];
    let cur = startTop;
    for (let safety = 0; safety <= nextOnBoundary.size; safety++) {
      loopTop.push(cur);
      const next = nextOnBoundary.get(cur);
      if (next === undefined) break;
      if (next === startTop) break;
      cur = next;
    }
    if (loopTop.length >= 3) {
      const bottomBase = positions.length / 3;
      for (const tIdx of loopTop) {
        const o = tIdx * 3;
        positions.push(positions[o], bottomY, positions[o + 2]);
      }
      // Loop is CCW (interior on left). For -Y normal flip winding: (0, k+1, k).
      for (let k = 1; k < loopTop.length - 1; k++) {
        indices.push(bottomBase, bottomBase + k + 1, bottomBase + k);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute(
    "position",
    new THREE.BufferAttribute(new Float32Array(positions), 3),
  );
  geo.setIndex(new THREE.BufferAttribute(new Uint32Array(indices), 1));
  geo.computeVertexNormals();
  geo.computeBoundingBox();
  geo.computeBoundingSphere();

  const mat = new THREE.MeshStandardMaterial({
    color: theme.terrain,
    roughness: 0.9,
    metalness: 0.0,
    flatShading: false,
  });
  // DoubleSide + BackSide-shadow matches the bbox-rect path (ADR-024).
  mat.side = THREE.DoubleSide;
  mat.shadowSide = THREE.BackSide;
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

export function buildTerrainMesh(): THREE.Mesh {
  // Closed solid (heightmap top + 4 vertical walls + flat base), so the
  // terrain reads as a 3D massing model rather than a paper-thin sheet.
  //
  // Subdivision count scales with the larger dimension so vertex spacing stays
  // ~constant in metres regardless of bbox size. Capped at 2× default to keep
  // GPU cost predictable on large bboxes.
  const W = activeTerrainW;
  const H = activeTerrainH;
  const longest = Math.max(W, H);
  const segs = Math.min(TERRAIN_RES * 2, Math.max(TERRAIN_RES, Math.round(longest * 2)));

  // Polygon-import spike: when a clip polygon is active, build a separate
  // closed mesh whose top conforms to the polygon (Sutherland–Hodgman per
  // triangle), with walls dropped from each polygon-edge boundary segment
  // to the bottom plinth and the bottom triangulated to close the solid.
  if (activeClipPolygon && activeClipPolygon.length >= 3) {
    return buildPolygonClippedTerrainMesh(W, H, segs, longest, activeClipPolygon);
  }

  const N = segs + 1;
  const vertCount = N * N + 8 * N + 4;
  const triCount = 2 * segs * segs + 8 * segs + 2;
  const positions = new Float32Array(vertCount * 3);
  // Vertex count exceeds Uint16 (>65k) at large bboxes — must be Uint32.
  const indices = new Uint32Array(triCount * 3);

  // Position-buffer regions: TOP, then 4 walls, then bottom.
  const wallWBase = N * N;
  const wallEBase = wallWBase + 2 * N;
  const wallSBase = wallEBase + 2 * N;
  const wallNBase = wallSBase + 2 * N;
  const bottomBase = wallNBase + 2 * N;

  // Top grid. Track relief here to avoid a second pass.
  let minH = Infinity;
  let maxH = -Infinity;
  for (let j = 0; j <= segs; j++) {
    for (let i = 0; i <= segs; i++) {
      const x = (i / segs) * W;
      const z = (j / segs) * H;
      const y = getCarvedHeight(x, z);
      if (y < minH) minH = y;
      if (y > maxH) maxH = y;
      const o = (j * N + i) * 3;
      positions[o] = x;
      positions[o + 1] = y;
      positions[o + 2] = z;
    }
  }

  // baseDepth: ~half the visible relief, capped to 5% of the bbox horizontal
  // extent so dramatic DEMs don't produce a base taller than the site is wide.
  // 2 m floor so flat procedural noise still has a visible plinth.
  const baseDepth = Math.max(2, Math.min((maxH - minH) * 0.5, longest * 0.05));
  const bottomY = minH - baseDepth;

  // Wall vertices — each wall stores [top_0..top_N-1, bot_0..bot_N-1]. Y on
  // the top edge is COPIED from the matching TOP vertex (no re-sample) so the
  // seam has no cracks. Perimeter vertices are intentionally duplicated so
  // computeVertexNormals produces a sharp 90° edge instead of averaging top
  // and wall normals.
  for (let k = 0; k <= segs; k++) {
    const tW = (k * N) * 3;        // TOP[k, 0]   — west edge
    const tE = (k * N + segs) * 3; // TOP[k, segs] — east edge
    const tS = k * 3;              // TOP[0, k]   — south edge
    const tN = (segs * N + k) * 3; // TOP[segs, k] — north edge

    let o = (wallWBase + k) * 3;
    positions[o] = 0; positions[o + 1] = positions[tW + 1]; positions[o + 2] = positions[tW + 2];
    o = (wallWBase + N + k) * 3;
    positions[o] = 0; positions[o + 1] = bottomY; positions[o + 2] = positions[tW + 2];

    o = (wallEBase + k) * 3;
    positions[o] = W; positions[o + 1] = positions[tE + 1]; positions[o + 2] = positions[tE + 2];
    o = (wallEBase + N + k) * 3;
    positions[o] = W; positions[o + 1] = bottomY; positions[o + 2] = positions[tE + 2];

    o = (wallSBase + k) * 3;
    positions[o] = positions[tS]; positions[o + 1] = positions[tS + 1]; positions[o + 2] = 0;
    o = (wallSBase + N + k) * 3;
    positions[o] = positions[tS]; positions[o + 1] = bottomY; positions[o + 2] = 0;

    o = (wallNBase + k) * 3;
    positions[o] = positions[tN]; positions[o + 1] = positions[tN + 1]; positions[o + 2] = H;
    o = (wallNBase + N + k) * 3;
    positions[o] = positions[tN]; positions[o + 1] = bottomY; positions[o + 2] = H;
  }

  // Bottom corners (BL, BR, TR, TL).
  positions[bottomBase * 3 + 0] = 0; positions[bottomBase * 3 + 1] = bottomY; positions[bottomBase * 3 + 2] = 0;
  positions[(bottomBase + 1) * 3 + 0] = W; positions[(bottomBase + 1) * 3 + 1] = bottomY; positions[(bottomBase + 1) * 3 + 2] = 0;
  positions[(bottomBase + 2) * 3 + 0] = W; positions[(bottomBase + 2) * 3 + 1] = bottomY; positions[(bottomBase + 2) * 3 + 2] = H;
  positions[(bottomBase + 3) * 3 + 0] = 0; positions[(bottomBase + 3) * 3 + 1] = bottomY; positions[(bottomBase + 3) * 3 + 2] = H;

  // Top indices — CCW from +Y, same effective triangulation as PlaneGeometry.
  let idx = 0;
  for (let j = 0; j < segs; j++) {
    for (let i = 0; i < segs; i++) {
      const a = j * N + i;
      const b = j * N + i + 1;
      const c = (j + 1) * N + i;
      const d = (j + 1) * N + i + 1;
      indices[idx++] = a; indices[idx++] = c; indices[idx++] = b;
      indices[idx++] = b; indices[idx++] = c; indices[idx++] = d;
    }
  }

  // Wall indices — outward winding differs per wall.
  // WALL_W (-X) and WALL_N (+Z) wind one way; WALL_E (+X) and WALL_S (-Z) the
  // other (verified by face-normal cross product against the outward axis).
  const writeWall = (base: number, flip: boolean) => {
    for (let k = 0; k < segs; k++) {
      const t0 = base + k;
      const t1 = base + k + 1;
      const b0 = base + N + k;
      const b1 = base + N + k + 1;
      if (flip) {
        indices[idx++] = t0; indices[idx++] = t1; indices[idx++] = b0;
        indices[idx++] = t1; indices[idx++] = b1; indices[idx++] = b0;
      } else {
        indices[idx++] = t0; indices[idx++] = b0; indices[idx++] = t1;
        indices[idx++] = t1; indices[idx++] = b0; indices[idx++] = b1;
      }
    }
  };
  writeWall(wallWBase, false);
  writeWall(wallEBase, true);
  writeWall(wallSBase, true);
  writeWall(wallNBase, false);

  // Bottom — two triangles, normal points -Y.
  const bl = bottomBase;
  const br = bottomBase + 1;
  const tr = bottomBase + 2;
  const tl = bottomBase + 3;
  indices[idx++] = bl; indices[idx++] = br; indices[idx++] = tr;
  indices[idx++] = bl; indices[idx++] = tr; indices[idx++] = tl;

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geo.setIndex(new THREE.BufferAttribute(indices, 1));
  geo.computeVertexNormals();
  // Picker hot path raycasts every mousemove — precompute bounds so the first
  // interaction doesn't hitch.
  geo.computeBoundingBox();
  geo.computeBoundingSphere();

  const mat = new THREE.MeshStandardMaterial({
    color: theme.terrain,
    roughness: 0.9,
    metalness: 0.0,
    flatShading: false,
  });
  // DoubleSide so the section cut shows filled terrain interior. shadowSide
  // pinned to BackSide so the shadow pass records the far side of the solid
  // — front fragments stay reliably lit (auto would resolve DoubleSide to
  // DoubleSide-shadow, which self-shadows into cardboard stripes). ADR-024.
  mat.side = THREE.DoubleSide;
  mat.shadowSide = THREE.BackSide;
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function segmentSegmentIntersectXZ(
  ax: number, az: number,
  bx: number, bz: number,
  cx: number, cz: number,
  dx: number, dz: number,
): { t: number } | null {
  const rx = bx - ax;
  const rz = bz - az;
  const sx = dx - cx;
  const sz = dz - cz;
  const denom = rx * sz - rz * sx;
  if (Math.abs(denom) < 1e-10) return null;
  const t = ((cx - ax) * sz - (cz - az) * sx) / denom;
  const u = ((cx - ax) * rz - (cz - az) * rx) / denom;
  if (t < 0 || t > 1 || u < 0 || u > 1) return null;
  return { t };
}

/**
 * Emit a contour segment, clipped against `activeClipPolygon` if set.
 * Each input is [x, y, z]. Y is preserved by linear interpolation along
 * the segment at every polygon-edge crossing. Spans whose midpoint sits
 * inside the polygon are emitted as new segment pairs into `out`. When
 * the clip polygon is null, the original segment is emitted unchanged.
 *
 * Concave-safe (no convex-clipper assumption); midpoint sampling per
 * span instead of toggle tracking, so vertex-graze parity is robust.
 * Mirrors clipPolylineToPolygon in geo/osmImport.ts.
 */
function pushClippedContourSegment(
  p0: [number, number, number],
  p1: [number, number, number],
  out: number[][],
): void {
  if (!activeClipPolygon || activeClipPolygon.length < 3) {
    out.push(p0, p1);
    return;
  }
  const polygon = activeClipPolygon;

  const ts: number[] = [];
  for (let j = 0; j < polygon.length; j++) {
    const c = polygon[j];
    const d = polygon[(j + 1) % polygon.length];
    const hit = segmentSegmentIntersectXZ(
      p0[0], p0[2], p1[0], p1[2],
      c[0], c[1], d[0], d[1],
    );
    if (hit) ts.push(hit.t);
  }
  ts.sort((a, b) => a - b);
  ts.unshift(0);
  ts.push(1);

  for (let s = 0; s < ts.length - 1; s++) {
    const t0 = ts[s];
    const t1 = ts[s + 1];
    const tMid = (t0 + t1) / 2;
    const xMid = p0[0] + tMid * (p1[0] - p0[0]);
    const zMid = p0[2] + tMid * (p1[2] - p0[2]);
    if (!pointInRingXZ(xMid, zMid, polygon)) continue;
    out.push(
      [
        p0[0] + t0 * (p1[0] - p0[0]),
        p0[1] + t0 * (p1[1] - p0[1]),
        p0[2] + t0 * (p1[2] - p0[2]),
      ],
      [
        p0[0] + t1 * (p1[0] - p0[0]),
        p0[1] + t1 * (p1[1] - p0[1]),
        p0[2] + t1 * (p1[2] - p0[2]),
      ],
    );
  }
}

function generateContourSegmentsRect(
  res: number,
  width: number,
  height: number,
  interval: number,
): number[][] {
  const lines: number[][] = [];
  const stepX = width / res;
  const stepZ = height / res;
  for (let i = 0; i < res; i++) {
    for (let j = 0; j < res; j++) {
      const x0 = i * stepX;
      const z0 = j * stepZ;
      const x1 = (i + 1) * stepX;
      const z1 = (j + 1) * stepZ;
      const h00 = getCarvedHeight(x0, z0);
      const h10 = getCarvedHeight(x1, z0);
      const h01 = getCarvedHeight(x0, z1);
      const h11 = getCarvedHeight(x1, z1);
      const hMin = Math.floor(Math.min(h00, h10, h01, h11) / interval) * interval;
      const hMax = Math.ceil(Math.max(h00, h10, h01, h11) / interval) * interval;
      for (let level = hMin; level <= hMax; level += interval) {
        const pts: Array<[number, number, number]> = [];
        const edges: Array<[number, number, number, number, number, number]> = [
          [x0, z0, h00, x1, z0, h10],
          [x1, z0, h10, x1, z1, h11],
          [x1, z1, h11, x0, z1, h01],
          [x0, z1, h01, x0, z0, h00],
        ];
        for (const [ax, az, ah, bx, bz, bh] of edges) {
          if ((ah <= level && bh > level) || (bh <= level && ah > level)) {
            const t = (level - ah) / (bh - ah);
            pts.push([ax + t * (bx - ax), level, az + t * (bz - az)]);
          }
        }
        if (pts.length >= 2) {
          pushClippedContourSegment(pts[0], pts[1], lines);
        }
      }
    }
  }
  return lines;
}

export function buildContourGroup(): THREE.Group {
  const group = new THREE.Group();
  // Use the larger bound so contour cells stay roughly square; sample density
  // scales with bbox so contours stay visible at 1 m intervals on big bboxes.
  const longest = Math.max(activeTerrainW, activeTerrainH);
  const res = Math.min(CONTOUR_RES * 2, Math.max(CONTOUR_RES, Math.round(longest * 1.5)));
  const segments = generateContourSegmentsRect(res, activeTerrainW, activeTerrainH, CONTOUR_INTERVAL);
  if (segments.length === 0) return group;

  // Pack all segment endpoints into one position buffer and emit a single
  // LineSegments. Earlier we built one THREE.Line per pair → thousands of
  // draw calls + raycaster targets on a 300m bbox.
  //
  // The lift-above-terrain offset must clear two bbox-scaled effects:
  //   1. Perspective depth-buffer precision degrades as ~D² with view distance.
  //      At a 1300 m bbox viewed from ~800 m the resolvable Δz is ~0.4 m;
  //      a fixed 0.05 m offset is well below that floor and z-fights.
  //   2. The contour grid (res ≈ longest × 1.5) is coarser than the terrain
  //      mesh grid (segs ≈ longest × 2), so the two bilinear reconstructions
  //      of getCarvedHeight diverge by tenths of a metre at intermediate XZ.
  // Scaling lift with bbox keeps contours visually surface-hugging at small
  // sites and pulls them clear of both effects at large ones.
  const lift = Math.max(0.1, Math.max(activeTerrainW, activeTerrainH) * 0.001);
  const positions = new Float32Array(segments.length * 3);
  for (let i = 0; i < segments.length; i++) {
    const p = segments[i];
    positions[i * 3] = p[0];
    positions[i * 3 + 1] = p[1] + lift;
    positions[i * 3 + 2] = p[2];
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  const mat = new THREE.LineBasicMaterial({ color: theme.contour });
  group.add(new THREE.LineSegments(geo, mat));
  return group;
}
