import * as THREE from "three";
import { theme } from "../theme";
import { ringAabb } from "./geometry";
import type { TerrainBuildPhase, TerrainCdt } from "./terrainMesh";
import type { SerializableHeightSource } from "./terrainCdt.workerProtocol";
import { runTerrainCdtInWorker } from "./terrainCdt.workerHost";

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
  activeWaterCarvings = carvings.map((c) => ({
    ring: c.ring,
    surfaceY: c.surfaceY,
    aabb: ringAabb(c.ring),
  }));
}

export function resetWaterCarvings(): void {
  activeWaterCarvings = [];
}

// Cache of the most recently built terrain CDT mesh. Marching-triangles
// contour generation reads this so contours run on the exact same triangulation
// as the terrain — alignment is by construction. Same single-instance caveat
// as activeGetHeight applies; reset implicitly on each buildTerrainMesh call.
let activeTerrainCdt: TerrainCdt | null = null;

/** The CDT mesh built by the most recent buildTerrainMesh call, or null
 *  before the first call. Read by buildContourGroup. */
export function getActiveTerrainCdt(): TerrainCdt | null {
  return activeTerrainCdt;
}

/** Args for `buildTerrainMesh`. The `heightSource` crosses the worker boundary
 *  in serialized form (ADR-035) — pass the captured data instead of a closure. */
export type BuildTerrainMeshOpts = {
  heightSource: SerializableHeightSource;
  /** Aborts the worker mid-flight; rejects the returned promise with `AbortError`. */
  signal?: AbortSignal;
  /** Phase callback for sub-step UI labels. */
  onProgress?: (phase: TerrainBuildPhase) => void;
};

