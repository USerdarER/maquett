import { useEffect } from "react";
import type { ActiveTool } from "../ui/toolMode";
import { isEditableTarget } from "./keybindings";

// Pure event handler — exported for testing without a DOM harness. Returns
// true if the event was consumed (caller should preventDefault). Future
// letter keys (B / E / R / F / T / A / L / S) extend the switch below once
// their underlying tools ship. P is reserved by usePreviewKeybindings.
export function handleToolHotkey(
  e: KeyboardEvent,
  onPickTool: (next: ActiveTool) => void,
): boolean {
  if (e.metaKey || e.ctrlKey || e.altKey) return false;
  if (isEditableTarget(e.target)) return false;
  switch (e.key.toLowerCase()) {
    case "v":
      onPickTool("select");
      return true;
    default:
      return false;
  }
}

export function useToolHotkeys(
  onPickTool: (next: ActiveTool) => void,
): void {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (handleToolHotkey(e, onPickTool)) e.preventDefault();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onPickTool]);
}
