import * as THREE from "three";
import { getHeight } from "./terrain";
import { theme } from "../theme";
import { acquireMaterial, releaseMaterial, type MatRole } from "./materialCache";

export type Building = {
  id: string;
  x: number;
  z: number;
  w: number;
  d: number;
  floors: number;
  /**
   * Optional true polygon footprint in world XZ coordinates (absolute, not
   * relative to centroid). When present, the renderer extrudes this polygon
   * instead of a `w × d` box. `x`/`z`/`w`/`d` are still populated as the
   * axis-aligned bbox of the polygon — used by the Draw tool, by selection
   * raycast fallbacks, and by anything that wants a quick rectangular handle
   * on the building. Buildings authored by the Draw tool omit this field and
   * keep rendering as a box.
   */
  footprint?: Array<[number, number]>;
};

const FLOOR_HEIGHT = 3.2;

const SEED_FOOTPRINTS: Array<Omit<Building, "id">> = [
  { x: 30, z: 45, w: 6, d: 4, floors: 3 },
  { x: 38, z: 48, w: 4, d: 8, floors: 5 },
  { x: 33, z: 55, w: 5, d: 5, floors: 2 },
  { x: 45, z: 40, w: 8, d: 5, floors: 4 },
  { x: 50, z: 52, w: 3, d: 3, floors: 7 },
  { x: 55, z: 48, w: 6, d: 4, floors: 3 },
  { x: 60, z: 55, w: 5, d: 6, floors: 2 },
  { x: 42, z: 60, w: 4, d: 4, floors: 6 },
  { x: 65, z: 42, w: 7, d: 5, floors: 4 },
  { x: 70, z: 50, w: 4, d: 7, floors: 3 },
  { x: 25, z: 38, w: 5, d: 3, floors: 2 },
  { x: 48, z: 35, w: 3, d: 5, floors: 5 },
  { x: 72, z: 58, w: 6, d: 4, floors: 3 },
  { x: 58, z: 62, w: 4, d: 4, floors: 4 },
  { x: 38, z: 32, w: 5, d: 6, floors: 2 },
  { x: 80, z: 45, w: 5, d: 5, floors: 3 },
  { x: 28, z: 62, w: 4, d: 3, floors: 4 },
  { x: 62, z: 35, w: 3, d: 6, floors: 6 },
  { x: 52, z: 44, w: 2, d: 2, floors: 8 },
  { x: 54, z: 43, w: 3, d: 2, floors: 10 },
  { x: 51, z: 42, w: 2, d: 3, floors: 6 },
];

export function seedBuildings(): Building[] {
  return SEED_FOOTPRINTS.map((b) => ({ ...b, id: crypto.randomUUID() }));
}

export function buildBuildingGroup(b: Building): THREE.Group {
  const group = new THREE.Group();
  group.userData.buildingId = b.id;
  group.userData.materialRole = "default" satisfies MatRole;

  const h = b.floors * FLOOR_HEIGHT;
  const baseY = getHeight(b.x, b.z);

  const mat = acquireMaterial("default");
  const edgeMat = new THREE.LineBasicMaterial({ color: theme.edge });

  if (b.footprint && b.footprint.length >= 3) {
    // True polygon extrusion (imported OSM buildings).
    // Shape lives in 2D (XY); we feed it (worldX, -worldZ) so that after
    // rotateX(-π/2) the geometry's X stays X and the shape's Y maps to +Z.
    // Extrusion (originally +Z) then runs along +Y from baseY.
    const shape = new THREE.Shape();
    shape.moveTo(b.footprint[0][0], -b.footprint[0][1]);
    for (let i = 1; i < b.footprint.length; i++) {
      shape.lineTo(b.footprint[i][0], -b.footprint[i][1]);
    }
    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: h,
      bevelEnabled: false,
    });
    geo.rotateX(-Math.PI / 2);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.y = baseY;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData.buildingId = b.id;
    mesh.userData.role = "mainBox";
    group.add(mesh);

    // Per-floor outline at footprint perimeter.
    for (let f = 1; f < b.floors; f++) {
      const fy = baseY + f * FLOOR_HEIGHT;
      const pts: THREE.Vector3[] = b.footprint.map(
        ([x, z]) => new THREE.Vector3(x, fy, z),
      );
      pts.push(new THREE.Vector3(b.footprint[0][0], fy, b.footprint[0][1]));
      const lineGeo = new THREE.BufferGeometry().setFromPoints(pts);
      group.add(new THREE.Line(lineGeo, edgeMat));
    }
  } else {
    // Axis-aligned box (Draw tool + seed buildings).
    const box = new THREE.Mesh(new THREE.BoxGeometry(b.w, h, b.d), mat);
    box.position.set(b.x, baseY + h / 2, b.z);
    box.castShadow = true;
    box.receiveShadow = true;
    box.userData.buildingId = b.id;
    box.userData.role = "mainBox";
    group.add(box);

    const roof = new THREE.Mesh(new THREE.BoxGeometry(b.w + 0.3, 0.2, b.d + 0.3), mat);
    roof.position.set(b.x, baseY + h + 0.1, b.z);
    roof.castShadow = true;
    roof.userData.buildingId = b.id;
    roof.userData.role = "roof";
    group.add(roof);

    for (let f = 1; f < b.floors; f++) {
      const fy = baseY + f * FLOOR_HEIGHT;
      const hw = b.w / 2;
      const hd = b.d / 2;
      const pts = [
        new THREE.Vector3(b.x - hw, fy, b.z - hd),
        new THREE.Vector3(b.x + hw, fy, b.z - hd),
        new THREE.Vector3(b.x + hw, fy, b.z + hd),
        new THREE.Vector3(b.x - hw, fy, b.z + hd),
        new THREE.Vector3(b.x - hw, fy, b.z - hd),
      ];
      const lineGeo = new THREE.BufferGeometry().setFromPoints(pts);
      group.add(new THREE.Line(lineGeo, edgeMat));
    }
  }

  return group;
}

export function disposeBuildingGroup(group: THREE.Group): void {
  group.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.geometry.dispose();
    } else if (obj instanceof THREE.Line) {
      obj.geometry.dispose();
      if (Array.isArray(obj.material)) {
        obj.material.forEach((m) => m.dispose());
      } else {
        obj.material.dispose();
      }
    }
  });
  const role = group.userData.materialRole as MatRole | undefined;
  if (role) releaseMaterial(role);
}

export function rebuildBuildingsGroup(
  parent: THREE.Group,
  buildings: Building[],
): void {
  for (let i = parent.children.length - 1; i >= 0; i--) {
    const child = parent.children[i];
    parent.remove(child);
    if (child instanceof THREE.Group) disposeBuildingGroup(child);
  }
  for (const b of buildings) {
    parent.add(buildBuildingGroup(b));
  }
}
