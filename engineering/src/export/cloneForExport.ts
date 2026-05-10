import * as THREE from "three";
import { theme, themeHex } from "../theme";
import type { GeometryFlags } from "./types";

// References to the live scene's top-level groups, supplied by TopoModel via
// the SceneExportHandle. Any may be null if the scene hasn't built it yet.
// ADR-038: walls, monuments, landmark-kind buildings, tower-kind buildings,
// and plazas all flow through here now. Pre-ADR-038, walls/monuments never
// reached export; landmark and tower buildings rode along inside
// buildingsGroup; plazas were inside the parks subgroup of landscapeGroup.
// Each is now its own ref so the export panel's per-family toggles can flip
// them independently.
export type ExportSceneRefs = {
  buildingsGroup: THREE.Group | null;
  landmarksGroup: THREE.Group | null;
  towerBuildingsGroup: THREE.Group | null;
  wallsGroup: THREE.Group | null;
  monumentsGroup: THREE.Group | null;
  terrainMesh: THREE.Mesh | null;
  roadsGroup: THREE.Group | null;
  landscapeGroup: THREE.Group | null;
  plazasGroup: THREE.Group | null;
};

// Map theme color → canonical material name. Selected (warm orange) maps back
// to "maquett_building" so a building that happens to be selected at export
// time doesn't ship out warm-coloured. Shared between OBJ and DAE writers so
// a model exported as both formats references the same material names.
const MATERIAL_NAME_BY_HEX: Record<string, string> = {
  [themeHex(theme.building)]:         "maquett_building",
  [themeHex(theme.buildingSelected)]: "maquett_building",
  [themeHex(theme.terrain)]:          "maquett_terrain",
  [themeHex(theme.contour)]:          "maquett_contour",
  [themeHex(theme.road)]:             "maquett_road",
  [themeHex(theme.tree)]:             "maquett_tree",
  [themeHex(theme.treeTrunk)]:        "maquett_tree_trunk",
  [themeHex(theme.park)]:             "maquett_park",
  [themeHex(theme.water)]:            "maquett_water",
  [themeHex(theme.edge)]:             "maquett_edge",
};

// Y → Z up: most DCC tools (Rhino, AutoCAD, 3ds Max, Cinema 4D, SketchUp)
// expect +Z up, while Three.js gives us +Y up. Rotating the export root by
// +π/2 around X maps (x, y, z) → (x, -z, y). A building roof at three's
// (0, 30, 0) lands at (0, 0, 30) in the export. The "Z-up · meters" option
// in the design's Coordinate dropdown is exactly this convention.
export const Y_TO_Z_UP_X_ROTATION = Math.PI / 2;

// Top-level family inside the prepared export root. The DAE writer turns
// each into a Collada <node>; OBJ doesn't use this list (OBJExporter walks
// the whole root).
export type PreparedGroup = {
  id: string;     // "grp_buildings" / "grp_terrain" / "grp_roads" / "grp_landscape"
  name: string;   // "buildings"     / "terrain"     / "roads"     / "landscape"
  object: THREE.Object3D; // the cloned subtree, already a child of `root`
};

// Output of prepareExportRoot — the cloned, axis-flipped, instance-baked,
// material-named subtree both writers consume.
export type PreparedExport = {
  root: THREE.Group;
  // Unique materials keyed by canonical name. Order is insertion order, so
  // re-export of the same scene yields a stable material list.
  materials: THREE.Material[];
  // Active top-level families in the order they were added to root.
  groups: PreparedGroup[];
};

// Build the export root once, in the form OBJ + DAE both want:
//   - active subtrees deep-cloned (per opts.geometry)
//   - InstancedMesh trees expanded into N child meshes
//   - parent rotation applied so children's worldMatrix is Z-up
//   - canonical material names assigned
export function prepareExportRoot(
  refs: ExportSceneRefs,
  geometry: GeometryFlags,
): PreparedExport {
  const root = new THREE.Group();
  root.name = "maquett_export";
  const groups: PreparedGroup[] = [];

  // Selectively append CLONED subtrees. Three's `traverse` does not skip
  // `visible: false`, so visibility-toggling would still bake the geometry
  // into the export. Only-add-when-active is the only correct strategy.
  // Keep a parallel `groups` list so consumers (the DAE writer) can name
  // each top-level family without re-reading object.name. ADR-038: each
  // newly-promoted family appends as its own top-level group so a DCC tool
  // imports Landmarks / Monuments / Walls / Plazas as named, hideable
  // layers (Rhino, AutoCAD, SketchUp all preserve top-level node names).
  appendIfActive(root, groups, geometry.buildings, refs.buildingsGroup,        "grp_buildings", "buildings");
  appendIfActive(root, groups, geometry.landmarks, refs.landmarksGroup,        "grp_landmarks", "landmarks");
  // Tower-kind buildings ride with the Monuments family because they came
  // in under the Monuments import flag (man_made=tower). One toggle, one
  // export node.
  appendIfActive(root, groups, geometry.monuments, refs.monumentsGroup,        "grp_monuments", "monuments");
  appendIfActive(root, groups, geometry.monuments, refs.towerBuildingsGroup,   "grp_monument_towers", "monument_towers");
  appendIfActive(root, groups, geometry.walls,     refs.wallsGroup,            "grp_walls",     "walls");
  appendIfActive(root, groups, geometry.terrain,   refs.terrainMesh,           "grp_terrain",   "terrain");
  appendIfActive(root, groups, geometry.roads,     refs.roadsGroup,            "grp_roads",     "roads");
  appendIfActive(root, groups, geometry.plazas,    refs.plazasGroup,           "grp_plazas",    "plazas");
  // The "trees" toggle clones the whole landscape root, but plazas is a
  // subgroup of that root (so disposal traverses it) AND now exports
  // separately via geometry.plazas. Strip the plazas subgroup from the
  // landscape clone so a Trees-and-Plazas export doesn't ship plazas
  // twice — and a Trees-without-Plazas export doesn't smuggle plazas in.
  appendIfActiveFiltered(
    root, groups, geometry.trees, refs.landscapeGroup,
    "grp_landscape", "landscape",
    (child) => (child as { userData?: { kind?: string } }).userData?.kind === "plazas",
  );

  // OBJExporter walks Mesh/Line/Points but ignores InstancedMesh's per-
  // instance matrix — all N instances would collapse to one. The same
  // applies to a hand-rolled DAE walker. The landscape group carries trees
  // as InstancedMesh, so we pre-bake them into N child meshes. Safe to
  // mutate because `clone(true)` already detached the exported subtree
  // from the live scene graph.
  expandInstancedMeshes(root);

  // Apply axis flip on the parent. Both OBJExporter and our DAE walker
  // bake mesh.matrixWorld into every vertex, so the rotation needs a
  // forced matrix update before reading — without `updateMatrixWorld(true)`
  // the children would still report their pre-rotation world matrices.
  root.rotation.x = Y_TO_Z_UP_X_ROTATION;
  root.updateMatrixWorld(true);

  // Walk and assign canonical material names. OBJExporter only emits
  // `usemtl <name>` when material.name is non-empty; the role-keyed shared
  // materials in materialCache.ts don't set a name, so without this loop
  // the OBJ would contain no material references and the MTL would be
  // unused. The DAE writer keys its <material id>s off the same names, so
  // the same walk feeds both.
  const materialsByName = new Map<string, THREE.Material>();
  root.traverse((obj) => {
    const candidate = obj as { material?: THREE.Material | THREE.Material[] };
    const mat = candidate.material;
    if (!mat) return;
    if (Array.isArray(mat)) {
      for (const m of mat) registerMaterial(m, materialsByName);
    } else {
      registerMaterial(mat, materialsByName);
    }
  });

  return { root, materials: [...materialsByName.values()], groups };
}

