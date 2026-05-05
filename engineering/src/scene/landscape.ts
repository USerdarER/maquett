import * as THREE from "three";
import polygonClipping from "polygon-clipping";
import cdt2d from "cdt2d";
import { theme } from "../theme";
import { getHeight } from "./terrain";
import type { WaterCarvingInput } from "./terrain";
import { pointInRingXZ } from "./geometry";
import type { LandscapeArea, TreePoint } from "../geo/types";

/**
 * Handles to the parent landscape group plus its three named subgroups —
 * one per layer-panel toggle. The parent (`root`) is what gets added to the
 * scene and what disposal/export traverse. Each child subgroup carries
 * `userData.kind = "trees" | "parks" | "water"` and exists so callers can
 * flip `.visible` independently per layer.
 */
export type LandscapeGroups = {
  /** Parent group — add this to the scene; dispose this on unmount. */
  root: THREE.Group;
  /** Subgroup containing tree instanced meshes. Toggle .visible to show/hide. */
  trees: THREE.Group;
  /** Subgroup containing park draped polygons. */
  parks: THREE.Group;
  /** Subgroup containing flat water slab meshes. */
  water: THREE.Group;
};

/**
 * Build a render group for OSM landscape (parks/forests/water) and trees.
 *
 * The returned `root` THREE.Group contains exactly three child groups —
 * `trees`, `parks`, `water` — so the layer panel can toggle each layer
 * independently by mutating the corresponding subgroup's `.visible`. The
 * parent stays visible; child subgroup visibility composes in the usual
 * Three.js way (parent.visible && child.visible).
 *
 * Water polygons are NOT taken from `areas` at render time — they come in
 * already-clipped via `carvings`, each carrying a pre-computed `surfaceY`.
 * The same carvings get registered with terrain.ts via `setWaterCarvings`
 * BEFORE the terrain mesh is built, so the terrain physically sits in a
 * basin under water. That removes the older "lift water to local terrain
 * max" hack: water is a flat slab at its true surface elevation, terrain
 * underneath is carved low, no bilinear ripple can poke through.
 *
 * Areas (kind=park) drape per-vertex over a PARK_GRID_M lattice. For each
 * grid cell we Sutherland–Hodgman-clip the polygon by the cell and
 * fan-triangulate the result. Every vertex samples `getHeight(x, z)` (the
 * raw, un-carved elevation) so park follows real terrain. Grid cells have
 * no fan apex, so per-vertex height variation does not produce the radial
 * creases that earcut on the full polygon used to show.
 *
 * Park triangles whose all three vertices fall inside any water ring are
 * dropped — that gives the park slab water-shaped holes (OSM models the
 * reservoir as an inner ring of the park multipolygon, but
 * `relationOuterRings` ignores inner members, so without this the park
 * slab would cover the water mesh wholesale). Boundary triangles are kept
 * so terrain doesn't show through the shore strip; water (-2, -2) carries
 * a stronger polygonOffset bias than park (-1, -1) and wins the depth-test
 * tie there. The park-water coupling is why `buildAreaSlabs` produces both
 * mesh sets together — splitting them would duplicate the water-ring scan.
 *
 * Trees use InstancedMesh with per-tree height sampling.
 *
 * Known follow-ups (non-blocking):
 *   - Each park is its own draw call; could merge by material.
 *   - Buildings ([buildings.ts:153](buildings.ts:153)) still centroid-snap
 *     — separate fix if footprints visibly drift on steep slopes.
 */
export function buildLandscapeGroup(
  areas: LandscapeArea[],
  trees: TreePoint[],
  bounds?: { width: number; height: number },
  carvings?: WaterCarvingInput[],
): LandscapeGroups {
  const root = new THREE.Group();
  root.userData.kind = "landscape";

  const parksGroup = new THREE.Group();
  parksGroup.userData.kind = "parks";
  const waterGroup = new THREE.Group();
  waterGroup.userData.kind = "water";
  const treesGroup = new THREE.Group();
  treesGroup.userData.kind = "trees";

  // Park slabs and water slabs are built together inside buildAreaSlabs so
  // that park triangles whose vertices fall inside any water polygon can be
  // dropped (the water rings are the carving inputs). buildAreaSlabs returns
  // the two sets separately so we can route them into different subgroups.
  if (areas.length > 0 || (carvings && carvings.length > 0)) {
    const { parks: parkChildren, water: waterChildren } = buildAreaSlabs(
      areas,
      bounds,
      carvings ?? [],
    );
    for (const m of parkChildren) parksGroup.add(m);
    for (const m of waterChildren) waterGroup.add(m);
  }
  if (trees.length > 0) treesGroup.add(buildTreeInstances(trees));

  root.add(parksGroup);
  root.add(waterGroup);
  root.add(treesGroup);

  return { root, trees: treesGroup, parks: parksGroup, water: waterGroup };
}

