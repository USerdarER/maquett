// Types shared across the export pipeline. Lives here (not under ui/) because
// both the pure exporter and the UI workspace depend on it.

export type ExportFormatId =
  | "obj"
  | "fbx"
  | "gltf"
  | "stl"
  | "ifc"
  | "skp"
  | "dxf"
  | "dwg"
  | "svg"
  | "pdf"
  | "png";

export type ExportFormatGroupId = "3d-mesh" | "bim" | "2d-cad" | "image";

// Names that have an icon in src/ui/icons/index.tsx.
export type FormatGroupIconName = "Cube" | "Building" | "Plan" | "Camera";

export type ExportFormat = {
  id: ExportFormatId;
  name: string;
  desc: string;
  // Visible badge text in the format card. May differ from `id` because
  // SketchUp ships an .obj under the hood — the card reads ".obj", not
  // ".skp".
  extLabel: string;
  // Static estimate from the design. A real estimate replaces this in a
  // later phase.
  estSize: string;
};

export type ExportFormatGroup = {
  id: ExportFormatGroupId;
  label: string;
  iconName: FormatGroupIconName;
  formats: ExportFormat[];
};

// Which of the four scene families the user wants in the export. Mirrors the
// design's Geometry section: Buildings / Terrain mesh / Roads / Trees & greenery.
export type GeometryFlags = {
  buildings: boolean;
  terrain: boolean;
  roads: boolean;
  trees: boolean;
};

export type ExportOptions = {
  geometry: GeometryFlags;
  includeMaterials: boolean;
  // The .mtl filename to reference from the OBJ's `mtllib` line. Only
  // honoured when includeMaterials is true. Falls back to a sensible default
  // inside the exporter when omitted.
  mtlFilename?: string;
};

export type ExportObjResult = {
  obj: string;
  // Null when includeMaterials is false.
  mtl: string | null;
};

// Wrapped scene-bound handle published by TopoModel through the
// `onSceneReady` callback. The handle keeps THREE.* types out of UI
// consumers — WorkspaceExport just calls `exportToObj(opts)`.
export type SceneExportHandle = {
  exportToObj: (opts: ExportOptions) => ExportObjResult;
};
