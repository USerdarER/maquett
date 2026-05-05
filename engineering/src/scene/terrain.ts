import * as THREE from "three";
import { theme } from "../theme";
import { pointInRingXZ } from "./geometry";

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

      // Skip cells fully inside or straddling any water carving. The carving
      // step function would otherwise be reconstructed as a smooth ramp by
      // marching squares — at a different XZ than the terrain mesh's own
      // reconstruction (different grid resolution), producing the drifting
      // staircase contours along shorelines visible at large lakes. Cells
      // fully inside also yield a useless flat-floor contour at surfaceY -
      // WATER_DEPTH. Small water doesn't carve terrain so it isn't tested.
      let skip = false;
      for (const c of activeWaterCarvings) {
        if (x1 < c.aabb[0] || x0 > c.aabb[2] || z1 < c.aabb[1] || z0 > c.aabb[3]) continue;
        const c00 = pointInRingXZ(x0, z0, c.ring);
        const c10 = pointInRingXZ(x1, z0, c.ring);
        const c01 = pointInRingXZ(x0, z1, c.ring);
        const c11 = pointInRingXZ(x1, z1, c.ring);
        const inside = (c00 ? 1 : 0) + (c10 ? 1 : 0) + (c01 ? 1 : 0) + (c11 ? 1 : 0);
        if (inside === 4 || (inside > 0 && inside < 4)) { skip = true; break; }
      }
      if (skip) continue;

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
          lines.push(pts[0], pts[1]);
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
