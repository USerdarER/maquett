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
  // SketchUp routes through a Collada writer — the card reads ".dae",
  // not ".skp".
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

// Which scene families the user wants in the export. ADR-038 adds dedicated
// flags for the four detail-flag features that were promoted to first-class
// scene groups (Landmarks, Monuments, Walls, Plazas) — pre-ADR-038 walls
// and monuments never reached the export pipeline at all because they
// weren't in `ExportSceneRefs`. The Plazas flag controls plaza slabs
// independently of Trees & greenery (parks).
export type GeometryFlags = {
  buildings: boolean;
  landmarks: boolean;
  monuments: boolean;
  walls: boolean;
  terrain: boolean;
  roads: boolean;
  plazas: boolean;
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

export type ExportDaeResult = {
  // Collada 1.4.1 XML document. SketchUp imports this natively in every
  // tier (Free / Web / Pro). Also opens cleanly in Blender, 3ds Max,
  // Cinema 4D, Rhino — Collada is the lowest common denominator across
  // DCC tools that don't speak OBJ (notably SketchUp Free).
  dae: string;
};

// Wrapped scene-bound handle published by TopoModel through the
// `onSceneReady` callback. The handle keeps THREE.* types out of UI
// consumers — WorkspaceExport just calls `exportToObj(opts)` /
// `exportToDae(opts)`.
export type SceneExportHandle = {
  exportToObj: (opts: ExportOptions) => ExportObjResult;
  exportToDae: (opts: ExportOptions) => ExportDaeResult;
};