/**
 * Pre-import hook: clip OSM water polygons to the bbox and compute each
 * polygon's water-surface elevation by sampling the (already-installed)
 * height function inside the polygon. Min over interior samples ignores
 * the bilinear interpolation creep toward the embankment that would push
 * the surface artificially high. Result feeds terrain.ts via
 * `setWaterCarvings` BEFORE buildTerrainMesh, and feeds buildLandscapeGroup
 * so the water mesh and terrain mesh agree on a single surfaceY per polygon.
 */
export function prepareWaterCarvings(
  areas: LandscapeArea[],
  bounds: { width: number; height: number },
): WaterCarvingInput[] {
  const bboxClipper: Array<[number, number]> = [
    [0, 0],
    [bounds.width, 0],
    [bounds.width, bounds.height],
    [0, bounds.height],
  ];
  const out: WaterCarvingInput[] = [];
  for (const area of areas) {
    if (area.kind !== "water") continue;
    // Only "large" water carves the terrain. Small water (pools, fountains,
    // sub-threshold ponds) renders as a flat slab at terrain height in
    // `buildAreaSlabs` and never enters the carving registry. `subKind ===
    // undefined` is treated as "large" so any persisted scenes that pre-date
    // this field keep their original carved-basin behaviour.
    if (area.subKind === "small") continue;
    const ring = sutherlandHodgmanClip(area.ring, bboxClipper);
    if (ring.length < 3) continue;
    out.push({ ring, surfaceY: computeWaterSurfaceY(ring) });
  }
  return out;
}

const WATER_SURFACE_SAMPLES = 16;

function computeWaterSurfaceY(ring: Array<[number, number]>): number {
  return computeWaterSurfaceYExtremum(ring, "min");
}

// Small water doesn't carve the terrain, so its slab Y must sit at or above
// the highest interior ground sample (otherwise terrain pokes through on a
// slope). Min would put the slab below the higher rim.
function computeSmallWaterSurfaceY(ring: Array<[number, number]>): number {
  return computeWaterSurfaceYExtremum(ring, "max");
}

function computeWaterSurfaceYExtremum(
  ring: Array<[number, number]>,
  mode: "min" | "max",
): number {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const [x, z] of ring) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  let extremum = mode === "min" ? Infinity : -Infinity;
  let hit = false;
  for (let i = 0; i <= WATER_SURFACE_SAMPLES; i++) {
    for (let j = 0; j <= WATER_SURFACE_SAMPLES; j++) {
      const sx = minX + ((maxX - minX) * i) / WATER_SURFACE_SAMPLES;
      const sz = minZ + ((maxZ - minZ) * j) / WATER_SURFACE_SAMPLES;
      if (!pointInRingXZ(sx, sz, ring)) continue;
      const h = getHeight(sx, sz);
      if (mode === "min" ? h < extremum : h > extremum) extremum = h;
      hit = true;
    }
  }
  // Tiny polygons may straddle every grid sample without an interior hit.
  // Fall back to perimeter samples (use the same extremum rule there).
  if (!hit) {
    extremum = mode === "min" ? Infinity : -Infinity;
    for (const [x, z] of ring) {
      const h = getHeight(x, z);
      if (mode === "min" ? h < extremum : h > extremum) extremum = h;
    }
  }
  return extremum;
}

