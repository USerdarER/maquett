import { useEffect } from "react";
import type { Dispatch } from "react";
import type { EditAction, EditMode, EditState } from "./useEditState";

export function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || target.isContentEditable;
}

// Pure event handler — exported for testing without a DOM harness. Mirrors
// the shape established by `toolHotkeys.ts`, `undoRedoHotkeys.ts`, and
// `previewKeybindings.ts`. Takes only the EditState fields it actually
// reads (`mode`, `selectedId`) so `useKeybindings`'s effect deps stay narrow
// — listing the whole state would re-register the listener on every reducer
// dispatch (e.g. floor edits, building additions) rather than only when the
// fields that drive the Esc priority ladder change.
//
// Returns void rather than a consumed-bool because the Esc branches
// deliberately don't preventDefault (Esc has no browser default that matters
// in the editor context); the Delete branch preventDefaults internally,
// keeping that responsibility in one place.
export function handleKeybinding(
  e: KeyboardEvent,
  mode: EditMode,
  selectedId: string | null,
  dispatch: Dispatch<EditAction>,
  previewMode: boolean,
): void {
  if (e.key === "Escape") {
    // Preview mode owns Esc — usePreviewKeybindings exits preview on Esc
    // and we yield here so the two window-level listeners don't race.
    if (previewMode) return;
    // Esc handles one thing at a time, in priority order.
    if (mode === "draw") { dispatch({ type: "cancelDraw" }); return; }
    if (mode === "measure") { dispatch({ type: "cancelMeasure" }); return; }
    if (mode === "select") {
      // Two-step exit: first Esc clears the selection, second Esc
      // leaves Select mode. Matches the layered-undo intuition users
      // already have for Esc.
      if (selectedId !== null) dispatch({ type: "deselect" });
      else dispatch({ type: "cancelSelect" });
      return;
    }
    if (selectedId !== null) dispatch({ type: "deselect" });
    return;
  }
  if (e.key === "Delete" || e.key === "Backspace") {
    if (isEditableTarget(e.target)) return;
    if (selectedId !== null) {
      e.preventDefault();
      dispatch({ type: "deleteSelected" });
    }
  }
}

export function useKeybindings(
  state: EditState,
  dispatch: Dispatch<EditAction>,
  enabled: boolean,
  previewMode: boolean,
): void {
  useEffect(() => {
    if (!enabled) return;
    const onKeyDown = (e: KeyboardEvent) => {
      handleKeybinding(e, state.mode, state.selectedId, dispatch, previewMode);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [enabled, state.mode, state.selectedId, dispatch, previewMode]);
}
