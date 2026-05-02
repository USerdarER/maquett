import * as THREE from "three";
import { getHeight } from "./terrain";
import { theme } from "../theme";
import type { RoadPath } from "../geo/types";

function generateRoadPaths(): RoadPath[] {
  const roads: RoadPath[] = [];
  const road1: Array<[number, number]> = [];
  for (let t = 0; t <= 1; t += 0.01) {
    const x = 5 + t * 90;
    const z = 50 + Math.sin(t * Math.PI * 2.3) * 15 + Math.sin(t * Math.PI * 5) * 3;
    road1.push([x, z]);
  }
  roads.push({ coords: road1 });

  const road2: Array<[number, number]> = [];
  for (let t = 0; t <= 1; t += 0.01) {
    const z = 8 + t * 84;
    const x = 35 + Math.sin(t * Math.PI * 1.8) * 12 + Math.cos(t * Math.PI * 4) * 3;
    road2.push([x, z]);
  }
  roads.push({ coords: road2 });

  const road3: Array<[number, number]> = [];
  for (let t = 0; t <= 1; t += 0.015) {
    const x = 55 + t * 35;
    const z = 25 + t * 40 + Math.sin(t * Math.PI * 3) * 5;
    road3.push([x, z]);
  }
  roads.push({ coords: road3 });

  return roads;
}

// OSM `highway=*` → carriageway width in metres. Reflects typical urban
// design dimensions; widen freeways slightly so they read as distinct.
// Footways/paths/cycleways ride as thin strips so they read as paths, not
// roads — important for parks and old-town sites where the path network
// dominates the visible geometry.
const ROAD_WIDTH_BY_CLASS: Record<string, number> = {
  motorway: 14,
  motorway_link: 9,
  trunk: 12,
  trunk_link: 8,
  primary: 11,
  primary_link: 7,
  secondary: 9,
  secondary_link: 6,
  tertiary: 7,
  tertiary_link: 5,
  unclassified: 5,
  residential: 5,
  living_street: 4,
  service: 3.5,
  road: 5,
  pedestrian: 4,
  footway: 1.5,
  path: 1.2,
  cycleway: 2,
};
const DEFAULT_ROAD_WIDTH = 5;
const PROCEDURAL_ROAD_WIDTH = 2.5; // matches the pre-Phase-D look

function widthFor(roadClass: string | undefined): number {
  if (!roadClass) return PROCEDURAL_ROAD_WIDTH;
  return ROAD_WIDTH_BY_CLASS[roadClass] ?? DEFAULT_ROAD_WIDTH;
}

type Pt = [number, number];

// Drop consecutive duplicate coords. Zero-length segments produce NaN miter
// offsets via division by zero, so they have to be filtered before ribbon
// construction.
function dedupeCoords(coords: Pt[]): Pt[] {
  const out: Pt[] = [];
  const EPS = 1e-6;
  for (const c of coords) {
    const last = out[out.length - 1];
    if (!last || Math.abs(c[0] - last[0]) > EPS || Math.abs(c[1] - last[1]) > EPS) {
      out.push(c);
    }
  }
  return out;
}

// Per-vertex perpendicular offset for the ribbon. At endpoints, just the
// normal of the only adjacent edge. At internal vertices, the angle bisector
// of the two adjacent edge normals, scaled so the offset edges of both
// segments stay at perpendicular distance halfW from the polyline — this is
// what eliminates the scalloped/notched joints visible at every internal
// vertex with the previous per-segment-box approach.
function computeMiterOffsets(coords: Pt[], halfW: number): Pt[] {
  const N = coords.length;
  const offsets: Pt[] = new Array(N);
  const MITER_LIMIT = 4;
  for (let i = 0; i < N; i++) {
    const prev = i > 0 ? coords[i - 1] : null;
    const next = i < N - 1 ? coords[i + 1] : null;
    if (!prev || !next) {
      const a = prev ?? coords[i];
      const b = next ?? coords[i];
      const dx = b[0] - a[0];
      const dz = b[1] - a[1];
      const len = Math.hypot(dx, dz) || 1;
      offsets[i] = [(-dz / len) * halfW, (dx / len) * halfW];
      continue;
    }
    const adx = coords[i][0] - prev[0];
    const adz = coords[i][1] - prev[1];
    const aLen = Math.hypot(adx, adz) || 1;
    const anx = -adz / aLen;
    const anz = adx / aLen;
    const bdx = next[0] - coords[i][0];
    const bdz = next[1] - coords[i][1];
    const bLen = Math.hypot(bdx, bdz) || 1;
    const bnx = -bdz / bLen;
    const bnz = bdx / bLen;
    let mx = anx + bnx;
    let mz = anz + bnz;
    const mLen = Math.hypot(mx, mz);
    if (mLen < 1e-6) {
      // ~180° hairpin — angle bisector is undefined. Fall back to outgoing
      // normal; the ribbon doubles back over itself but doesn't NaN.
      offsets[i] = [bnx * halfW, bnz * halfW];
      continue;
    }
    mx /= mLen;
    mz /= mLen;
    const dot = mx * anx + mz * anz;
    let L = halfW / dot;
    if (Math.abs(L) > halfW * MITER_LIMIT) L = Math.sign(L) * halfW * MITER_LIMIT;
    offsets[i] = [mx * L, mz * L];
  }
  return offsets;
}

