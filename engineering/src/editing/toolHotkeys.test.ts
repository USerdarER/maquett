import { beforeAll, describe, expect, it, vi } from "vitest";
import { handleToolHotkey } from "./toolHotkeys";

// vitest runs in `node` per vite.config.ts. `isEditableTarget` uses
// `instanceof HTMLElement`, which would throw without the global. Shim a
// minimal class so the focus-guard branch is testable without jsdom.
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

describe("handleToolHotkey — V key (Select tool toggle)", () => {
  it("fires onPickTool('select') for lowercase v", () => {
    const onPickTool = vi.fn();
    const consumed = handleToolHotkey(makeEvent({ key: "v" }), onPickTool);
    expect(onPickTool).toHaveBeenCalledTimes(1);
    expect(onPickTool).toHaveBeenCalledWith("select");
    expect(consumed).toBe(true);
  });

  it("fires for Shift+V (case-insensitive)", () => {
    const onPickTool = vi.fn();
    const consumed = handleToolHotkey(
      makeEvent({ key: "V", shiftKey: true }),
      onPickTool,
    );
    expect(onPickTool).toHaveBeenCalledWith("select");
    expect(consumed).toBe(true);
  });

  it("ignores Cmd+V (so browser paste is unaffected)", () => {
    const onPickTool = vi.fn();
    const consumed = handleToolHotkey(
      makeEvent({ key: "v", metaKey: true }),
      onPickTool,
    );
    expect(onPickTool).not.toHaveBeenCalled();
    expect(consumed).toBe(false);
  });

  it("ignores Ctrl+V", () => {
    const onPickTool = vi.fn();
    const consumed = handleToolHotkey(
      makeEvent({ key: "v", ctrlKey: true }),
      onPickTool,
    );
    expect(onPickTool).not.toHaveBeenCalled();
    expect(consumed).toBe(false);
  });

  it("ignores Alt+V", () => {
    const onPickTool = vi.fn();
    const consumed = handleToolHotkey(
      makeEvent({ key: "v", altKey: true }),
      onPickTool,
    );
    expect(onPickTool).not.toHaveBeenCalled();
    expect(consumed).toBe(false);
  });

  it("ignores V when focus is in an <input> (rename, NumberField, Slider)", () => {
    const onPickTool = vi.fn();
    const consumed = handleToolHotkey(
      makeEvent({ key: "v", target: makeEditableTarget("INPUT") }),
      onPickTool,
    );
    expect(onPickTool).not.toHaveBeenCalled();
    expect(consumed).toBe(false);
  });

  it("ignores V when focus is in a <textarea>", () => {
    const onPickTool = vi.fn();
    const consumed = handleToolHotkey(
      makeEvent({ key: "v", target: makeEditableTarget("TEXTAREA") }),
      onPickTool,
    );
    expect(onPickTool).not.toHaveBeenCalled();
    expect(consumed).toBe(false);
  });

  it("ignores keys other than v", () => {
    const onPickTool = vi.fn();
    const consumed = handleToolHotkey(makeEvent({ key: "x" }), onPickTool);
    expect(onPickTool).not.toHaveBeenCalled();
    expect(consumed).toBe(false);
  });
});
