import { useEffect } from "react";
import { isEditableTarget } from "./keybindings";

// Pure event handler — exported for testing without a DOM harness. Returns
// true if the event was consumed (caller should preventDefault). Mirrors the
// shape of `handleToolHotkey` so future shortcut work stays consistent.
//
// Combinations:
//   Cmd/Ctrl + Z              → undo
//   Cmd/Ctrl + Shift + Z      → redo
//   Ctrl + Y                  → redo (Windows alternate)
//
// Skipped:
//   - Alt held (avoid macOS dead-key composition like ⌥Z).
//   - Focus inside <input>/<textarea>/contenteditable (let the browser's
//     native textfield undo run; app undo only fires when focus is outside
//     editable fields). Matches the V-key and Delete precedents.
export function handleUndoRedoHotkey(
  e: KeyboardEvent,
  onUndo: () => void,
  onRedo: () => void,
): boolean {
  if (e.altKey) return false;
  if (isEditableTarget(e.target)) return false;
  const cmd = e.metaKey || e.ctrlKey;
  if (!cmd) return false;
  const key = e.key.toLowerCase();
  if (key === "z") {
    if (e.shiftKey) onRedo();
    else onUndo();
    return true;
  }
  // Ctrl+Y is the Windows redo convention. Cmd+Y is browser history on macOS,
  // so it stays unbound.
  if (key === "y" && e.ctrlKey && !e.metaKey && !e.shiftKey) {
    onRedo();
    return true;
  }
  return false;
}

export function useUndoRedoHotkeys(
  onUndo: () => void,
  onRedo: () => void,
  enabled: boolean,
): void {
  useEffect(() => {
    if (!enabled) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (handleUndoRedoHotkey(e, onUndo, onRedo)) e.preventDefault();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [enabled, onUndo, onRedo]);
}
