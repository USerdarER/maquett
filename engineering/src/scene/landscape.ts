import * as THREE from "three";
import { theme } from "../theme";
import { getHeight } from "./terrain";
import type { LandscapeArea, TreePoint } from "../geo/types";

/**
 * Build a render group for OSM landscape (parks/forests/water) and trees.
 * Areas: flat ShapeGeometry slabs sitting just above terrain (Y = sample at
 *        polygon centroid + epsilon). Areas don't follow micro-relief — would
 *        need a triangulated mesh per polygon for that. Phase E v1 keeps it
 *        cheap and visually convincing.
 * Trees: instanced trunk (cylinder) + canopy (sphere) per tree. InstancedMesh
 *        keeps a forest of 1000+ trees affordable.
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

const PARK_EPSILON = 0.05; // metres above terrain
const WATER_EPSILON = 0.02;

function buildAreaSlabs(areas: LandscapeArea[]): THREE.Group {
  const group = new THREE.Group();
  const parkMat = new THREE.MeshStandardMaterial({
    color: theme.park,
    roughness: 0.95,
    metalness: 0.0,
  });
  const waterMat = new THREE.MeshStandardMaterial({
    color: theme.water,
    roughness: 0.4,
    metalness: 0.0,
  });

  for (const area of areas) {
    const shape = new THREE.Shape();
    shape.moveTo(area.ring[0][0], -area.ring[0][1]);
    for (let i = 1; i < area.ring.length; i++) {
      shape.lineTo(area.ring[i][0], -area.ring[i][1]);
    }
    const geo = new THREE.ShapeGeometry(shape);
    geo.rotateX(-Math.PI / 2);
    // Anchor the slab at the centroid's terrain height. Cheap approximation;
    // good enough for flat fills at urban scale.
    let cx = 0;
    let cz = 0;
    for (const [x, z] of area.ring) {
      cx += x;
      cz += z;
    }
    cx /= area.ring.length;
    cz /= area.ring.length;
    const baseY = getHeight(cx, cz);
    const eps = area.kind === "water" ? WATER_EPSILON : PARK_EPSILON;
    const mat = area.kind === "water" ? waterMat : parkMat;
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.y = baseY + eps;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  return group;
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
