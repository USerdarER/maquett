// Export workspace — Phase 4 slice 1 (OBJ only).
//
// Visual reference: design/handoff/editorPrototype/project/src/workspace-export.jsx.
// This phase ships a 2-column subset (the design's centre preview is dropped
// per project decision) with only the OBJ format card visible. The full
// design's catalogue, option blocks, and option controls are coded against —
// they unlock as VISIBLE_FORMAT_IDS grows in subsequent phases.
//
// Behaviour: clicking EXPORT calls the SceneExportHandle published by
// TopoModel, downloading an OBJ (and optional MTL) that any DCC tool with
// Wavefront support can open. A SketchUp-targeted writer is a separate
// follow-up — SketchUp's free tier doesn't import OBJ.
//
// Empty states: TopChrome's Export tab is reachable only after a scene is
// imported (App.tsx gates the editor on `state.importedScene !== null`), so
// the handle is normally available within a few frames of the editor mounting.
// During that brief gap, the EXPORT button stays disabled.

import { useState } from "react";
import { useEditState } from "../../editing/useEditState";
import {
  getVisibleFormatGroups,
  findFormatById,
} from "../../export/formats";
import { sanitizeFilename } from "../../export/sanitizeFilename";
import { downloadAsBlob } from "../../export/downloadFile";
import type {
  ExportFormatId,
  GeometryFlags,
  SceneExportHandle,
} from "../../export/types";
import { ExportFormatList } from "../export/ExportFormatList";
import { ExportOptionsPanel } from "../export/ExportOptionsPanel";
import {
  INITIAL_MESH_DECORATIVE,
  type MeshDecorativeState,
} from "../export/meshOptionsState";

const INITIAL_GEOMETRY: GeometryFlags = {
  buildings: true,
  terrain: true,
  roads: true,
  trees: false,
};

// First visible format. Phase 4 slice 1 has only "obj"; this falls back to
// the catalogue's first visible id so the workspace doesn't render an empty
// state if VISIBLE_FORMAT_IDS ever changes order.
function pickInitialFormat(): ExportFormatId {
  const groups = getVisibleFormatGroups();
  const first = groups[0]?.formats[0];
  return first?.id ?? "obj";
}

type Props = {
  sceneExportHandle: SceneExportHandle | null;
};

export function WorkspaceExport({ sceneExportHandle }: Props) {
  const { state } = useEditState();

  const [format, setFormat] = useState<ExportFormatId>(pickInitialFormat);
  const [filename, setFilename] = useState("maquett-export");
  const [geometry, setGeometry] = useState<GeometryFlags>(INITIAL_GEOMETRY);
  const [includeMaterials, setIncludeMaterials] = useState(true);
  const [meshDecorative, setMeshDecorative] = useState<MeshDecorativeState>(
    INITIAL_MESH_DECORATIVE,
  );

  const groups = getVisibleFormatGroups();
  const fmt = findFormatById(format);

  // Defensive — should never fire because pickInitialFormat covers the
  // empty-catalogue case, but ensures the panel is never undefined.
  if (!fmt) {
    return (
      <div className="flex flex-1 items-center justify-center bg-bg">
        <div className="font-mono text-[11px] uppercase tracking-[2px] text-dim">
          No export formats available
        </div>
      </div>
    );
  }

  const anyGeometryActive =
    geometry.buildings || geometry.terrain || geometry.roads || geometry.trees;
  const canExport = sceneExportHandle !== null && anyGeometryActive;

  const handleExport = () => {
    if (!sceneExportHandle) return;
    const safeName = sanitizeFilename(filename);
    const mtlFilename = `${safeName}.mtl`;
    const result = sceneExportHandle.exportToObj({
      geometry,
      includeMaterials,
      mtlFilename,
    });
    downloadAsBlob(`${safeName}.obj`, result.obj, "model/obj");
    if (result.mtl !== null) {
      downloadAsBlob(mtlFilename, result.mtl, "text/plain");
    }
  };

  return (
    <div className="flex flex-1 overflow-hidden bg-bg">
      <ExportFormatList
        groups={groups}
        selected={format}
        onSelect={setFormat}
      />
      <div className="flex-1" />
      <ExportOptionsPanel
        fmt={fmt}
        filename={filename}
        setFilename={setFilename}
        geometry={geometry}
        setGeometry={setGeometry}
        includeMaterials={includeMaterials}
        setIncludeMaterials={setIncludeMaterials}
        meshDecorative={meshDecorative}
        setMeshDecorative={setMeshDecorative}
        buildingCount={state.buildings.length}
        canExport={canExport}
        onExport={handleExport}
      />
    </div>
  );
}