function appendIfActive(
  root: THREE.Group,
  groups: PreparedGroup[],
  active: boolean,
  src: THREE.Object3D | null,
  id: string,
  name: string,
): void {
  if (!active || !src) return;
  // `clone(true)` does a deep copy of the Object3D tree but shares geometry
  // and material references — exactly what we want. Disposing the clone
  // later would free the live scene's GPU buffers; we just drop the
  // reference and let GC reap the wrappers.
  const clone = src.clone(true);
  root.add(clone);
  groups.push({ id, name, object: clone });
}

// Variant that drops direct children of the cloned subtree matching a
// predicate. Used by the landscape clone to evict the plazas subgroup,
// which exports separately under its own toggle (ADR-038).
function appendIfActiveFiltered(
  root: THREE.Group,
  groups: PreparedGroup[],
  active: boolean,
  src: THREE.Object3D | null,
  id: string,
  name: string,
  shouldDrop: (child: THREE.Object3D) => boolean,
): void {
  if (!active || !src) return;
  const clone = src.clone(true);
  // Iterate backwards because remove() splices the children array.
  for (let i = clone.children.length - 1; i >= 0; i--) {
    if (shouldDrop(clone.children[i])) clone.remove(clone.children[i]);
  }
  root.add(clone);
  groups.push({ id, name, object: clone });
}

function expandInstancedMeshes(root: THREE.Object3D): void {
  // Collect first, mutate after — mutating the tree mid-traverse skips
  // siblings.
  const targets: Array<{ inst: THREE.InstancedMesh; parent: THREE.Object3D }> = [];
  root.traverse((obj) => {
    if (obj instanceof THREE.InstancedMesh && obj.parent) {
      targets.push({ inst: obj, parent: obj.parent });
    }
  });

  const tmp = new THREE.Matrix4();
  for (const { inst, parent } of targets) {
    const expanded = new THREE.Group();
    expanded.name = inst.name || "instanced";
    const mat = Array.isArray(inst.material) ? inst.material[0] : inst.material;
    for (let i = 0; i < inst.count; i++) {
      inst.getMatrixAt(i, tmp);
      const mesh = new THREE.Mesh(inst.geometry, mat);
      mesh.applyMatrix4(tmp);
      expanded.add(mesh);
    }
    parent.remove(inst);
    parent.add(expanded);
  }
}

function registerMaterial(
  mat: THREE.Material,
  out: Map<string, THREE.Material>,
): void {
  const name = canonicalNameFor(mat);
  // Mutate `.name` so OBJExporter emits `usemtl <name>` and the DAE writer
  // can use the same string as the <material id>. Idempotent: if the
  // material already has the canonical name we just re-set the same string.
  mat.name = name;
  if (!out.has(name)) out.set(name, mat);
}

function canonicalNameFor(mat: THREE.Material): string {
  // Color-bearing materials (MeshStandardMaterial, LineBasicMaterial,
  // MeshBasicMaterial, …) all expose a `.color`. Match against the theme
  // palette first; fall back to a stable id-based name for anything else
  // (custom shader passes etc., not currently used in Maquett's scene).
  const candidate = mat as THREE.Material & { color?: THREE.Color };
  if (candidate.color instanceof THREE.Color) {
    const hex = "#" + candidate.color.getHexString();
    const known = MATERIAL_NAME_BY_HEX[hex];
    if (known) return known;
  }
  if (mat.name) return mat.name;
  // Stable per-material identifier when nothing is in the theme palette.
  // Three.js's Material.id isn't exposed in the public typings, but uuid is.
  return `material_${mat.uuid.replace(/-/g, "").slice(0, 8)}`;
}
