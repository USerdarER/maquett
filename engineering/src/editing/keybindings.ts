import { useEffect } from "react";
import type { Dispatch } from "react";
import type { EditAction, EditState } from "./useEditState";

export function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || target.isContentEditable;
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
      if (e.key === "Escape") {
        // Preview mode owns Esc — usePreviewKeybindings exits preview on Esc
        // and we yield here so the two window-level listeners don't race.
        if (previewMode) return;
        // Esc handles one thing at a time, in priority order.
        if (state.mode === "draw") { dispatch({ type: "cancelDraw" }); return; }
        if (state.mode === "measure") { dispatch({ type: "cancelMeasure" }); return; }
        if (state.mode === "select") {
          // Two-step exit: first Esc clears the selection, second Esc
          // leaves Select mode. Matches the layered-undo intuition users
          // already have for Esc.
          if (state.selectedId !== null) dispatch({ type: "deselect" });
          else dispatch({ type: "cancelSelect" });
          return;
        }
        if (state.selectedId !== null) dispatch({ type: "deselect" });
        return;
      }
      if (e.key === "Delete" || e.key === "Backspace") {
        if (isEditableTarget(e.target)) return;
        if (state.selectedId !== null) {
          e.preventDefault();
          dispatch({ type: "deleteSelected" });
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [enabled, state.mode, state.selectedId, dispatch, previewMode]);
}
