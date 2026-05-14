// Top chrome — 44 px header with brand, project name, workspace tabs,
// undo/redo, import, and an autosave indicator (display-only).
//
// Visual reference: design/handoff/editorPrototype/project/src/app.jsx
// (TopChrome, lines 1–97).
//
// Non-breaking addition per ADR-019: nothing in App.tsx imports this yet.
// Step 11 wires it in alongside the workspace switcher.

import type { ReactNode } from "react";
import { Icons } from "../icons";
import { useAppearance } from "../appearance";
import type { WorkspaceTab } from "./workspaceTab";
import type { ImportStep } from "../../geo/importOrchestrator";
import type { TerrainBuildPhase } from "../../scene/terrainMesh";

const TABS: readonly { id: WorkspaceTab; label: string; icon: ReactNode }[] = [
  { id: "3d", label: "3D Model", icon: <Icons.Cube size={14} /> },
  { id: "2d", label: "2D Plan", icon: <Icons.Plan size={14} /> },
  { id: "export", label: "Export", icon: <Icons.Export size={14} /> },
];

// Compact mono-cap labels for each import phase. The "n/3" suffix gives the
// user a sense of forward motion across the sequential phase boundaries —
// even though elevation+OSM run in parallel under the hood, the banner
// advances in three discrete steps (see importOrchestrator.ts).
const IMPORT_STEP_LABELS: Record<ImportStep, string> = {
  elevation: "ELEVATION… 1/3",
  osm: "MAP DATA… 2/3",
  building: "ASSEMBLY… 3/3",
};

// Sub-labels for the worker phases (ADR-035). Fire after the orchestrator
// finishes — `state.isImporting` is already false at this point — so the
// label switches from `IMPORT_STEP_LABELS` to one of these. `cdt2d` is the
// long phase (~10 s on a 900 m bbox); the others typically blink past.
const TERRAIN_PHASE_LABELS: Record<TerrainBuildPhase, string> = {
  pslg: "ASSEMBLY · COLLECTING SAMPLES…",
  cleanPSLG: "ASSEMBLY · CLEANING GRAPH…",
  cdt2d: "ASSEMBLY · TRIANGULATING…",
  heights: "ASSEMBLY · SAMPLING HEIGHTS…",
};

type TopChromeProps = {
  tab: WorkspaceTab;
  setTab: (t: WorkspaceTab) => void;
  projectName: string;
  isImporting: boolean;
  importStep: ImportStep | null;
  terrainPhase: TerrainBuildPhase | null;
  onShowSite: () => void;
  onImport: () => void;
  onUndo: () => void;
  onRedo: () => void;
  canUndo: boolean;
  canRedo: boolean;
};

export function TopChrome({
  tab,
  setTab,
  projectName,
  isImporting,
  importStep,
  terrainPhase,
  onShowSite,
  onImport,
  onUndo,
  onRedo,
  canUndo,
  canRedo,
}: TopChromeProps) {
  // Label resolution order, most-specific first:
  //   1. terrainPhase     — worker is grinding (post-orchestrator).
  //   2. isImporting+step — orchestrator is fetching elevation/OSM.
  //   3. isImporting only — gap between dispatch and first onProgress call.
  //   4. idle             — "IMPORT".
  // The button stays enabled when only terrainPhase is set so the user can
  // re-import (which terminates the in-flight worker — terminate-on-restart,
  // ADR-035). Disabling on isImporting alone matches today's behaviour.
  const importLabel = terrainPhase
    ? TERRAIN_PHASE_LABELS[terrainPhase]
    : isImporting
      ? importStep
        ? IMPORT_STEP_LABELS[importStep]
        : "IMPORTING…"
      : "IMPORT";
  const [theme] = useAppearance();
  const brandSrc =
    theme === "light"
      ? "/maquett-brand-short-paper-blue-nobg.svg"
      : "/maquett-brand-short-light-on-dark-nobg.svg";
  return (
    <header className="relative flex h-11 min-h-11 items-center gap-3.5 border-b border-stroke bg-panel-2 px-3">
      {/* Brand + project */}
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={onShowSite}
          aria-label="Show site & layers"
          className="flex cursor-pointer items-center rounded border border-transparent bg-transparent px-1.5 py-1 transition-all duration-100 hover:border-warm-edge hover:bg-warm-soft"
        >
          <img src={brandSrc} alt="" className="h-4 w-4 select-none" draggable={false} />
        </button>
        <div className="h-4 w-px bg-stroke" />
        <button
          type="button"
          aria-label="Open project menu"
          className="flex cursor-pointer items-center gap-2 rounded bg-transparent px-2.5 py-1 font-sans text-xs text-accent transition-colors hover:bg-[rgba(255,255,255,0.04)]"
        >
          <Icons.Folder size={13} />
          <span>{projectName}</span>
          <Icons.ChevDown size={10} />
        </button>
      </div>

      {/* Workspace tabs — centered, absolute */}
      <div className="absolute left-1/2 top-1/2 flex -translate-x-1/2 -translate-y-1/2 gap-0.5 rounded-md border border-stroke bg-tab-tray p-[3px]">
        {TABS.map((t) => {
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`flex cursor-pointer items-center gap-2 rounded px-4 py-1.5 font-mono text-[11px] tracking-[1.5px] transition-all duration-100 ${
                active
                  ? "border border-warm-edge bg-warm-soft text-hi"
                  : "border border-transparent text-dim hover:text-accent"
              }`}
            >
              <span className={active ? "text-warm" : "text-dim"}>{t.icon}</span>
              <span>{t.label.toUpperCase()}</span>
            </button>
          );
        })}
      </div>

      {/* Spacer pushes the right region to the edge */}
      <div className="flex-1" />

      {/* Undo / Redo / Import / autosave */}
      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={onUndo}
          disabled={!canUndo}
          aria-label="Undo"
          title="Undo (⌘Z)"
          className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-md border border-transparent bg-transparent text-accent transition-colors hover:bg-[rgba(255,255,255,0.04)] disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent"
        >
          <Icons.Undo size={14} />
        </button>
        <button
          type="button"
          onClick={onRedo}
          disabled={!canRedo}
          aria-label="Redo"
          title="Redo (⌘⇧Z)"
          className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-md border border-transparent bg-transparent text-accent transition-colors hover:bg-[rgba(255,255,255,0.04)] disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent"
        >
          <Icons.Redo size={14} />
        </button>
        <div className="mx-1.5 h-4 w-px bg-stroke" />
        <button
          type="button"
          onClick={onImport}
          disabled={isImporting}
          className="flex cursor-pointer items-center gap-1.5 rounded-[5px] border border-stroke bg-[rgba(0,0,0,0.2)] px-3 py-1.5 font-mono text-[11px] tracking-[0.8px] text-accent transition-colors hover:bg-[rgba(255,255,255,0.04)] disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Icons.Map size={13} />
          <span>{importLabel}</span>
        </button>
        <div className="mx-1.5 h-4 w-px bg-stroke" />
        <span className="px-1 font-mono text-[9px] tracking-[1px] text-dim">SAVED 2m ago</span>
      </div>
    </header>
  );
}
