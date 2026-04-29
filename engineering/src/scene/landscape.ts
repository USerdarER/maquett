import * as THREE from "three";
import { theme } from "../theme";
import { getHeight } from "./terrain";
import type { LandscapeArea, TreePoint } from "../geo/types";

/**
 * Build a render group for OSM landscape (parks/forests/water) and trees.
 *
 * Areas are kind-branched:
 *   - **Parks/forests** drape over the terrain. Each polygon is rasterized
 *     against a global lattice (PARK_GRID_M); for every grid cell we clip the
 *     polygon by the cell using Sutherland–Hodgman, then triangulate the
 *     clipped sub-polygon. Every vertex samples `getHeight(x, z)`, so the
 *     slab follows rolling terrain. The grid-aligned interior is what
 *     replaces the prior earcut-then-Steiner-point approach: earcut on the
 *     whole polygon produced a fan that, once per-vertex heights kicked in,
 *     showed up as visible radial creases. Cell-by-cell rasterization has no
 *     fan apex. See `buildDrapedPolygon` below.
 *   - **Water** stays flat (centroid snap). Real water surfaces are
 *     constant-elevation; per-vertex draping makes rivers ripple over hills,
 *     which looks worse than the current behavior. See `buildFlatSlab`.
 *
 * Z-fighting against terrain is handled by a tiny PARK_EPSILON lift plus
 * `polygonOffset` on parkMat — the slab's triangulation still won't match the
 * terrain's exactly, so we lean on depth-bias for ties.
 *
 * Trees use InstancedMesh with per-tree height sampling — they're points, so
 * sampling once per tree is trivially correct.
 *
 * Known follow-ups (non-blocking):
 *   - Each park is its own draw call; could merge by material if scenes get dense.
 *   - Adjacent parks compute normals independently → faint crease at shared
 *     edges. Cosmetic.
 *   - Buildings (buildings.ts:153) have the same centroid-snap pattern — worth
 *     a separate fix if footprints visibly drift on steep slopes.
 *   - Park polygons can overlap building footprints in OSM data; combined
 *     with buildings still centroid-snapping, this looks like a park dipping
 *     into a building. The fix is on the buildings side, not here.
 *
 * Plan: ~/.claude/plans/buildings-roads-and-contour-happy-simon.md
 */
export function buildLandscapeGroup(
  areas: LandscapeArea[],
  trees: TreePoint[],
): THREE.Group {
  const group = new THREE.Group();
  group.userData.kind = "landscape";

  if (areas.length > 0) group.add(buildAreaSlabs(areas));
  if (trees.length > 0) group.add(buildTreeInstances(trees));

  return group;
}

// Tiny lift so the slab sits visually above terrain. With grid-aligned
// vertices the slab no longer dips below terrain mid-edge, so we don't need a
// big buffer; `polygonOffset` on parkMat absorbs depth-test ties at the cell
// scale where the slab's triangulation can't match the terrain's exactly.
const PARK_EPSILON = 0.05;
const WATER_EPSILON = 0.02;

// Side length of the rasterization cell for park polygons. 8 m is fine
// enough to follow rolling terrain on a typical OSM site without exploding
// the triangle budget. Adjacent parks share this lattice, so cell corners on
// the seam dedup across parks too.
const PARK_GRID_M = 8;

function buildAreaSlabs(areas: LandscapeArea[]): THREE.Group {
  const group = new THREE.Group();
  const parkMat = new THREE.MeshStandardMaterial({
    color: theme.park,
    roughness: 0.95,
    metalness: 0.0,
    // Bias depth toward the camera so the slab wins ties against the terrain
    // mesh on slopes where the two triangulations don't match exactly.
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const waterMat = new THREE.MeshStandardMaterial({
    color: theme.water,
    roughness: 0.4,
    metalness: 0.0,
  });

  for (const area of areas) {
    const mesh =
      area.kind === "water"
        ? buildFlatSlab(area, waterMat)
        : buildDrapedPolygon(area, parkMat);
    if (!mesh) continue;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  return group;
}

/**
 * Centroid-snapped flat slab — kept for water. Geometry comes from THREE.Shape
 * (note the `-z` flip: Shape coords treat Y as screen-down; we flip back when
 * rotating into world XZ).
 */
function buildFlatSlab(
  area: LandscapeArea,
  mat: THREE.MeshStandardMaterial,
): THREE.Mesh {
  const shape = new THREE.Shape();
  shape.moveTo(area.ring[0][0], -area.ring[0][1]);
  for (let i = 1; i < area.ring.length; i++) {
    shape.lineTo(area.ring[i][0], -area.ring[i][1]);
  }
  const geo = new THREE.ShapeGeometry(shape);
  geo.rotateX(-Math.PI / 2);

  let cx = 0;
  let cz = 0;
  for (const [x, z] of area.ring) {
    cx += x;
    cz += z;
  }
  cx /= area.ring.length;
  cz /= area.ring.length;

  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = getHeight(cx, cz) + WATER_EPSILON;
  return mesh;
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
 * Winding subtlety: same as before — a CCW ring in (x, z) gives a -Y normal
 * in 3D (because +Z is "south", not "up"). We detect via signed area and
 * reverse triangle indices if needed to get an upward face normal.
 */
function buildDrapedPolygon(
  area: LandscapeArea,
  mat: THREE.MeshStandardMaterial,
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
  const reverseIndices = ringSignedAreaXZ(area.ring) > 0;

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

      // Fan-triangulate the clipped sub-polygon. Output has ≤ 8 vertices,
      // and any tiny fan inside an 8 m cell is invisible at world scale —
      // unlike the apex of earcut on the whole polygon, which is what made
      // the old approach show radial creases.
      for (let i = 1; i < clipped.length - 1; i++) {
        addTriangle(clipped[0], clipped[i], clipped[i + 1]);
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
  const canopyMat = new THREE.MeshStandardMaterial({
    color: theme.tree,
    roughness: 0.85,
    metalness: 0.0,
  });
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
