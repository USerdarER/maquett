import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { handleKeybinding, isEditableTarget, useKeybindings } from "./keybindings";
import type { EditAction, EditMode, EditState } from "./useEditState";
import type { Dispatch } from "react";

// Vitest's `node` env doesn't define HTMLElement; shim it minimally so the
// `instanceof HTMLElement` guard inside `isEditableTarget` resolves. Same
// pattern as toolHotkeys.test.ts / undoRedoHotkeys.test.ts.
beforeAll(() => {
  if (typeof (globalThis as { HTMLElement?: unknown }).HTMLElement === "undefined") {
    class HTMLElementShim {
      tagName = "";
      isContentEditable = false;
    }
    (globalThis as { HTMLElement?: unknown }).HTMLElement = HTMLElementShim;
  }
});

// `vi.hoisted` is required because `vi.mock` is hoisted above any
// module-scope code; the factory cannot close over a non-hoisted variable.
const { effectCleanups } = vi.hoisted(() => ({
  effectCleanups: [] as Array<() => void>,
}));

// Replace `useEffect` with a synchronous runner so the hook body executes
// inline. The returned cleanup, if any, is queued for explicit teardown in
// `afterEach`. This lets us cover the hook's window-listener wiring without
// installing @testing-library/react.
vi.mock("react", async () => {
  const actual = await vi.importActual<typeof import("react")>("react");
  return {
    ...actual,
    useEffect: (fn: () => void | (() => void)): void => {
      const result = fn();
      if (typeof result === "function") effectCleanups.push(result);
    },
  };
});

// Minimal `window` shim so the hook's `addEventListener` / `removeEventListener`
// reach a test-controllable target. Only `keydown` is exercised.
class WindowShim {
  private listeners = new Map<string, Set<EventListener>>();
  addEventListener(type: string, fn: EventListener): void {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type)!.add(fn);
  }
  removeEventListener(type: string, fn: EventListener): void {
    this.listeners.get(type)?.delete(fn);
  }
  dispatchKeydown(event: Partial<KeyboardEvent>): void {
    const set = this.listeners.get("keydown");
    if (set) for (const fn of set) fn(event as KeyboardEvent);
  }
  listenerCount(type: string): number {
    return this.listeners.get(type)?.size ?? 0;
  }
  reset(): void {
    this.listeners.clear();
  }
}

const win = new WindowShim();
beforeAll(() => {
  (globalThis as { window?: unknown }).window = win;
});

beforeEach(() => {
  win.reset();
  effectCleanups.length = 0;
});

afterEach(() => {
  for (const c of effectCleanups) c();
  effectCleanups.length = 0;
});

const makeEvent = (
  overrides: Partial<KeyboardEvent> & { key: string },
): KeyboardEvent =>
  ({
    target: null,
    preventDefault: vi.fn(),
    ...overrides,
  }) as unknown as KeyboardEvent;

const makeEditableTarget = (tag: "INPUT" | "TEXTAREA"): EventTarget => {
  const Ctor = (globalThis as { HTMLElement: new () => unknown }).HTMLElement;
  const el = new Ctor() as { tagName: string; isContentEditable: boolean };
  el.tagName = tag;
  el.isContentEditable = false;
  return el as unknown as EventTarget;
};

const makeContentEditableTarget = (): EventTarget => {
  const Ctor = (globalThis as { HTMLElement: new () => unknown }).HTMLElement;
  const el = new Ctor() as { tagName: string; isContentEditable: boolean };
  el.tagName = "DIV";
  el.isContentEditable = true;
  return el as unknown as EventTarget;
};

function makeState(overrides: Partial<EditState> = {}): EditState {
  return {
    mode: "idle",
    selectedId: null,
    buildings: [],
    drawPoints: [],
    floorCount: 3,
    measurePoints: [],
    measureDistance: null,
    importedScene: null,
    isImporting: false,
    ...overrides,
  };
}

