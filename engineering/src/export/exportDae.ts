import * as THREE from "three";
import type { ExportDaeResult, ExportOptions } from "./types";
import { prepareExportRoot, type ExportSceneRefs } from "./cloneForExport";
import {
  writeCollada,
  type ColladaDocument,
  type ColladaGroupNode,
  type ColladaMaterial,
  type ColladaMesh,
} from "./colladaWriter";

// Phase 4 slice 2 — produce a Collada 1.4.1 file SketchUp imports natively.
//
// Pipeline mirrors exportObj.ts: prepareExportRoot does the clone /
// instance-bake / Y→Z rotation / canonical material naming. The DAE writer
// then walks the prepared root, collecting world-space vertex / normal data
// per Mesh and unique materials, and emits XML.
export function exportSceneToDae(
  refs: ExportSceneRefs,
  opts: ExportOptions,
): ExportDaeResult {
  const { root, materials, groups } = prepareExportRoot(refs, opts.geometry);

  // Collect mesh records per top-level group. Each group's subtree is
  // walked once; non-Mesh children (the contour Lines, if any ever ride
  // along) are silently skipped — Collada `<lines>` is a follow-up if/when
  // the export needs it, and currently no caller wires line geometry into
  // refs anyway.
  let geomCounter = 0;
  const colladaGroups: ColladaGroupNode[] = groups.map((g) => {
    const meshes: ColladaMesh[] = [];
    g.object.traverse((child) => {
      if (child instanceof THREE.Mesh && !(child instanceof THREE.InstancedMesh)) {
        const record = meshToRecord(child, `geom_${geomCounter++}`);
        if (record) meshes.push(record);
      }
    });
    return { id: g.id, name: g.name, meshes };
  });

  // Skip the root reference so the closure doesn't keep large geometries
  // alive longer than necessary. The clone's geometry/material are shared
  // refs, so disposing them would tear up the live scene — just drop the
  // local handle.
  void root;

  const colladaMaterials: ColladaMaterial[] = materials
    .map(threeMaterialToRecord)
    .filter((m): m is ColladaMaterial => m !== null);

  const doc: ColladaDocument = {
    groups: colladaGroups,
    materials: colladaMaterials,
    emitMaterials: opts.includeMaterials,
  };

  return { dae: writeCollada(doc) };
}

// Convert a single THREE.Mesh into a writer-ready ColladaMesh. Returns null
// if the mesh has no geometry data to emit (no positions, or unsupported
// material shape).
function meshToRecord(mesh: THREE.Mesh, id: string): ColladaMesh | null {
  const geometry = mesh.geometry;
  if (!(geometry instanceof THREE.BufferGeometry)) return null;

  const positionsAttr = geometry.getAttribute("position");
  if (!positionsAttr) return null;
  if (positionsAttr.count === 0) return null;

  // Three computes vertex normals when geometries are built via standard
  // factories (Box, Plane, Extrude, …). Defensive recompute when missing —
  // SketchUp draws a flat-shaded surface either way, but per-vertex normals
  // catch lighting smoothing more naturally for the user.
  if (!geometry.getAttribute("normal")) {
    geometry.computeVertexNormals();
  }
  const normalsAttr = geometry.getAttribute("normal");

  // Bake the world transform into the emitted positions / normals, the
  // same way OBJExporter does internally. mesh.matrixWorld is up-to-date
  // because prepareExportRoot called updateMatrixWorld(true) on the export
  // root before handing back.
  const worldMatrix = mesh.matrixWorld;
  const normalMatrix = new THREE.Matrix3().getNormalMatrix(worldMatrix);

  const v = new THREE.Vector3();
  const n = new THREE.Vector3();
  const positions: number[] = new Array(positionsAttr.count * 3);
  const normals: number[] = new Array(positionsAttr.count * 3);
  for (let i = 0; i < positionsAttr.count; i++) {
    v.fromBufferAttribute(positionsAttr, i).applyMatrix4(worldMatrix);
    positions[i * 3 + 0] = v.x;
    positions[i * 3 + 1] = v.y;
    positions[i * 3 + 2] = v.z;
    if (normalsAttr) {
      n.fromBufferAttribute(normalsAttr, i)
        .applyMatrix3(normalMatrix)
        .normalize();
      normals[i * 3 + 0] = n.x;
      normals[i * 3 + 1] = n.y;
      normals[i * 3 + 2] = n.z;
    } else {
      normals[i * 3 + 0] = 0;
      normals[i * 3 + 1] = 0;
      normals[i * 3 + 2] = 1;
    }
  }

  const indexAttr = geometry.getIndex();
  const indices: number[] | null = indexAttr
    ? Array.from(indexAttr.array as ArrayLike<number>)
    : null;

  // Multi-material meshes would need one <triangles> per material slot;
  // we don't have any in the current scene, so we read the first material
  // and ignore groups. If this ever fires for a real scene it's a clear
  // signal to extend the writer.
  const mat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
  const materialName = mat?.name ?? "default";

  return {
    id,
    name: mesh.name || id,
    positions,
    normals,
    indices,
    materialName,
  };
}

function threeMaterialToRecord(mat: THREE.Material): ColladaMaterial | null {
  if (!mat.name) return null;
  const colored = mat as THREE.Material & { color?: THREE.Color };
  if (!(colored.color instanceof THREE.Color)) return null;
  return {
    name: mat.name,
    color: [colored.color.r, colored.color.g, colored.color.b],
    opacity: typeof mat.opacity === "number" ? mat.opacity : 1,
  };
}
