import * as THREE from "three";
import { OBJExporter } from "three/addons/exporters/OBJExporter.js";
import { theme, themeHex } from "../theme";
import type { ExportObjResult, ExportOptions } from "./types";
import { writeMtl } from "./objMtlWriter";

// References to the live scene's top-level groups, supplied by TopoModel via
// the SceneExportHandle. Any may be null if the scene hasn't built it yet.
export type ExportSceneRefs = {
  buildingsGroup: THREE.Group | null;
  terrainMesh: THREE.Mesh | null;
  roadsGroup: THREE.Group | null;
  landscapeGroup: THREE.Group | null;
};

// Map theme color → canonical material name. Selected (warm orange) maps back
// to "maquett_building" so a building that happens to be selected at export
// time doesn't ship out warm-coloured.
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

// Y → Z up: most DCC tools (Rhino, AutoCAD, 3ds Max, Cinema 4D) expect +Z up,
// while Three.js gives us +Y up. Rotating the export root by +π/2 around X
// maps (x, y, z) → (x, -z, y). A building roof at three's (0, 30, 0) lands
// at (0, 0, 30) in the OBJ. The "Z-up · meters" option in the design's
// Coordinate dropdown is exactly this convention.
const Y_TO_Z_UP_X_ROTATION = Math.PI / 2;

const DEFAULT_MTL_NAME = "maquett-export.mtl";

export function exportSceneToObj(
  refs: ExportSceneRefs,
  opts: ExportOptions,
): ExportObjResult {
  const root = new THREE.Group();
  root.name = "maquett_export";

  // Selectively append CLONED subtrees. Three's `traverse` does not skip
  // `visible: false`, so visibility-toggling would still bake the geometry
  // into the OBJ. Only-add-when-active is the only correct strategy.
  appendIfActive(root, opts.geometry.buildings, refs.buildingsGroup);
  appendIfActive(root, opts.geometry.terrain, refs.terrainMesh);
  appendIfActive(root, opts.geometry.roads, refs.roadsGroup);
  appendIfActive(root, opts.geometry.trees, refs.landscapeGroup);

  // OBJExporter walks Mesh/Line/Points but ignores InstancedMesh's per-
  // instance matrix — all N instances would collapse to one. The landscape
  // group carries trees as InstancedMesh, so we pre-bake them into N child
  // meshes. Safe to mutate because `clone(true)` already detached the
  // exported subtree from the live scene graph.
  expandInstancedMeshes(root);

  // Apply axis flip on the parent. OBJExporter bakes mesh.matrixWorld into
  // every vertex, so the rotation needs a forced matrix update before parse
  // — without `updateMatrixWorld(true)` the children would still report
  // their pre-rotation world matrices.
  root.rotation.x = Y_TO_Z_UP_X_ROTATION;
  root.updateMatrixWorld(true);

  // Walk and assign canonical material names. OBJExporter only emits
  // `usemtl <name>` when material.name is non-empty; the role-keyed shared
  // materials in materialCache.ts don't set a name, so without this loop
  // the OBJ would contain no material references and the MTL would be
  // unused. Names are stable per material reference, so re-export is
  // idempotent.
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

  let obj = new OBJExporter().parse(root);

  // OBJExporter does not write the `mtllib` directive (its JSDoc explicitly
  // notes it can't emit MTL). Prepend a header + the mtllib reference.
  const header: string[] = [
    "# Exported from Maquett — units: meters, axes: +Z up",
  ];
  let mtl: string | null = null;
  if (opts.includeMaterials) {
    const mtlName = opts.mtlFilename ?? DEFAULT_MTL_NAME;
    header.push(`mtllib ${mtlName}`);
    mtl = writeMtl([...materialsByName.values()]);
  }

  obj = header.join("\n") + "\n" + obj;
  if (!obj.endsWith("\n")) obj += "\n";

  return { obj, mtl };
}

function appendIfActive(
  root: THREE.Group,
  active: boolean,
  src: THREE.Object3D | null,
): void {
  if (!active || !src) return;
  // `clone(true)` does a deep copy of the Object3D tree but shares geometry
  // and material references — exactly what we want. Disposing the clone
  // later would free the live scene's GPU buffers; we just drop the
  // reference and let GC reap the wrappers.
  const clone = src.clone(true);
  root.add(clone);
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
  // Mutate `.name` so OBJExporter emits `usemtl <name>`. Idempotent: if the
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