describe("isEditableTarget", () => {
  it("returns true for an <input> element", () => {
    expect(isEditableTarget(makeEditableTarget("INPUT"))).toBe(true);
  });

  it("returns true for a <textarea> element", () => {
    expect(isEditableTarget(makeEditableTarget("TEXTAREA"))).toBe(true);
  });

  it("returns true for any element with contentEditable=true", () => {
    expect(isEditableTarget(makeContentEditableTarget())).toBe(true);
  });

  it("returns false for a plain <div>", () => {
    const Ctor = (globalThis as { HTMLElement: new () => unknown }).HTMLElement;
    const el = new Ctor() as { tagName: string; isContentEditable: boolean };
    el.tagName = "DIV";
    el.isContentEditable = false;
    expect(isEditableTarget(el as unknown as EventTarget)).toBe(false);
  });

  it("returns false for null and non-HTMLElement targets", () => {
    expect(isEditableTarget(null)).toBe(false);
    expect(isEditableTarget({} as EventTarget)).toBe(false);
  });
});

describe("handleKeybinding — Esc precedence", () => {
  it("Esc with previewMode=true yields (no dispatch)", () => {
    const dispatch = vi.fn();
    handleKeybinding(makeEvent({ key: "Escape" }), "select", "b1", dispatch, true);
    expect(dispatch).not.toHaveBeenCalled();
  });

  it("Esc in draw mode → cancelDraw", () => {
    const dispatch = vi.fn();
    handleKeybinding(makeEvent({ key: "Escape" }), "draw", null, dispatch, false);
    expect(dispatch).toHaveBeenCalledWith({ type: "cancelDraw" });
    expect(dispatch).toHaveBeenCalledTimes(1);
  });

  it("Esc in measure mode → cancelMeasure", () => {
    const dispatch = vi.fn();
    handleKeybinding(makeEvent({ key: "Escape" }), "measure", null, dispatch, false);
    expect(dispatch).toHaveBeenCalledWith({ type: "cancelMeasure" });
  });

  it("Esc in select mode with a selection → deselect (first Esc)", () => {
    const dispatch = vi.fn();
    handleKeybinding(makeEvent({ key: "Escape" }), "select", "b1", dispatch, false);
    expect(dispatch).toHaveBeenCalledWith({ type: "deselect" });
    expect(dispatch).toHaveBeenCalledTimes(1);
  });

  it("Esc in select mode with no selection → cancelSelect (leaves select mode)", () => {
    const dispatch = vi.fn();
    handleKeybinding(makeEvent({ key: "Escape" }), "select", null, dispatch, false);
    expect(dispatch).toHaveBeenCalledWith({ type: "cancelSelect" });
  });

  it("Esc in idle mode with a selection → deselect (global)", () => {
    const dispatch = vi.fn();
    handleKeybinding(makeEvent({ key: "Escape" }), "idle", "b1", dispatch, false);
    expect(dispatch).toHaveBeenCalledWith({ type: "deselect" });
  });

  it("Esc in idle mode with no selection → no dispatch", () => {
    const dispatch = vi.fn();
    handleKeybinding(makeEvent({ key: "Escape" }), "idle", null, dispatch, false);
    expect(dispatch).not.toHaveBeenCalled();
  });
});