// Lift park slabs above terrain so they don't z-fight with the heightmap on
// slopes. Park material carries a small polygonOffset bias to win against
// terrain on slopes and water at shorelines (see parkMat below). Roads sit
// higher (RAISE = 0.25 m in roads.ts) and carry a stronger polygonOffset
// bias (-4, -4), so every road class — including footways through parks —
// renders in front of park slabs. Reverses the prior ADR-026 behavior.
const PARK_EPSILON = 0.20;
const WATER_EPSILON = 0.02;
// Extra lift applied only to small-water slabs (pools, fountains, etc.) so
// they sit clearly above the park-slab plane and the highest interior
// terrain sample. Large water doesn't need it — it has the carved basin to
// hide in. 5 cm is enough to read as "above" without looking floaty.
const SMALL_WATER_LIFT = 0.05;
// Height of the vertical side walls dropped from each small-water slab edge.
// Mirrors the WATER_DEPTH used by the large-water carving (terrain.ts) so the
// two water types read as having the same "basin depth" even though small
// water doesn't actually carve the heightmap.
const SMALL_WATER_WALL_HEIGHT = 1.5;

// Side length of the rasterization cell for park polygons. 8 m is fine
// enough to follow rolling terrain on a typical OSM site without exploding
// the triangle budget. Adjacent parks share this lattice, so cell corners on
// the seam dedup across parks too.
const PARK_GRID_M = 8;

