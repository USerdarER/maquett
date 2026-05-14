import { useEffect } from "react";
import { isEditableTarget } from "./keybindings";

// Preview-mode shortcuts: P toggles, Esc exits when preview is on.
//
// Lives separately from `toolHotkeys.ts` (tool selection) and `keybindings.ts`
// (reducer-driven Esc/Delete). Preview mode is a workspace UI flag, not a
// tool and not an editing action — see SPEC discussion in App.tsx for why it
// lives in local useState rather than the EditState reducer.
//
// Esc precedence is resolved cooperatively: `useKeybindings` is given the
// current `previewMode` and skips its Esc branch when preview is on, so this
// hook can own Esc without racing the other window-level listener.

export function handlePreviewHotkey(
  e: KeyboardEvent,
  previewMode: boolean,
  setPreviewMode: (next: boolean) => void,
): boolean {
  if (e.metaKey || e.ctrlKey || e.altKey) return false;
  if (isEditableTarget(e.target)) return false;
  if (e.key.toLowerCase() === "p") {
    setPreviewMode(!previewMode);
    return true;
  }
  if (e.key === "Escape" && previewMode) {
    setPreviewMode(false);
    return true;
  }
  return false;
}

export function usePreviewKeybindings(
  previewMode: boolean,
  setPreviewMode: (next: boolean) => void,
  enabled: boolean,
): void {
  useEffect(() => {
    if (!enabled) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (handlePreviewHotkey(e, previewMode, setPreviewMode)) e.preventDefault();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [enabled, previewMode, setPreviewMode]);
}