/**
 * Build the road mesh group.
 * When `externalPaths` is provided and non-empty the procedural paths are
 * replaced with the imported OSM road paths. Each path renders as one
 * mitered ribbon; all paths are merged into a single BufferGeometry / Mesh
 * so the road network draws in one call regardless of OSM way count.
 */
export function buildRoadGroup(externalPaths?: RoadPath[]): THREE.Group {
  const group = new THREE.Group();
  const paths: RoadPath[] =
    externalPaths && externalPaths.length > 0 ? externalPaths : generateRoadPaths();

  // Pass 1 — dedupe coords, count vertices/triangles.
  const prepared: Array<{ coords: Pt[]; halfW: number }> = [];
  let totalVerts = 0;
  let totalTris = 0;
  for (const path of paths) {
    const coords = dedupeCoords(path.coords);
    if (coords.length < 2) continue;
    prepared.push({ coords, halfW: widthFor(path.class) / 2 });
    totalVerts += 2 * coords.length;
    totalTris += 2 * (coords.length - 1);
  }
  if (totalVerts === 0) return group;

  // Pass 2 — fill positions and indices.
  const positions = new Float32Array(totalVerts * 3);
  // Vertex count exceeds Uint16 (>65k) at large imports — must be Uint32.
  const indices = new Uint32Array(totalTris * 3);
  let vOff = 0;
  let iOff = 0;
  const RAISE = 0.15;
  for (const { coords, halfW } of prepared) {
    const offsets = computeMiterOffsets(coords, halfW);
    const base = vOff;
    for (let i = 0; i < coords.length; i++) {
      const [x, z] = coords[i];
      const y = getHeight(x, z) + RAISE;
      const [ox, oz] = offsets[i];
      const lo = vOff * 3;
      positions[lo] = x + ox;
      positions[lo + 1] = y;
      positions[lo + 2] = z + oz;
      const ro = (vOff + 1) * 3;
      positions[ro] = x - ox;
      positions[ro + 1] = y;
      positions[ro + 2] = z - oz;
      vOff += 2;
    }
    for (let i = 0; i < coords.length - 1; i++) {
      const a = base + i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      // CCW from +Y so the ribbon's top face is visible from above. The
      // "left" vertex sits at p + offset, "right" at p - offset, and the
      // (a, c, b) / (b, c, d) order produces a +Y face normal.
      indices[iOff++] = a;
      indices[iOff++] = c;
      indices[iOff++] = b;
      indices[iOff++] = b;
      indices[iOff++] = c;
      indices[iOff++] = d;
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geo.setIndex(new THREE.BufferAttribute(indices, 1));
  geo.computeVertexNormals();
  geo.computeBoundingBox();
  geo.computeBoundingSphere();

  const mat = new THREE.MeshStandardMaterial({
    color: theme.road,
    roughness: 0.7,
    metalness: 0.0,
  });
  mat.side = THREE.DoubleSide;
  mat.shadowSide = THREE.FrontSide;
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  // Flat ribbon casts negligible shadow at normal sun angles; skip the
  // shadow-map cost.
  mesh.castShadow = false;
  group.add(mesh);
  return group;
}
