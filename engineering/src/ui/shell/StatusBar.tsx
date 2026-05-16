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
import { formatBboxCenter } from "../format";
import type { WorkspaceTab } from "./workspaceTab";

const APP_VERSION = `v${__APP_VERSION__}`;

type StatusBarProps = {
  tab: WorkspaceTab;
};

// StatusBar mounts inside the editor branch of App.tsx, which only renders
// once `state.importedScene` is non-null (Phase 5 / ADR-025). The procedural
// fallbacks the bar used to carry are unreachable.
export function StatusBar({ tab }: StatusBarProps) {
  const { state } = useEditState();
  const fps = useFrameRate(60);

  const scene = state.importedScene;
  if (!scene) return null;

  const bboxLabel = formatBboxCenter(scene.bbox);
  const sideW = scene.worldWidth;
  const sideH = scene.worldHeight;
  const area = sideW * sideH;
  const buildingCount = state.buildings.length;
  const roadCount = scene.roadPaths.length;
  const treeCount = scene.trees?.length ?? 0;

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
      <span>{`${Math.round(area).toLocaleString()} m²`}</span>
      <div className="h-4 w-px bg-stroke" />
      <span>{`${buildingCount} buildings · ${roadCount} roads · ${treeCount} trees · 1m contours`}</span>
      <div className="flex-1" />
      <span className="text-warm">{rightEdge}</span>
      <div className="h-4 w-px bg-stroke" />
      <span>{APP_VERSION}</span>
    </footer>
  );
}
