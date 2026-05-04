import type {
  ExportFormatGroup,
  ExportFormatId,
  ExportFormat,
} from "./types";

// Append IDs here when each subsequent pipeline lands. The UI filters the
// catalogue against this list, so a future engineer adding "stl" or "gltf"
// only needs to wire the exporter and add the id below — no layout changes
// required.
//
// Slice 1 (2026-05-03) — "obj" via Three's OBJExporter + a hand-rolled MTL.
// Slice 2 (2026-05-04) — "skp" routed through a hand-rolled Collada (.dae)
// writer. SketchUp's free tier doesn't import OBJ but does import .dae
// natively in every tier; the SKP card's badge therefore reads .dae.
// ADR-027.
export const VISIBLE_FORMAT_IDS: readonly ExportFormatId[] = ["obj", "skp"];

// Full design catalogue. Mirrors workspace-export.jsx FORMAT_GROUPS in the
// editor prototype. Items not in VISIBLE_FORMAT_IDS render zero visible cards
// and their group section is hidden by getVisibleFormatGroups().
export const FORMAT_GROUPS: readonly ExportFormatGroup[] = [
  {
    id: "3d-mesh",
    label: "3D Mesh",
    iconName: "Cube",
    formats: [
      { id: "obj",  name: "OBJ",        desc: "Wavefront · widely compatible", extLabel: ".obj",  estSize: "~14 MB" },
      { id: "fbx",  name: "FBX",        desc: "Autodesk · with materials",     extLabel: ".fbx",  estSize: "~22 MB" },
      { id: "gltf", name: "glTF / GLB", desc: "Web-ready · PBR materials",     extLabel: ".gltf", estSize: "~9 MB"  },
      { id: "stl",  name: "STL",        desc: "3D printing · solid mesh",      extLabel: ".stl",  estSize: "~11 MB" },
    ],
  },
  {
    id: "bim",
    label: "BIM",
    iconName: "Building",
    formats: [
      { id: "ifc", name: "IFC",      desc: "BIM · semantic building data",      extLabel: ".ifc", estSize: "~6 MB"  },
      { id: "skp", name: "SketchUp", desc: "Collada · all SketchUp versions", extLabel: ".dae", estSize: "~12 MB" },
    ],
  },
  {
    id: "2d-cad",
    label: "2D / CAD",
    iconName: "Plan",
    formats: [
      { id: "dxf", name: "DXF", desc: "AutoCAD interchange",  extLabel: ".dxf", estSize: "~2 MB"   },
      { id: "dwg", name: "DWG", desc: "Native AutoCAD",       extLabel: ".dwg", estSize: "~2 MB"   },
      { id: "svg", name: "SVG", desc: "Vector · web & print", extLabel: ".svg", estSize: "~280 KB" },
    ],
  },
  {
    id: "image",
    label: "Image / Print",
    iconName: "Camera",
    formats: [
      { id: "pdf", name: "PDF", desc: "Printable plan sheet",        extLabel: ".pdf", estSize: "~1.4 MB" },
      { id: "png", name: "PNG", desc: "Raster render · transparent", extLabel: ".png", estSize: "~3 MB"   },
    ],
  },
];

// Returns the catalogue with each group's format list filtered to the visible
// IDs. Groups with zero visible formats are omitted entirely.
export function getVisibleFormatGroups(): ExportFormatGroup[] {
  const visible = new Set<ExportFormatId>(VISIBLE_FORMAT_IDS);
  const out: ExportFormatGroup[] = [];
  for (const group of FORMAT_GROUPS) {
    const formats = group.formats.filter((f) => visible.has(f.id));
    if (formats.length === 0) continue;
    out.push({ ...group, formats });
  }
  return out;
}

// Lookup helper for the right-panel header (`<format>` options).
export function findFormatById(id: ExportFormatId): ExportFormat | undefined {
  for (const g of FORMAT_GROUPS) {
    const f = g.formats.find((x) => x.id === id);
    if (f) return f;
  }
  return undefined;
}
