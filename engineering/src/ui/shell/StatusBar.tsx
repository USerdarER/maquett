// Status bar — 26 px footer with bbox label, dimensions, counts, per-tab
// right-edge label, and version.
//
// Visual reference: design/handoff/editorPrototype/project/src/app.jsx
// (StatusBar, lines 100–118).
//
// Non-breaking addition per ADR-019: nothing in App.tsx mounts this yet.
// Step 11 wires it in alongside the workspace switcher; until then the
// dev server keeps showing the old shell.

import { useEditState } from "../../editing/useEditState";
import { useFrameRate } from "../../scene/frameClock";
import type { BBox } from "../../geo/types";
import type { WorkspaceTab } from "./workspaceTab";

// Sourcing the version dynamically (Vite `define` or package.json import) is
// intentionally deferred — see SPEC.md Step 3 fallback. Bump on release.
const APP_VERSION = "v0.1.0-prototype";

const PROCEDURAL_BBOX_LABEL = "PROCEDURAL · 100m × 100m";
const PROCEDURAL_SIDE_M = 100;
const SEED_ROAD_COUNT = 3;

function formatBboxCenter(b: BBox): string {
  const lat = (b.north + b.south) / 2;
  const lng = (b.east + b.west) / 2;
  const latStr = `${Math.abs(lat).toFixed(4)}°${lat >= 0 ? "N" : "S"}`;
  const lngStr = `${Math.abs(lng).toFixed(4)}°${lng >= 0 ? "E" : "W"}`;
  return `${latStr} ${lngStr}`;
}

type StatusBarProps = {
  tab: WorkspaceTab;
};

export function StatusBar({ tab }: StatusBarProps) {
  const { state } = useEditState();
  const fps = useFrameRate(60);

  const scene = state.importedScene;
  const bboxLabel = scene?.bbox ? formatBboxCenter(scene.bbox) : PROCEDURAL_BBOX_LABEL;
  const sideW = scene ? scene.worldWidth : PROCEDURAL_SIDE_M;
  const sideH = scene ? scene.worldHeight : PROCEDURAL_SIDE_M;
  const buildingCount = state.buildings.length;
  const roadCount = scene?.roadPaths.length ?? SEED_ROAD_COUNT;
  const treeCount = scene?.trees?.length ?? 0;

  const rightEdge =
    tab === "3d"
      ? `WebGL · ${fps} fps`
      : tab === "2d"
        ? "VECTOR · 1:200"
        : "READY";

  return (
    <footer className="flex h-[26px] min-h-[26px] items-center gap-4 border-t border-stroke bg-panel-2 px-3.5 font-mono text-[10px] tracking-[0.8px] text-dim">
      <span>
        <span className="text-warm">●</span> {bboxLabel}
      </span>
      <div className="h-4 w-px bg-stroke" />
      <span>{`${sideW.toFixed(0)}m × ${sideH.toFixed(0)}m site`}</span>
      <div className="h-4 w-px bg-stroke" />
      <span>{`${buildingCount} buildings · ${roadCount} roads · ${treeCount} trees · 1m contours`}</span>
      <div className="flex-1" />
      <span className="text-warm">{rightEdge}</span>
      <div className="h-4 w-px bg-stroke" />
      <span>{APP_VERSION}</span>
    </footer>
  );
}
