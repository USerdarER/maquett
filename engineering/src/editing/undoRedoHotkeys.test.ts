import { beforeAll, describe, expect, it, vi } from "vitest";
import { handleUndoRedoHotkey } from "./undoRedoHotkeys";

// vitest runs in `node` per vite.config.ts. `isEditableTarget` uses
// `instanceof HTMLElement`, which would throw without the global. Shim a
// minimal class so the focus-guard branch is testable without jsdom. Same
// pattern as toolHotkeys.test.ts.
beforeAll(() => {
  if (typeof (globalThis as { HTMLElement?: unknown }).HTMLElement === "undefined") {
    class HTMLElementShim {
      tagName = "";
      isContentEditable = false;
    }
    (globalThis as { HTMLElement?: unknown }).HTMLElement = HTMLElementShim;
  }
});

const makeEvent = (
  overrides: Partial<KeyboardEvent> & { key: string },
): KeyboardEvent =>
  ({
    metaKey: false,
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    target: null,
    ...overrides,
  }) as KeyboardEvent;

const makeEditableTarget = (tag: "INPUT" | "TEXTAREA"): EventTarget => {
  const Ctor = (globalThis as { HTMLElement: new () => unknown }).HTMLElement;
  const el = new Ctor() as { tagName: string; isContentEditable: boolean };
  el.tagName = tag;
  el.isContentEditable = false;
  return el as unknown as EventTarget;
};

describe("handleUndoRedoHotkey — Cmd+Z / Cmd+Shift+Z / Ctrl variants", () => {
  it("Cmd+Z fires onUndo", () => {
    const onUndo = vi.fn();
    const onRedo = vi.fn();
    const consumed = handleUndoRedoHotkey(
      makeEvent({ key: "z", metaKey: true }),
      onUndo,
      onRedo,
    );
    expect(onUndo).toHaveBeenCalledTimes(1);
    expect(onRedo).not.toHaveBeenCalled();
    expect(consumed).toBe(true);
  });

  it("Cmd+Shift+Z fires onRedo", () => {
    const onUndo = vi.fn();
    const onRedo = vi.fn();
    const consumed = handleUndoRedoHotkey(
      makeEvent({ key: "z", metaKey: true, shiftKey: true }),
      onUndo,
      onRedo,
    );
    expect(onRedo).toHaveBeenCalledTimes(1);
    expect(onUndo).not.toHaveBeenCalled();
    expect(consumed).toBe(true);
  });

  it("Ctrl+Z (Windows/Linux) fires onUndo", () => {
    const onUndo = vi.fn();
    const onRedo = vi.fn();
    const consumed = handleUndoRedoHotkey(
      makeEvent({ key: "z", ctrlKey: true }),
      onUndo,
      onRedo,
    );
    expect(onUndo).toHaveBeenCalledTimes(1);
    expect(consumed).toBe(true);
  });

  it("Ctrl+Shift+Z fires onRedo", () => {
    const onUndo = vi.fn();
    const onRedo = vi.fn();
    const consumed = handleUndoRedoHotkey(
      makeEvent({ key: "z", ctrlKey: true, shiftKey: true }),
      onUndo,
      onRedo,
    );
    expect(onRedo).toHaveBeenCalledTimes(1);
    expect(consumed).toBe(true);
  });

  it("Ctrl+Y (Windows alternate redo) fires onRedo", () => {
    const onUndo = vi.fn();
    const onRedo = vi.fn();
    const consumed = handleUndoRedoHotkey(
      makeEvent({ key: "y", ctrlKey: true }),
      onUndo,
      onRedo,
    );
    expect(onRedo).toHaveBeenCalledTimes(1);
    expect(onUndo).not.toHaveBeenCalled();
    expect(consumed).toBe(true);
  });

  it("Cmd+Y is NOT redo (only Ctrl+Y is the Windows convention)", () => {
    const onUndo = vi.fn();
    const onRedo = vi.fn();
    const consumed = handleUndoRedoHotkey(
      makeEvent({ key: "y", metaKey: true }),
      onUndo,
      onRedo,
    );
    expect(onUndo).not.toHaveBeenCalled();
    expect(onRedo).not.toHaveBeenCalled();
    expect(consumed).toBe(false);
  });

  it("Z alone (no modifier) is not consumed", () => {
    const onUndo = vi.fn();
    const onRedo = vi.fn();
    const consumed = handleUndoRedoHotkey(
      makeEvent({ key: "z" }),
      onUndo,
      onRedo,
    );
    expect(onUndo).not.toHaveBeenCalled();
    expect(onRedo).not.toHaveBeenCalled();
    expect(consumed).toBe(false);
  });

  it("Alt+Cmd+Z is not consumed (avoid dead-key collision)", () => {
    const onUndo = vi.fn();
    const onRedo = vi.fn();
    const consumed = handleUndoRedoHotkey(
      makeEvent({ key: "z", metaKey: true, altKey: true }),
      onUndo,
      onRedo,
    );
    expect(onUndo).not.toHaveBeenCalled();
    expect(consumed).toBe(false);
  });

  it("Cmd+Z with focus in <input> is not consumed (browser native undo)", () => {
    const onUndo = vi.fn();
    const onRedo = vi.fn();
    const consumed = handleUndoRedoHotkey(
      makeEvent({
        key: "z",
        metaKey: true,
        target: makeEditableTarget("INPUT"),
      }),
      onUndo,
      onRedo,
    );
    expect(onUndo).not.toHaveBeenCalled();
    expect(consumed).toBe(false);
  });

  it("Cmd+Shift+Z with focus in <textarea> is not consumed", () => {
    const onUndo = vi.fn();
    const onRedo = vi.fn();
    const consumed = handleUndoRedoHotkey(
      makeEvent({
        key: "z",
        metaKey: true,
        shiftKey: true,
        target: makeEditableTarget("TEXTAREA"),
      }),
      onUndo,
      onRedo,
    );
    expect(onRedo).not.toHaveBeenCalled();
    expect(consumed).toBe(false);
  });

  it("uppercase Z (Shift held by user) still matches case-insensitively", () => {
    const onUndo = vi.fn();
    const onRedo = vi.fn();
    const consumed = handleUndoRedoHotkey(
      makeEvent({ key: "Z", metaKey: true, shiftKey: true }),
      onUndo,
      onRedo,
    );
    expect(onRedo).toHaveBeenCalledTimes(1);
    expect(consumed).toBe(true);
  });

  it("Cmd+A is not consumed", () => {
    const onUndo = vi.fn();
    const onRedo = vi.fn();
    const consumed = handleUndoRedoHotkey(
      makeEvent({ key: "a", metaKey: true }),
      onUndo,
      onRedo,
    );
    expect(onUndo).not.toHaveBeenCalled();
    expect(consumed).toBe(false);
  });
});