export async function buildTerrainMesh(opts: BuildTerrainMeshOpts): Promise<THREE.Mesh> {
  // Closed solid (CDT top + 4 vertical walls + flat base), so the terrain
  // reads as a 3D massing model rather than a paper-thin sheet.
  //
  // Top is a Constrained Delaunay Triangulation with water carving rings as
  // exact constraint edges (ADR-031). Triangles inside any carving are dropped
  // in cdt2d via {exterior:false}; the water mesh covers that region.
  //
  // Cell-size floor for the CDT input grid. Audit measured cdt2d at 97% of
  // 3D-import wall-clock on a 900×720 m bbox; raising the floor 4 m → 8 m
  // shrinks the interior grid ~3× (predicted 3–4× wall-clock cut). Cost:
  // bboxes under TERRAIN_RES × floor = 1600 m are now coarser; ≤200 m sites
  // feel it most. See docs/terrainCellSizeFloorSpec.md.
  const W = activeTerrainW;
  const H = activeTerrainH;
  const longest = Math.max(W, H);
  const cellSize = Math.max(longest / TERRAIN_RES, 8);

  // Heavy `cdt2d` work runs in a Web Worker (ADR-035) so the main thread can
  // keep painting frames during a 12 s import on a 900 m bbox. The geometry
  // assembly below stays main-side because BufferGeometry needs the GL
  // context anyway and the audit measured it at < 60 ms.
  const cdt = await runTerrainCdtInWorker(
    {
      width: W,
      height: H,
      cellSize,
      carvings: activeWaterCarvings,
      basinDepth: WATER_DEPTH,
      heightSource: opts.heightSource,
    },
    { signal: opts.signal, onProgress: opts.onProgress },
  );
  activeTerrainCdt = cdt;

  // --- Buffer sizing ------------------------------------------------------
  const topVertCount = cdt.vertices.length;
  const topTriCount = cdt.triangles.length;

  // Track terrain relief from the CDT-sampled heights. Inside-carving vertices
  // (basin floor) skew minH low — that's intentional, the wall base wants to
  // sit below the deepest point so the basin walls are fully enclosed.
  let minH = Infinity;
  let maxH = -Infinity;
  for (let i = 0; i < topVertCount; i++) {
    const y = cdt.heights[i];
    if (y < minH) minH = y;
    if (y > maxH) maxH = y;
  }
  const baseDepth = Math.max(2, Math.min((maxH - minH) * 0.5, longest * 0.05));
  const bottomY = minH - baseDepth;

  // Walls — each side walks its perimeter array (CCW around the bbox in
  // (x, z) math view: z=0 → x=W → z=H → x=0). Field names follow the
  // geographic edge under `+Z = south` (so z=0 is `north`, z=H is `south`).
  // Adjacent corners are shared between two arrays (e.g. NE in both `north`
  // and `east`), so corner vertices are duplicated across walls — same as the
  // prior code did, and exactly what computeVertexNormals needs to keep
  // 90° corner edges sharp instead of averaging top/wall normals.
  const sides = [
    cdt.perimeterIndices.north,
    cdt.perimeterIndices.east,
    cdt.perimeterIndices.south,
    cdt.perimeterIndices.west,
  ];
  let wallVertCount = 0;
  let wallTriCount = 0;
  for (const s of sides) {
    wallVertCount += 2 * s.length;       // top row + bottom row
    wallTriCount += 2 * (s.length - 1);  // 2 triangles per quad
  }

  const baseVertCount = 4;
  const baseTriCount = 2;

  const totalVerts = topVertCount + wallVertCount + baseVertCount;
  const totalTris = topTriCount + wallTriCount + baseTriCount;
  const positions = new Float32Array(totalVerts * 3);
  // Vertex count exceeds Uint16 (>65k) at large bboxes — must be Uint32.
  const indices = new Uint32Array(totalTris * 3);

  // --- Top: dump CDT verts + triangles -----------------------------------
  for (let i = 0; i < topVertCount; i++) {
    positions[i * 3 + 0] = cdt.vertices[i][0];
    positions[i * 3 + 1] = cdt.heights[i];
    positions[i * 3 + 2] = cdt.vertices[i][1];
  }
  let triCursor = 0;
  for (let i = 0; i < topTriCount; i++) {
    indices[triCursor++] = cdt.triangles[i][0];
    indices[triCursor++] = cdt.triangles[i][1];
    indices[triCursor++] = cdt.triangles[i][2];
  }

  // --- Walls: per-side quad strip ----------------------------------------
  // For each side, perimeter indices walk CCW (south x↑, east z↑, north x↓,
  // west z↓). With that walk direction the outward face normal points along
  // the bbox-outward axis when triangles use the t0-t1-b0 / t1-b1-b0 pattern
  // — same "flip" branch as wall_E/wall_S took in the prior code, applied
  // uniformly because all four sides walk in the CCW sense now.
  let vertCursor = topVertCount;
  for (const idxs of sides) {
    const wallBase = vertCursor;
    // Top row — copies XYZ from the matching CDT perimeter vertex (no re-sample).
    for (const i of idxs) {
      positions[vertCursor * 3 + 0] = cdt.vertices[i][0];
      positions[vertCursor * 3 + 1] = cdt.heights[i];
      positions[vertCursor * 3 + 2] = cdt.vertices[i][1];
      vertCursor++;
    }
    // Bottom row — same XZ, Y dropped to bottomY.
    for (const i of idxs) {
      positions[vertCursor * 3 + 0] = cdt.vertices[i][0];
      positions[vertCursor * 3 + 1] = bottomY;
      positions[vertCursor * 3 + 2] = cdt.vertices[i][1];
      vertCursor++;
    }
    const N = idxs.length;
    for (let k = 0; k < N - 1; k++) {
      const t0 = wallBase + k;
      const t1 = wallBase + k + 1;
      const b0 = wallBase + N + k;
      const b1 = wallBase + N + k + 1;
      indices[triCursor++] = t0; indices[triCursor++] = t1; indices[triCursor++] = b0;
      indices[triCursor++] = t1; indices[triCursor++] = b1; indices[triCursor++] = b0;
    }
  }

  // --- Base: 4 corners, normal -Y ----------------------------------------
  const bl = vertCursor + 0;
  const br = vertCursor + 1;
  const tr = vertCursor + 2;
  const tl = vertCursor + 3;
  positions[bl * 3 + 0] = 0; positions[bl * 3 + 1] = bottomY; positions[bl * 3 + 2] = 0;
  positions[br * 3 + 0] = W; positions[br * 3 + 1] = bottomY; positions[br * 3 + 2] = 0;
  positions[tr * 3 + 0] = W; positions[tr * 3 + 1] = bottomY; positions[tr * 3 + 2] = H;
  positions[tl * 3 + 0] = 0; positions[tl * 3 + 1] = bottomY; positions[tl * 3 + 2] = H;
  indices[triCursor++] = bl; indices[triCursor++] = br; indices[triCursor++] = tr;
  indices[triCursor++] = bl; indices[triCursor++] = tr; indices[triCursor++] = tl;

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
  // Receive shadows from buildings & trees, but don't cast onto self. With the
  // CDT mesh's irregular triangulation, shadow-map texels straddle triangle
  // edges of slightly differing orientations and produce diagonal shadow-acne
  // stripes that track the sun. The terrain doesn't need to cast onto itself
  // (gross terrain self-occlusion isn't a feature of this app) and the
  // building/tree casters that DO matter still hit the receiver pass.
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * Flat-mode counterpart to buildTerrainMesh (ADR-034). A single rectangle at
 * Y=0 spanning the active terrain bounds. Same material recipe as the CDT
 * terrain so 3D and Flat ground read consistently — no second material to
 * maintain. No CDT, no walls, no base: Flat mode has no relief to enclose
 * underneath. Picked over a 1×1 PlaneGeometry-with-segments because we have
 * no per-vertex height data to baker into; one quad is enough.
 *
 * Caller invariant (matches buildTerrainMesh): `setTerrainBounds(W, H)` MUST
 * have been called for this import; this function reads the module-level
 * `activeTerrainW/H` rather than taking explicit args so the two ground-mesh
 * builders share an identical surface.
 *
 * Side effect: clears the cached `activeTerrainCdt` so a subsequent
 * `buildContourGroup()` returns an empty group in flat mode (it has nothing
 * to march triangles on). Without this, a 3D-then-Flat re-import would leave
 * the previous CDT cached and any caller of `buildContourGroup()` would
 * silently emit stale 3D contours over the new flat ground.
 */
export function buildFlatGroundMesh(): THREE.Mesh {
  activeTerrainCdt = null;
  const W = activeTerrainW;
  const H = activeTerrainH;
  // PlaneGeometry's local +Z is its surface normal; rotate -π/2 around X so
  // the plane lies in world XZ with normal pointing +Y (up).
  const geo = new THREE.PlaneGeometry(W, H, 1, 1);
  geo.rotateX(-Math.PI / 2);
  // Plane is centered at origin; shift so it spans [0, W] × [0, H] in XZ
  // (matches the CDT terrain's world-space extent at every other call site).
  geo.translate(W / 2, 0, H / 2);
  geo.computeBoundingBox();
  geo.computeBoundingSphere();

  const mat = new THREE.MeshStandardMaterial({
    color: theme.terrain,
    roughness: 0.9,
    metalness: 0.0,
    flatShading: false,
  });
  mat.side = THREE.DoubleSide;
  mat.shadowSide = THREE.BackSide;
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * Marching triangles on the cached terrain CDT mesh.
 *
 * For each triangle, find every contour level within its [minY, maxY] range.
 * Each level crosses exactly two of the triangle's three edges (or passes
 * through a vertex, in which case three edges register a crossing — the
 * extras are coincident with the others and we just take the first two).
 * Linearly interpolate XZ at each crossing and emit a segment.
 *
 * Critical property vs the prior marching-squares approach: every carving
 * ring is in the CDT as exact constraint edges, so no triangle straddles a
 * ring. Marching triangles physically cannot emit a segment that crosses
 * a shoreline — contours stop at the water edge by construction, no
 * filtering required. ADR-031.
 */
function generateContourSegmentsTriangles(
  cdt: TerrainCdt,
  interval: number,
): number[][] {
  const lines: number[][] = [];
  for (const [ia, ib, ic] of cdt.triangles) {
    const ax = cdt.vertices[ia][0], az = cdt.vertices[ia][1], ay = cdt.heights[ia];
    const bx = cdt.vertices[ib][0], bz = cdt.vertices[ib][1], by = cdt.heights[ib];
    const cx = cdt.vertices[ic][0], cz = cdt.vertices[ic][1], cy = cdt.heights[ic];
    const minY = Math.min(ay, by, cy);
    const maxY = Math.max(ay, by, cy);
    const lo = Math.ceil(minY / interval) * interval;
    const hi = Math.floor(maxY / interval) * interval;

    for (let level = lo; level <= hi; level += interval) {
      const pts: Array<[number, number, number]> = [];
      const triEdges: Array<[number, number, number, number, number, number]> = [
        [ax, ay, az, bx, by, bz],
        [bx, by, bz, cx, cy, cz],
        [cx, cy, cz, ax, ay, az],
      ];
      for (const [x1, y1, z1, x2, y2, z2] of triEdges) {
        if ((y1 <= level && y2 >= level) || (y1 >= level && y2 <= level)) {
          if (y1 === y2) continue;     // edge AT level — neighbour triangles emit
          const t = (level - y1) / (y2 - y1);
          pts.push([x1 + t * (x2 - x1), level, z1 + t * (z2 - z1)]);
        }
      }
      // 2 = the normal case; 3 = level passes exactly through a vertex
      // (one pair coincident — first two are sufficient).
      if (pts.length >= 2) {
        lines.push(pts[0], pts[1]);
      }
    }
  }
  return lines;
}

export function buildContourGroup(): THREE.Group {
  const group = new THREE.Group();
  const cdt = activeTerrainCdt;
  if (!cdt) return group;
  const segments = generateContourSegmentsTriangles(cdt, CONTOUR_INTERVAL);
  if (segments.length === 0) return group;

  // Lift above terrain to avoid z-fighting on slopes. CDT contour endpoints
  // lie exactly on the terrain mesh (they're linear interpolations along the
  // mesh's own triangle edges), so a small fixed offset suffices — no need
  // to scale with bbox to compensate for two diverging grid reconstructions
  // any more (ADR-031 supersedes that justification).
  const lift = 0.05;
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
