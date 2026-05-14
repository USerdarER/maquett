// Bottom-centre contextual hint pill — a single icon + one-line instruction
// that describes what a click will do given the active rail tool. Replaces
// the old `DrawHint` and `MeasureHint`, which had separate top-centre hints
// each with its own per-mode message branching (corner-1 vs corner-2;
// live-distance vs final-distance). The new hint is a flat dictionary keyed
// on `NonNullable<ActiveTool> | "idle"` — picking a tool selects that
// entry; `tool === null` falls back to the `idle` entry ("pick a tool from
// the rail"). The `SELECTED_MSG` override replaces the hint whenever a
// building is selected; in practice this only fires while the user is in
// Select mode, since selection is cleared on mode exit.
//
// Visual reference: design/handoff/editorPrototype/project/src/workspace-3d.jsx
// (ContextHint, lines 77–106). Copy diverges from the prototype in two
// places: select-state drops the "drag to move · drag-rect to multi-select"
// fragment (both reference Phase-4 features), and Help / Settings get their
// own entries instead of falling through to select.
//
// Position is `bottom-4 left-1/2 -translate-x-1/2` — the old hints used
// top-centre; the move to bottom keeps the pill clear of Step 9's top-right
// viewport overlay. The pill is `pointer-events-none` so it never intercepts
// clicks (the entire reason this is a single visual element rather than a
// button).
//
// Non-breaking addition per ADR-019: nothing in App.tsx imports this yet.
// Step 11 wires it into Workspace3D. The old DrawHint and MeasureHint keep
// rendering inside TopoModel until Step 12 deletes them.

import type { ReactNode } from "react";
import { Icons } from "../icons";
import type { ActiveTool } from "../toolMode";

type Props = {
  tool: ActiveTool;
  /** Selected building id; the SELECTED_MSG override fires whenever this is non-null. */
  selectedId: string | null;
  /** When true, fade the hint out (preview mode hides all chrome). */
  hidden?: boolean;
};

type Hint = { icon: ReactNode; msg: string };

// Static dictionary — built once at module load. Each icon is a regular
// React element so re-renders share the same instance.
const HINTS: Record<NonNullable<ActiveTool> | "idle", Hint> = {
  idle:     { icon: <Icons.Cursor   size={12} />, msg: "Pick a tool from the rail to start" },
  select:   { icon: <Icons.Cursor   size={12} />, msg: "Click a building to select  ·  Esc to clear" },
  draw:     { icon: <Icons.Rect     size={12} />, msg: "Click two corners to place a rectangular volume  ·  Esc to cancel" },
  extrude:  { icon: <Icons.Extrude  size={12} />, msg: "Click a face  ·  drag to push or pull" },
  reshape:  { icon: <Icons.Reshape  size={12} />, msg: "Drag vertices  ·  double-click an edge to add a vertex" },
  roof:     { icon: <Icons.Roof     size={12} />, msg: "Click a building  ·  pick a roof type from the panel" },
  paint:    { icon: <Icons.Paint    size={12} />, msg: "Pick a material  ·  click a face or building to apply" },
  terrain:  { icon: <Icons.Terrain  size={12} />, msg: "Drag on terrain to raise  ·  hold Alt to lower" },
  annotate: { icon: <Icons.Annotate size={12} />, msg: "Click to anchor  ·  type your label  ·  Enter to confirm" },
  measure:  { icon: <Icons.Measure  size={12} />, msg: "Click two points to measure distance" },
  section:  { icon: <Icons.Section  size={12} />, msg: "Drag the plane handle  ·  the model slices in real time" },
  help:     { icon: <Icons.Search   size={12} />, msg: "Browse keyboard shortcuts and controls" },
  settings: { icon: <Icons.Settings size={12} />, msg: "Adjust preferences and defaults" },
};

const SELECTED_MSG = "Building selected  ·  Delete to remove";

export function ContextHint({ tool, selectedId, hidden = false }: Props) {
  const key = tool ?? "idle";
  const base = HINTS[key];
  // Selection only exists in Select mode (cancelSelect clears it on exit),
  // so the override naturally scopes to that state without an explicit gate.
  const msg = selectedId !== null ? SELECTED_MSG : base.msg;

  return (
    <div
      className={`pointer-events-none absolute bottom-4 left-1/2 flex -translate-x-1/2 items-center gap-2.5 rounded-lg border border-stroke bg-panel/85 px-3.5 py-2 font-mono text-[11px] tracking-[0.3px] text-accent backdrop-blur-[8px] transition-opacity duration-[var(--chrome-slide-duration)] ease-[cubic-bezier(0.4,0,0.2,1)] ${
        hidden ? "opacity-0" : "opacity-100"
      }`}
    >
      <span className="text-warm">{base.icon}</span>
      <span>{msg}</span>
    </div>
  );
}
