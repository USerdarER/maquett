// Export workspace — Phase 4, slices 1 + 2 wired (OBJ + Collada/.dae).
//
// Visual reference: design/handoff/editorPrototype/project/src/workspace-export.jsx.
// This phase ships a 2-column subset (the design's centre preview is dropped
// per project decision) with the OBJ and SketchUp format cards visible. The
// full design's catalogue, option blocks, and option controls are coded
// against — they unlock as VISIBLE_FORMAT_IDS grows in subsequent phases.
//
// Behaviour: clicking EXPORT calls the SceneExportHandle published by
// TopoModel. For OBJ, it downloads an OBJ (and optional MTL) that any DCC
// tool with Wavefront support can open. For SketchUp, it routes through a
// Collada (.dae) writer — SketchUp's free tier doesn't import OBJ but does
// import .dae natively in every tier. ADR-027.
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
  // ADR-038: Landmarks/Monuments/Walls default ON because they're typically
  // the part of a city the architect actually wants in their export
  // (Sultanahmet without Hagia Sophia is a strange object). Plazas default
  // OFF mirroring trees — they're a "designed surface" layer that not
  // every workflow wants in an OBJ.
  landmarks: true,
  monuments: true,
  walls: true,
  terrain: true,
  roads: true,
  plazas: false,
  trees: false,
};

// First visible format. Falls back to the catalogue's first visible id so
// the workspace doesn't render an empty state if VISIBLE_FORMAT_IDS ever
// changes order.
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
    geometry.buildings ||
    geometry.landmarks ||
    geometry.monuments ||
    geometry.walls ||
    geometry.terrain ||
    geometry.roads ||
    geometry.plazas ||
    geometry.trees;
  const canExport = sceneExportHandle !== null && anyGeometryActive;

  const handleExport = () => {
    if (!sceneExportHandle) return;
    const safeName = sanitizeFilename(filename);

    if (format === "skp") {
      const { dae } = sceneExportHandle.exportToDae({
        geometry,
        includeMaterials,
      });
      // model/vnd.collada+xml is the IANA-registered media type for .dae;
      // browsers don't sniff it for downloads but DCC tools sometimes use
      // it when re-uploading.
      downloadAsBlob(`${safeName}.dae`, dae, "model/vnd.collada+xml");
      return;
    }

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
