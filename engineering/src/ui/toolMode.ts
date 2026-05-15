// Active-tool state — per-workspace UI state for the icon rail (Step 5) and
// the right-panel tool router (Step 8). The hook itself is naïve `useState`;
// the adapter `applyToolTransition` bridges the local tool to the existing
// `useEditState` reducer per the table in
// engineering/docs/PHASE_3/SPEC.md#step-4--active-tool-state.
//
// Non-breaking addition per ADR-019: nothing in App.tsx imports this yet.
// Step 5 (icon rail) is the first consumer; Step 11 wires it into App.tsx.

import { useState } from "react";

export type ActiveTool =
  | null
  | "select"
  | "draw"
  | "extrude"
  | "reshape"
  | "roof"
  | "paint"
  | "terrain"
  | "annotate"
  | "measure"
  | "section"
  | "help"
  | "settings";

export type ToolId = NonNullable<ActiveTool>;

// Long-form labels used by IconRail tooltips. Mirrors the prototype's
// "Draw volume" / "Terrain sculpt" / "Controls & keys" wording.
export const TOOL_LABELS: Record<ToolId, string> = {
  select: "Select",
  draw: "Draw volume",
  extrude: "Extrude",
  reshape: "Reshape",
  roof: "Roof",
  paint: "Paint",
  terrain: "Terrain sculpt",
  annotate: "Annotate",
  measure: "Measure",
  section: "Section cut",
  help: "Controls & keys",
  settings: "Preferences",
};

// Short-form labels used in the right-panel tab strip — tabs have less
// horizontal room than rail tooltips, so shorten the multi-word ones.
export const TOOL_TAB_LABELS: Record<ToolId, string> = {
  select: "Select",
  draw: "Draw",
  extrude: "Extrude",
  reshape: "Reshape",
  roof: "Roof",
  paint: "Paint",
  terrain: "Terrain",
  annotate: "Annotate",
  measure: "Measure",
  section: "Section",
  help: "Help",
  settings: "Settings",
};

export function useActiveTool(): {
  tool: ActiveTool;
  setTool: (t: ActiveTool) => void;
} {
  const [tool, setTool] = useState<ActiveTool>(null);
  return { tool, setTool };
}

// The narrow subset of EditAction the tool adapter is allowed to dispatch.
// Declaring it inline (instead of importing `EditAction`) documents the
// adapter's contract: it only emits these five reducer actions, never any
// other. Function-parameter contravariance makes the consumer's full
// `Dispatch<EditAction>` from `useEditState` assignable to `ToolDispatch`
// without a cast.
export type ToolDispatch = (
  action:
    | { type: "deselect" }
    | { type: "enterSelectMode" }
    | { type: "cancelSelect" }
    | { type: "enterDrawMode" }
    | { type: "cancelDraw" }
    | { type: "enterMeasureMode" }
    | { type: "cancelMeasure" },
) => void;

// Bridges local tool state and the EditState reducer. The rail's onPick
// handler computes `next = (tool === t ? null : t)` (the toggle rule from
// SPEC §"Step 4") and calls this with `(next, prev, selectedId, dispatch)`;
// the caller still owns calling `setTool(next)` to update local state.
//
// SPEC table (verbatim):
//
//   prev=select,  next != select  → cancelSelect       (reducer no-ops if already idle;
//                                                       cancelSelect also clears selectedId
//                                                       so the right panel falls back to
//                                                       Default / Site / Layers)
//   prev=draw,    next != draw    → cancelDraw         (reducer no-ops if already idle)
//   prev=measure, next != measure → cancelMeasure      (reducer no-ops if already idle)
//   next=select                   → enterSelectMode    (selectedId preserved on entry, but
//                                                       in practice it is always null here
//                                                       because cancelSelect / cancelDraw /
//                                                       cancelMeasure cleared it)
//   next=draw                     → enterDrawMode      (reducer clears selectedId itself)
//   next=measure                  → enterMeasureMode   (reducer clears selectedId itself)
//   next=help                     → no further dispatch (selectedId is already null —
//                                    selection only exists while mode === "select")
//   next=null                     → cancellations above are sufficient
//   next=any other stub           → deselect when selectedId !== null
//                                    (extrude / reshape / roof / paint / terrain /
//                                     annotate / section / settings — reducer stays idle)
export function applyToolTransition(
  next: ActiveTool,
  prev: ActiveTool,
  selectedId: string | null,
  dispatch: ToolDispatch,
): void {
  if (next === prev) return;

  if (prev === "select") dispatch({ type: "cancelSelect" });
  if (prev === "draw") dispatch({ type: "cancelDraw" });
  if (prev === "measure") dispatch({ type: "cancelMeasure" });

  switch (next) {
    case null:
    case "help":
      return;
    case "select":
      dispatch({ type: "enterSelectMode" });
      return;
    case "draw":
      dispatch({ type: "enterDrawMode" });
      return;
    case "measure":
      dispatch({ type: "enterMeasureMode" });
      return;
    default:
      if (selectedId !== null) dispatch({ type: "deselect" });
      return;
  }
}
