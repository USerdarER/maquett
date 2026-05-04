import { OBJExporter } from "three/addons/exporters/OBJExporter.js";
import type { ExportObjResult, ExportOptions } from "./types";
import { prepareExportRoot, type ExportSceneRefs } from "./cloneForExport";
import { writeMtl } from "./objMtlWriter";

const DEFAULT_MTL_NAME = "maquett-export.mtl";

export function exportSceneToObj(
  refs: ExportSceneRefs,
  opts: ExportOptions,
): ExportObjResult {
  const { root, materials } = prepareExportRoot(refs, opts.geometry);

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
    mtl = writeMtl(materials);
  }

  obj = header.join("\n") + "\n" + obj;
  if (!obj.endsWith("\n")) obj += "\n";

  return { obj, mtl };
}
