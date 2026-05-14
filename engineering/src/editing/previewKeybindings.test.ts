import { beforeAll, describe, expect, it, vi } from "vitest";
import { handlePreviewHotkey } from "./previewKeybindings";

// vitest runs in `node` per vite.config.ts. `isEditableTarget` uses
// `instanceof HTMLElement`, which would throw without the global. Mirrors
// the shim used by toolHotkeys.test.ts.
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

describe("handlePreviewHotkey — P toggles", () => {
  it("turns preview on when P pressed and preview was off", () => {
    const setPreviewMode = vi.fn();
    const consumed = handlePreviewHotkey(makeEvent({ key: "p" }), false, setPreviewMode);
    expect(setPreviewMode).toHaveBeenCalledWith(true);
    expect(consumed).toBe(true);
  });

  it("turns preview off when P pressed and preview was on", () => {
    const setPreviewMode = vi.fn();
    const consumed = handlePreviewHotkey(makeEvent({ key: "p" }), true, setPreviewMode);
    expect(setPreviewMode).toHaveBeenCalledWith(false);
    expect(consumed).toBe(true);
  });

  it("fires for Shift+P (case-insensitive)", () => {
    const setPreviewMode = vi.fn();
    const consumed = handlePreviewHotkey(
      makeEvent({ key: "P", shiftKey: true }),
      false,
      setPreviewMode,
    );
    expect(setPreviewMode).toHaveBeenCalledWith(true);
    expect(consumed).toBe(true);
  });

  it("ignores Cmd+P (browser print stays available)", () => {
    const setPreviewMode = vi.fn();
    const consumed = handlePreviewHotkey(
      makeEvent({ key: "p", metaKey: true }),
      false,
      setPreviewMode,
    );
    expect(setPreviewMode).not.toHaveBeenCalled();
    expect(consumed).toBe(false);
  });

  it("ignores Ctrl+P", () => {
    const setPreviewMode = vi.fn();
    const consumed = handlePreviewHotkey(
      makeEvent({ key: "p", ctrlKey: true }),
      false,
      setPreviewMode,
    );
    expect(setPreviewMode).not.toHaveBeenCalled();
    expect(consumed).toBe(false);
  });

  it("ignores Alt+P", () => {
    const setPreviewMode = vi.fn();
    const consumed = handlePreviewHotkey(
      makeEvent({ key: "p", altKey: true }),
      false,
      setPreviewMode,
    );
    expect(setPreviewMode).not.toHaveBeenCalled();
    expect(consumed).toBe(false);
  });

  it("ignores P when focus is in an <input>", () => {
    const setPreviewMode = vi.fn();
    const consumed = handlePreviewHotkey(
      makeEvent({ key: "p", target: makeEditableTarget("INPUT") }),
      false,
      setPreviewMode,
    );
    expect(setPreviewMode).not.toHaveBeenCalled();
    expect(consumed).toBe(false);
  });

  it("ignores P when focus is in a <textarea>", () => {
    const setPreviewMode = vi.fn();
    const consumed = handlePreviewHotkey(
      makeEvent({ key: "p", target: makeEditableTarget("TEXTAREA") }),
      false,
      setPreviewMode,
    );
    expect(setPreviewMode).not.toHaveBeenCalled();
    expect(consumed).toBe(false);
  });
});

describe("handlePreviewHotkey — Esc precedence", () => {
  it("exits preview when Esc pressed and preview is on", () => {
    const setPreviewMode = vi.fn();
    const consumed = handlePreviewHotkey(
      makeEvent({ key: "Escape" }),
      true,
      setPreviewMode,
    );
    expect(setPreviewMode).toHaveBeenCalledWith(false);
    expect(consumed).toBe(true);
  });

  it("passes Esc through when preview is off (lets useKeybindings handle it)", () => {
    const setPreviewMode = vi.fn();
    const consumed = handlePreviewHotkey(
      makeEvent({ key: "Escape" }),
      false,
      setPreviewMode,
    );
    expect(setPreviewMode).not.toHaveBeenCalled();
    expect(consumed).toBe(false);
  });
});

describe("handlePreviewHotkey — unrelated keys", () => {
  it("ignores keys other than P and Esc", () => {
    const setPreviewMode = vi.fn();
    const consumed = handlePreviewHotkey(
      makeEvent({ key: "x" }),
      false,
      setPreviewMode,
    );
    expect(setPreviewMode).not.toHaveBeenCalled();
    expect(consumed).toBe(false);
  });
});