describe("handleKeybinding — Delete / Backspace", () => {
  it.each<{ key: string }>([{ key: "Delete" }, { key: "Backspace" }])(
    "$key with a selection on a non-editable target → deleteSelected + preventDefault",
    ({ key }) => {
      const dispatch = vi.fn();
      const preventDefault = vi.fn();
      const event = makeEvent({ key, preventDefault });
      handleKeybinding(event, "idle", "b1", dispatch, false);
      expect(dispatch).toHaveBeenCalledWith({ type: "deleteSelected" });
      expect(preventDefault).toHaveBeenCalledTimes(1);
    },
  );

  it("Delete with no selection → no dispatch and no preventDefault", () => {
    const dispatch = vi.fn();
    const preventDefault = vi.fn();
    const event = makeEvent({ key: "Delete", preventDefault });
    handleKeybinding(event, "idle", null, dispatch, false);
    expect(dispatch).not.toHaveBeenCalled();
    expect(preventDefault).not.toHaveBeenCalled();
  });

  it("Delete inside an <input> → no dispatch, no preventDefault (native delete passes through)", () => {
    const dispatch = vi.fn();
    const preventDefault = vi.fn();
    const event = makeEvent({
      key: "Delete",
      target: makeEditableTarget("INPUT"),
      preventDefault,
    });
    handleKeybinding(event, "idle", "b1", dispatch, false);
    expect(dispatch).not.toHaveBeenCalled();
    expect(preventDefault).not.toHaveBeenCalled();
  });

  it("Delete inside a <textarea> → no dispatch", () => {
    const dispatch = vi.fn();
    handleKeybinding(
      makeEvent({
        key: "Delete",
        target: makeEditableTarget("TEXTAREA"),
      }),
      "idle",
      "b1",
      dispatch,
      false,
    );
    expect(dispatch).not.toHaveBeenCalled();
  });

  it("Backspace on a contentEditable target → no dispatch", () => {
    const dispatch = vi.fn();
    handleKeybinding(
      makeEvent({
        key: "Backspace",
        target: makeContentEditableTarget(),
      }),
      "idle",
      "b1",
      dispatch,
      false,
    );
    expect(dispatch).not.toHaveBeenCalled();
  });
});

describe("handleKeybinding — unrelated keys", () => {
  it.each(["a", "Enter", "ArrowLeft", "Tab", " "])(
    "ignores '%s'",
    (key) => {
      const dispatch = vi.fn();
      handleKeybinding(makeEvent({ key }), "select", "b1", dispatch, false);
      expect(dispatch).not.toHaveBeenCalled();
    },
  );
});

describe("useKeybindings — hook wiring", () => {
  const noopDispatch: Dispatch<EditAction> = () => {};

  it("registers a window keydown listener when enabled=true", () => {
    useKeybindings(makeState({ mode: "select", selectedId: "b1" }), noopDispatch, true, false);
    expect(win.listenerCount("keydown")).toBe(1);
  });

  it("does not register a listener when enabled=false (early return)", () => {
    useKeybindings(makeState({ selectedId: "b1" }), noopDispatch, false, false);
    expect(win.listenerCount("keydown")).toBe(0);
  });

  it("the registered listener routes through handleKeybinding (Esc → deselect)", () => {
    const dispatch = vi.fn();
    useKeybindings(
      makeState({ mode: "select", selectedId: "b1" }),
      dispatch,
      true,
      false,
    );
    win.dispatchKeydown({ key: "Escape", target: null });
    expect(dispatch).toHaveBeenCalledWith({ type: "deselect" });
  });

  it("the registered listener honours previewMode (Esc yields)", () => {
    const dispatch = vi.fn();
    useKeybindings(
      makeState({ mode: "select", selectedId: "b1" }),
      dispatch,
      true,
      true,
    );
    win.dispatchKeydown({ key: "Escape", target: null });
    expect(dispatch).not.toHaveBeenCalled();
  });

  it("the effect's cleanup removes the listener (no leak on unmount)", () => {
    useKeybindings(makeState({ selectedId: "b1" }), noopDispatch, true, false);
    expect(win.listenerCount("keydown")).toBe(1);

    // Run cleanup as React would on unmount / dep change.
    for (const c of effectCleanups.splice(0)) c();
    expect(win.listenerCount("keydown")).toBe(0);
  });
});

// Exhaustive smoke that every EditMode flows through handleKeybinding without
// throwing — guards against accidentally adding a new mode and forgetting to
// surface it through the Esc priority ladder.
describe("handleKeybinding — every EditMode is handled on Esc", () => {
  const allModes: EditMode[] = ["idle", "select", "draw", "measure"];
  it.each(allModes)("does not throw for mode='%s'", (mode) => {
    expect(() =>
      handleKeybinding(makeEvent({ key: "Escape" }), mode, null, vi.fn(), false),
    ).not.toThrow();
  });
});