function buildAreaSlabs(
  areas: LandscapeArea[],
  bounds: { width: number; height: number } | undefined,
  carvings: WaterCarvingInput[],
): { parks: THREE.Mesh[]; water: THREE.Mesh[] } {
  const parkMat = new THREE.MeshStandardMaterial({
    color: theme.park,
    roughness: 0.95,
    metalness: 0.0,
    // Bias depth toward the camera so park wins the tie against terrain on
    // slopes. Water (-2, -2) and roads (-4, -4) carry stronger biases so
    // both render in front of parks where they overlap.
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  parkMat.side = THREE.DoubleSide;
  parkMat.shadowSide = THREE.BackSide;
  const waterMat = new THREE.MeshStandardMaterial({
    color: theme.water,
    roughness: 0.4,
    metalness: 0.0,
    // Bias stronger than park (-1, -1) so water wins at the shoreline strip
    // where boundary park triangles overlap the water mesh. Roads use -4 so
    // they still render in front of water.
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  waterMat.side = THREE.DoubleSide;
  waterMat.shadowSide = THREE.BackSide;
  // Side-wall material for small-water basins. Same colour/roughness recipe as
  // terrain (terrain.ts:329-334) so the wall reads as a continuation of the
  // ground material — the slab on top is the only blue surface, the rim looks
  // like an excavated edge cut into the soil.
  const wallMat = new THREE.MeshStandardMaterial({
    color: theme.terrain,
    roughness: 0.9,
    metalness: 0.0,
    flatShading: false,
  });
  wallMat.side = THREE.DoubleSide;
  wallMat.shadowSide = THREE.BackSide;

  // Bbox quad as a CCW convex clipper for park rings. Large-water rings arrive
  // already clipped via `carvings` (and that clipping was done in
  // `prepareWaterCarvings` so terrain.ts and landscape.ts agree on the
  // exact polygon used for both carving and rendering). Small-water rings
  // come from `areas` directly and get clipped here.
  const bboxClipper: Array<[number, number]> | null = bounds
    ? [
        [0, 0],
        [bounds.width, 0],
        [bounds.width, bounds.height],
        [0, bounds.height],
      ]
    : null;

  // Park subtraction needs EVERY water ring (large + small) so parks get
  // proper holes punched under fountains, pools, sub-threshold ponds, and
  // large lakes. Sourcing from `areas` instead of `carvings.map(c => c.ring)`
  // captures small water that never enters the carving registry. AABBs are
  // precomputed once and reused across all parks × all 8m grid cells.
  const waterRings: Array<{ ring: Array<[number, number]>; aabb: [number, number, number, number] }> = [];
  for (const a of areas) {
    if (a.kind !== "water") continue;
    waterRings.push({ ring: a.ring, aabb: ringAabb(a.ring) });
  }

  // Large-water meshes — flat slab at the carving's surfaceY + a small lift so
  // depth ties resolve against the carved terrain underneath.
  const waterMeshes: THREE.Mesh[] = [];
  for (const c of carvings) {
    const mesh = buildFlatSlab(c.ring, c.surfaceY, waterMat);
    if (!mesh) continue;
    mesh.receiveShadow = true;
    waterMeshes.push(mesh);
  }

  // Small-water meshes — flat slab on top of un-modified ground (no carving).
  // Two differences from large water:
  //   1. surfaceY uses the MAX interior terrain sample, not the min, so on a
  //      sloped pool/fountain site the slab clears the highest interior
  //      ground point instead of dipping below the higher rim.
  //   2. The slab is lifted above the park-slab plane (PARK_EPSILON) plus a
  //      safety margin, so greenery draped on the same terrain never pokes
  //      through the water surface where they overlap.
  // buildFlatSlab adds its own WATER_EPSILON on top, so the final mesh Y is
  // maxTerrain + PARK_EPSILON + SMALL_WATER_LIFT + WATER_EPSILON.
  for (const area of areas) {
    if (area.kind !== "water" || area.subKind !== "small") continue;
    const ring = bboxClipper
      ? sutherlandHodgmanClip(area.ring, bboxClipper)
      : area.ring.slice();
    if (ring.length < 3) continue;
    const surfaceY =
      computeSmallWaterSurfaceY(ring) + PARK_EPSILON + SMALL_WATER_LIFT;
    const mesh = buildFlatSlab(ring, surfaceY, waterMat);
    if (!mesh) continue;
    mesh.receiveShadow = true;
    waterMeshes.push(mesh);
    // Vertical side walls. Their top edge sits at the slab's actual world Y
    // (surfaceY + WATER_EPSILON, matching what buildFlatSlab does internally)
    // so there's no gap or overlap between slab and rim. Walls hang down by
    // SMALL_WATER_WALL_HEIGHT — most of that height ends up buried in the
    // terrain solid on flat ground, only the portion that sits above the
    // surrounding heightmap is visible as a basin lip.
    const wallTopY = surfaceY + WATER_EPSILON;
    const walls = buildSmallWaterWalls(
      ring,
      wallTopY,
      SMALL_WATER_WALL_HEIGHT,
      wallMat,
    );
    if (walls) {
      walls.receiveShadow = true;
      waterMeshes.push(walls);
    }
  }

  // Park meshes — clip rings to bbox, drape with water-ring subtraction.
  const parkMeshes: THREE.Mesh[] = [];
  for (const area of areas) {
    if (area.kind !== "park") continue;
    const ring = bboxClipper
      ? sutherlandHodgmanClip(area.ring, bboxClipper)
      : area.ring.slice();
    if (ring.length < 3) continue;
    const mesh = buildDrapedPolygon({ kind: "park", ring }, parkMat, waterRings);
    if (!mesh) continue;
    mesh.receiveShadow = true;
    parkMeshes.push(mesh);
  }

  return { parks: parkMeshes, water: waterMeshes };
}

/**
 * Flat water slab. Triangulated via cdt2d using the ring as a single closed
 * constraint loop (ADR-031). Vertex Y is baked at `surfaceY + WATER_EPSILON`
 * so the mesh has no `position.y` offset to apply per frame; the carved
 * terrain underneath sits WATER_DEPTH metres lower and can't poke through.
 *
 * cdt2d handles concave rings correctly (the prior `THREE.ShapeGeometry`
 * path also did, but the CDT path is uniform with the rest of the water /
 * terrain pipeline now).
 */
function buildFlatSlab(
  ring: Array<[number, number]>,
  surfaceY: number,
  mat: THREE.MeshStandardMaterial,
): THREE.Mesh | null {
  if (ring.length < 3) return null;
  const points: Array<[number, number]> = ring.map(([x, z]) => [x, z]);
  const edges: Array<[number, number]> = [];
  for (let i = 0; i < ring.length; i++) {
    edges.push([i, (i + 1) % ring.length]);
  }
  const tris = cdt2d(points, edges, { exterior: false });
  if (tris.length === 0) return null;

  const positions = new Float32Array(points.length * 3);
  const yBaked = surfaceY + WATER_EPSILON;
  for (let i = 0; i < points.length; i++) {
    positions[i * 3 + 0] = points[i][0];
    positions[i * 3 + 1] = yBaked;
    positions[i * 3 + 2] = points[i][1];
  }
  const indices = new Uint32Array(tris.length * 3);
  for (let i = 0; i < tris.length; i++) {
    indices[i * 3 + 0] = tris[i][0];
    indices[i * 3 + 1] = tris[i][1];
    indices[i * 3 + 2] = tris[i][2];
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geo.setIndex(new THREE.BufferAttribute(indices, 1));
  geo.computeVertexNormals();
  return new THREE.Mesh(geo, mat);
}

/**
 * Vertical side walls for a small-water basin (pool, fountain, reflecting
 * pool). One quad per ring edge, hanging from `topY` down `height` metres.
 * Each edge is its own pair of vertices so adjacent edges don't share a
 * normal — corners stay sharp instead of being smoothed by `computeVertexNormals`,
 * which is the right look for a built basin rim.
 *
 * Material is THREE.DoubleSide (it's the terrain-look material), so we don't
 * need to detect ring winding to point normals outward — both faces render.
 */
function buildSmallWaterWalls(
  ring: Array<[number, number]>,
  topY: number,
  height: number,
  mat: THREE.MeshStandardMaterial,
): THREE.Mesh | null {
  if (ring.length < 3) return null;
  const bottomY = topY - height;
  const positions: number[] = [];
  const indices: number[] = [];
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    const base = positions.length / 3;
    // Per-edge quad: [topA, botA, topB, botB]. Vertices are not shared with
    // neighbouring edges so each edge gets its own face normal pair.
    positions.push(a[0], topY, a[1]);
    positions.push(a[0], bottomY, a[1]);
    positions.push(b[0], topY, b[1]);
    positions.push(b[0], bottomY, b[1]);
    indices.push(base, base + 1, base + 2);
    indices.push(base + 2, base + 1, base + 3);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return new THREE.Mesh(geo, mat);
}

/**
 * Park/forest polygon draped over the terrain.
 *
 * Algorithm: rasterize the polygon against a global PARK_GRID_M lattice. For
 * each grid cell, clip the polygon by the cell using Sutherland–Hodgman; the
 * result is at most an 8-vertex sub-polygon (cell ∩ polygon). Fan-triangulate
 * each sub-polygon, sample `getHeight(x, z)` per vertex, dedup vertices that
 * appear in multiple cells.
 *
 * Why grid-rasterize instead of earcut + Steiner points (the prior approach)?
 *   - Earcut on the whole polygon produces a fan radiating from one ring
 *     vertex. Once per-vertex heights kick in, every triangle gets its own
 *     face normal and the fan becomes visible as radial creases. Splitting
 *     existing triangles 1→3 around interior Steiner points inherits the fan
 *     topology, so it doesn't fix this.
 *   - Grid cells have no fan apex. Interior cells are 2-triangle squares
 *     with corners on a global lattice → adjacent cells share corners, the
 *     surface looks like a heightmap.
 *   - Boundary cells inherit a tiny localized fan (≤ 6 triangles inside an
 *     8 m cell), too small to read as a crease at world scale.
 *
 * Returns null on empty input or when nothing survives clipping (rare —
 * happens if the ring is a single point or a sliver thinner than the lattice).
 *
 * Winding subtlety: in this codebase the projection puts +Z = north
 * (coordinateConvert.ts: lat-increasing maps to z-increasing) and +Y is
 * up. A math-CCW ring in (x, z) traces in the same rotational sense as a
 * CCW loop "viewed from -Y", which produces a -Y face normal in 3D. We
 * detect winding via signed area and reverse triangle indices when needed
 * so the face normal points +Y (upward).
 */
function buildDrapedPolygon(
  area: LandscapeArea,
  mat: THREE.MeshStandardMaterial,
  waterRings: Array<{ ring: Array<[number, number]>; aabb: [number, number, number, number] }> = [],
): THREE.Mesh | null {
  if (area.ring.length < 3) return null;

  // 1. Polygon AABB.
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const [x, z] of area.ring) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }

  // 2. Snap AABB outward to the global lattice. Adjacent parks share grid
  //    lines, so cell corners on the seam dedup across parks too.
  const gridMinX = Math.floor(minX / PARK_GRID_M) * PARK_GRID_M;
  const gridMaxX = Math.ceil(maxX / PARK_GRID_M) * PARK_GRID_M;
  const gridMinZ = Math.floor(minZ / PARK_GRID_M) * PARK_GRID_M;
  const gridMaxZ = Math.ceil(maxZ / PARK_GRID_M) * PARK_GRID_M;

  // 3. See "Winding subtlety" in the docblock.
  const parkSignedArea = ringSignedAreaXZ(area.ring);
  const reverseIndices = parkSignedArea > 0;
  const parkRingSign: 1 | -1 = parkSignedArea > 0 ? 1 : -1;

  // 4. Vertex dedup. Cells share corners along grid lines; Sutherland–Hodgman
  //    intersection points along a shared cell edge are computed identically
  //    by both adjacent cells, so they round to the same key. 1 mm precision
  //    is plenty at the world scale we work at (a few km on a side).
  const vertexIndexMap = new Map<string, number>();
  const positions: number[] = [];
  const indices: number[] = [];

  const addVertex = (x: number, z: number): number => {
    const key = `${Math.round(x * 1000)}|${Math.round(z * 1000)}`;
    let idx = vertexIndexMap.get(key);
    if (idx === undefined) {
      idx = positions.length / 3;
      positions.push(x, 0, z);
      vertexIndexMap.set(key, idx);
    }
    return idx;
  };

  const addTriangle = (
    va: [number, number],
    vb: [number, number],
    vc: [number, number],
  ): void => {
    const ia = addVertex(va[0], va[1]);
    const ib = addVertex(vb[0], vb[1]);
    const ic = addVertex(vc[0], vc[1]);
    if (ia === ib || ib === ic || ia === ic) return; // degenerate
    if (reverseIndices) {
      indices.push(ia, ic, ib);
    } else {
      indices.push(ia, ib, ic);
    }
  };

  // 5. Walk grid cells. Reuse one cellPoly buffer per iteration; the clip
  //    function never retains references to clipper tuples in its output, so
  //    mutating cellPoly between iterations is safe.
  const cellPoly: Array<[number, number]> = [
    [0, 0], [0, 0], [0, 0], [0, 0],
  ];
  for (let cx = gridMinX; cx < gridMaxX; cx += PARK_GRID_M) {
    for (let cz = gridMinZ; cz < gridMaxZ; cz += PARK_GRID_M) {
      cellPoly[0][0] = cx;                cellPoly[0][1] = cz;
      cellPoly[1][0] = cx + PARK_GRID_M;  cellPoly[1][1] = cz;
      cellPoly[2][0] = cx + PARK_GRID_M;  cellPoly[2][1] = cz + PARK_GRID_M;
      cellPoly[3][0] = cx;                cellPoly[3][1] = cz + PARK_GRID_M;

      const clipped = sutherlandHodgmanClip(area.ring, cellPoly);
      if (clipped.length < 3) continue;

      // Subtract any water rings that overlap this cell's AABB. Replaces the
      // earlier all-three-vertices-inside-water filter (ADR-020), which kept
      // any triangle with a corner on land — that produced the visible green
      // fringe overshooting the shoreline. Doing a true polygon-Boolean per
      // cell ends park geometry exactly at the water ring with no fringe and
      // no sawtooth gap.
      const cellMaxX = cx + PARK_GRID_M;
      const cellMaxZ = cz + PARK_GRID_M;
      let pieces: Array<Array<[number, number]>> = [clipped];
      let didSubtract = false;
      for (const w of waterRings) {
        if (cellMaxX < w.aabb[0] || cx > w.aabb[2] || cellMaxZ < w.aabb[1] || cz > w.aabb[3]) continue;
        didSubtract = true;
        const next: Array<Array<[number, number]>> = [];
        for (const p of pieces) {
          const result = polygonClipping.difference([p], [w.ring]);
          // Take outer ring of each piece. Holes inside an 8m cell would
          // require an entire water polygon to fit inside one cell, which
          // is vanishingly rare in OSM data and visually negligible.
          //
          // polygon-clipping always emits outer rings CCW and closes the
          // ring (last vertex equals first). Drop the duplicate so the
          // triangulator below sees a clean open ring.
          for (const poly of result) {
            if (poly.length > 0 && poly[0].length >= 3) {
              const ring = poly[0] as Array<[number, number]>;
              const closed =
                ring.length >= 2 &&
                ring[0][0] === ring[ring.length - 1][0] &&
                ring[0][1] === ring[ring.length - 1][1];
              next.push(closed ? ring.slice(0, -1) : ring);
            }
          }
        }
        pieces = next;
        if (pieces.length === 0) break;
      }

      // Triangulate each remaining piece. When water was subtracted, the
      // piece may be non-convex (an L-shape where a cell corner sat inside
      // a water ring) — fan triangulation of an L produces triangles that
      // lie OUTSIDE the polygon AND have mixed winding (some +Y, some -Y
      // normals), which rendered as dark axis-aligned rectangles around
      // every water AABB once layer Greenery was on. Fall back to cdt2d
      // for those pieces; pure-cell pieces (no subtraction) stay on the
      // cheap fan path.
      for (const piece of pieces) {
        if (piece.length < 3) continue;
        if (didSubtract) {
          triangulateConcaveRing(piece, parkRingSign, addTriangle);
        } else {
          for (let i = 1; i < piece.length - 1; i++) {
            addTriangle(piece[0], piece[i], piece[i + 1]);
          }
        }
      }
    }
  }

  if (indices.length === 0) return null;

  // 6. Sample terrain height per vertex.
  for (let i = 0; i < positions.length; i += 3) {
    positions[i + 1] =
      getHeight(positions[i], positions[i + 2]) + PARK_EPSILON;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(positions, 3),
  );
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return new THREE.Mesh(geo, mat);
}

/**
 * Triangulate a (possibly non-convex) closed ring via cdt2d. Polygon-clipping
 * difference can return L-shaped pieces inside an 8 m park cell when a water
 * ring nips a corner — fan triangulation of an L produces "outside" triangles
 * with mixed winding, which is the bug behind the dark rectangles visible
 * around water AABBs in greenery (PR #137 regression). cdt2d honours the
 * ring as a constraint loop so emitted triangles lie inside the polygon.
 *
 * cdt2d does NOT guarantee that output triangles inherit the input ring's
 * winding — they come back in whatever orientation the algorithm produced.
 * `addTriangle`'s `reverseIndices` flip is calibrated once per source ring,
 * so we normalize each triangle's signed area to match `targetSignSign`
 * (the sign of the source ring's signed area) before emitting. That keeps
 * face normals pointing +Y regardless of input winding.
 */
function triangulateConcaveRing(
  ring: Array<[number, number]>,
  targetSignSign: 1 | -1,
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
    if (Math.sign(signedArea) === targetSignSign) emit(a, b, c);
    else emit(a, c, b);
  }
}

/** AABB of a ring as [minX, minZ, maxX, maxZ]. */
function ringAabb(ring: Array<[number, number]>): [number, number, number, number] {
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
function ringSignedAreaXZ(ring: Array<[number, number]>): number {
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
function sutherlandHodgmanClip(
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

function buildTreeInstances(trees: TreePoint[]): THREE.Group {
  const group = new THREE.Group();
  const trunkMat = new THREE.MeshStandardMaterial({
    color: theme.treeTrunk,
    roughness: 0.95,
    metalness: 0.0,
  });
  trunkMat.side = THREE.DoubleSide;
  trunkMat.shadowSide = THREE.BackSide;
  const canopyMat = new THREE.MeshStandardMaterial({
    color: theme.tree,
    roughness: 0.85,
    metalness: 0.0,
  });
  canopyMat.side = THREE.DoubleSide;
  canopyMat.shadowSide = THREE.BackSide;
  // Unit primitives — per-instance matrix scales them by the tree's radius.
  const trunkGeo = new THREE.CylinderGeometry(0.15, 0.2, 1, 6);
  trunkGeo.translate(0, 0.5, 0);
  const canopyGeo = new THREE.SphereGeometry(1, 8, 6);

  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, trees.length);
  const canopies = new THREE.InstancedMesh(canopyGeo, canopyMat, trees.length);
  trunks.castShadow = true;
  canopies.castShadow = true;

  const m = new THREE.Matrix4();
  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const scl = new THREE.Vector3();

  for (let i = 0; i < trees.length; i++) {
    const t = trees[i];
    const r = Math.max(0.8, t.radius ?? 2.5);
    const trunkH = r * 1.6;
    const baseY = getHeight(t.x, t.z);

    // Trunk: scale Y by trunk height, X/Z by ~10 % of canopy radius
    pos.set(t.x, baseY, t.z);
    scl.set(r * 0.18, trunkH, r * 0.18);
    m.compose(pos, quat, scl);
    trunks.setMatrixAt(i, m);

    // Canopy: sphere of radius r centred above trunk top
    pos.set(t.x, baseY + trunkH + r * 0.6, t.z);
    scl.set(r, r, r);
    m.compose(pos, quat, scl);
    canopies.setMatrixAt(i, m);
  }
  trunks.instanceMatrix.needsUpdate = true;
  canopies.instanceMatrix.needsUpdate = true;

  group.add(trunks);
  group.add(canopies);
  return group;
}
