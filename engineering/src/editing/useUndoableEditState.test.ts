import { describe, it, expect } from "vitest";
import {
  undoableReducer,
  initialUndoableState,
  MAX_HISTORY,
  type UndoableState,
  type Snapshot,
} from "./useUndoableEditState";
import type { EditState } from "./useEditState";
import type { Building } from "../scene/buildings";
import type { ImportedScene } from "../geo/types";

const aBuilding = (id: string, overrides?: Partial<Building>): Building => ({
  id,
  x: 0,
  z: 0,
  w: 5,
  d: 5,
  floors: 3,
  ...overrides,
});

const baseEdit = (overrides?: Partial<EditState>): EditState => ({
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
});

const baseUndoable = (overrides?: Partial<UndoableState>): UndoableState => ({
  ...initialUndoableState,
  ...overrides,
});

describe("undoableReducer — undoable edits push to past", () => {
  it("deleteSelected pushes the pre-action snapshot onto past and clears future", () => {
    const before = baseUndoable({
      present: baseEdit({
        selectedId: "b1",
        buildings: [aBuilding("b1"), aBuilding("b2")],
      }),
      future: [{ buildings: [aBuilding("stale")], selectedId: null }],
    });
    const next = undoableReducer(before, {
      kind: "edit",
      action: { type: "deleteSelected" },
      now: 1000,
    });
    expect(next.past).toHaveLength(1);
    expect(next.past[0].buildings.map((b) => b.id)).toEqual(["b1", "b2"]);
    expect(next.past[0].selectedId).toBe("b1");
    expect(next.future).toEqual([]);
    expect(next.present.buildings.map((b) => b.id)).toEqual(["b2"]);
    expect(next.present.selectedId).toBeNull();
  });
});

describe("undoableReducer — undo / redo", () => {
  it("undo pops the most recent snapshot into present, pushes prior present into future", () => {
    const beforeDelete: Snapshot = {
      buildings: [aBuilding("b1"), aBuilding("b2")],
      selectedId: "b1",
    };
    const afterDelete = baseUndoable({
      present: baseEdit({ buildings: [aBuilding("b2")], selectedId: null }),
      past: [beforeDelete],
    });
    const next = undoableReducer(afterDelete, { kind: "undo" });
    expect(next.present.buildings.map((b) => b.id)).toEqual(["b1", "b2"]);
    expect(next.present.selectedId).toBe("b1");
    expect(next.past).toEqual([]);
    expect(next.future).toHaveLength(1);
    expect(next.future[0].buildings.map((b) => b.id)).toEqual(["b2"]);
    expect(next.future[0].selectedId).toBeNull();
  });

  it("redo pops the most recent future snapshot into present, pushes prior present into past", () => {
    const restored: Snapshot = {
      buildings: [aBuilding("b1"), aBuilding("b2")],
      selectedId: "b1",
    };
    const afterUndo = baseUndoable({
      present: baseEdit({ buildings: [aBuilding("b2")], selectedId: null }),
      future: [restored],
    });
    const next = undoableReducer(afterUndo, { kind: "redo" });
    expect(next.present.buildings.map((b) => b.id)).toEqual(["b1", "b2"]);
    expect(next.present.selectedId).toBe("b1");
    expect(next.past).toHaveLength(1);
    expect(next.future).toEqual([]);
  });

  it("undo with empty past is a no-op (returns same reference)", () => {
    const state = baseUndoable({ present: baseEdit({ buildings: [aBuilding("b1")] }) });
    expect(undoableReducer(state, { kind: "undo" })).toBe(state);
  });

  it("redo with empty future is a no-op (returns same reference)", () => {
    const state = baseUndoable({ present: baseEdit({ buildings: [aBuilding("b1")] }) });
    expect(undoableReducer(state, { kind: "redo" })).toBe(state);
  });

  it("a fresh edit after undo clears the future stack", () => {
    const futureEntry: Snapshot = {
      buildings: [aBuilding("b2")],
      selectedId: null,
    };
    const state = baseUndoable({
      present: baseEdit({
        buildings: [aBuilding("b1"), aBuilding("b2")],
        selectedId: "b1",
      }),
      future: [futureEntry],
    });
    const next = undoableReducer(state, {
      kind: "edit",
      action: { type: "deleteSelected" },
      now: 1000,
    });
    expect(next.future).toEqual([]);
  });

  it("undo restores selectedId alongside buildings (so a just-undeleted building stays selected)", () => {
    const beforeDelete: Snapshot = {
      buildings: [aBuilding("b1")],
      selectedId: "b1",
    };
    const afterDelete = baseUndoable({
      present: baseEdit({ buildings: [], selectedId: null }),
      past: [beforeDelete],
    });
    const next = undoableReducer(afterDelete, { kind: "undo" });
    expect(next.present.selectedId).toBe("b1");
    expect(next.present.buildings.map((b) => b.id)).toEqual(["b1"]);
  });

  it("undo leaves transient fields (mode, floorCount) untouched", () => {
    const prior: Snapshot = {
      buildings: [aBuilding("b1")],
      selectedId: null,
    };
    const state = baseUndoable({
      present: baseEdit({
        mode: "measure",
        floorCount: 7,
        buildings: [],
      }),
      past: [prior],
    });
    const next = undoableReducer(state, { kind: "undo" });
    expect(next.present.mode).toBe("measure");
    expect(next.present.floorCount).toBe(7);
    expect(next.present.buildings.map((b) => b.id)).toEqual(["b1"]);
  });

  it("round-trips through undo then redo preserving the snapshot", () => {
    const original = baseUndoable({
      present: baseEdit({
        buildings: [aBuilding("b1"), aBuilding("b2")],
        selectedId: "b1",
      }),
    });
    const edited = undoableReducer(original, {
      kind: "edit",
      action: { type: "deleteSelected" },
      now: 1000,
    });
    const undone = undoableReducer(edited, { kind: "undo" });
    expect(undone.present.buildings.map((b) => b.id)).toEqual(["b1", "b2"]);
    expect(undone.present.selectedId).toBe("b1");
    const redone = undoableReducer(undone, { kind: "redo" });
    expect(redone.present.buildings.map((b) => b.id)).toEqual(["b2"]);
    expect(redone.present.selectedId).toBeNull();
  });
});

describe("undoableReducer — non-undoable actions leave history alone", () => {
  const base = baseUndoable({
    present: baseEdit({
      buildings: [aBuilding("b1")],
      selectedId: "b1",
      mode: "select",
    }),
    past: [],
    future: [],
  });

  const expectNoHistoryChange = (next: UndoableState) => {
    expect(next.past).toEqual([]);
    expect(next.future).toEqual([]);
  };

  it("select", () => {
    expectNoHistoryChange(
      undoableReducer(base, {
        kind: "edit",
        action: { type: "select", id: "b1" },
        now: 1000,
      }),
    );
  });

  it("deselect", () => {
    expectNoHistoryChange(
      undoableReducer(base, {
        kind: "edit",
        action: { type: "deselect" },
        now: 1000,
      }),
    );
  });

  it("enterDrawMode", () => {
    expectNoHistoryChange(
      undoableReducer(base, {
        kind: "edit",
        action: { type: "enterDrawMode" },
        now: 1000,
      }),
    );
  });

  it("cancelDraw", () => {
    const fromDraw = baseUndoable({
      present: baseEdit({ mode: "draw", drawPoints: [[1, 2]] }),
    });
    expectNoHistoryChange(
      undoableReducer(fromDraw, {
        kind: "edit",
        action: { type: "cancelDraw" },
        now: 1000,
      }),
    );
  });

  it("enterMeasureMode", () => {
    expectNoHistoryChange(
      undoableReducer(base, {
        kind: "edit",
        action: { type: "enterMeasureMode" },
        now: 1000,
      }),
    );
  });

  it("setFloorCount (tool default, not per-building)", () => {
    expectNoHistoryChange(
      undoableReducer(base, {
        kind: "edit",
        action: { type: "setFloorCount", n: 5 },
        now: 1000,
      }),
    );
  });

  it("addMeasurePoint", () => {
    const measuring = baseUndoable({
      present: baseEdit({ mode: "measure" }),
    });
    expectNoHistoryChange(
      undoableReducer(measuring, {
        kind: "edit",
        action: { type: "addMeasurePoint", point: [1, 2, 3] },
        now: 1000,
      }),
    );
  });

  it("startImport / cancelImport (loading-banner toggles only)", () => {
    expectNoHistoryChange(
      undoableReducer(base, {
        kind: "edit",
        action: { type: "startImport" },
        now: 1000,
      }),
    );
    const importing = baseUndoable({ present: baseEdit({ isImporting: true }) });
    expectNoHistoryChange(
      undoableReducer(importing, {
        kind: "edit",
        action: { type: "cancelImport" },
        now: 1000,
      }),
    );
  });
});

describe("undoableReducer — addDrawPoint commit-vs-transient", () => {
  it("first click (no commit) does NOT push history", () => {
    const drawing = baseUndoable({ present: baseEdit({ mode: "draw" }) });
    const next = undoableReducer(drawing, {
      kind: "edit",
      action: { type: "addDrawPoint", point: [1, 2] },
      now: 1000,
    });
    expect(next.past).toEqual([]);
    expect(next.present.drawPoints).toEqual([[1, 2]]);
    expect(next.present.buildings).toHaveLength(0);
  });

  it("second click (commits a building) DOES push history", () => {
    const drawingMidGesture = baseUndoable({
      present: baseEdit({ mode: "draw", drawPoints: [[0, 0]] }),
    });
    const next = undoableReducer(drawingMidGesture, {
      kind: "edit",
      action: { type: "addDrawPoint", point: [10, 6] },
      now: 1000,
    });
    expect(next.past).toHaveLength(1);
    expect(next.past[0].buildings).toEqual([]);
    expect(next.present.buildings).toHaveLength(1);
  });
});

describe("undoableReducer — coalescing", () => {
  const stateWith = (b: Building): UndoableState =>
    baseUndoable({ present: baseEdit({ buildings: [b] }) });

  it("two renames to the same building within 500 ms produce ONE history entry", () => {
    const s0 = stateWith(aBuilding("b1", { name: "" }));
    const s1 = undoableReducer(s0, {
      kind: "edit",
      action: { type: "renameBuilding", id: "b1", name: "O" },
      now: 1000,
    });
    const s2 = undoableReducer(s1, {
      kind: "edit",
      action: { type: "renameBuilding", id: "b1", name: "Of" },
      now: 1100,
    });
    expect(s2.past).toHaveLength(1);
    // The snapshot is the pre-burst state (name === "").
    expect(s2.past[0].buildings[0].name).toBe("");
    expect(s2.present.buildings[0].name).toBe("Of");
  });

  it("renames more than 500 ms apart produce TWO history entries", () => {
    const s0 = stateWith(aBuilding("b1", { name: "" }));
    const s1 = undoableReducer(s0, {
      kind: "edit",
      action: { type: "renameBuilding", id: "b1", name: "O" },
      now: 1000,
    });
    const s2 = undoableReducer(s1, {
      kind: "edit",
      action: { type: "renameBuilding", id: "b1", name: "Of" },
      now: 1600,
    });
    expect(s2.past).toHaveLength(2);
  });

  it("renames to DIFFERENT buildings within 500 ms produce TWO history entries (different coalesce key)", () => {
    const s0 = baseUndoable({
      present: baseEdit({
        buildings: [aBuilding("b1", { name: "" }), aBuilding("b2", { name: "" })],
      }),
    });
    const s1 = undoableReducer(s0, {
      kind: "edit",
      action: { type: "renameBuilding", id: "b1", name: "A" },
      now: 1000,
    });
    const s2 = undoableReducer(s1, {
      kind: "edit",
      action: { type: "renameBuilding", id: "b2", name: "B" },
      now: 1100,
    });
    expect(s2.past).toHaveLength(2);
  });

  it("setBuildingFloors bursts on the same building within 500 ms coalesce", () => {
    const s0 = stateWith(aBuilding("b1", { floors: 3 }));
    const s1 = undoableReducer(s0, {
      kind: "edit",
      action: { type: "setBuildingFloors", id: "b1", n: 4 },
      now: 1000,
    });
    const s2 = undoableReducer(s1, {
      kind: "edit",
      action: { type: "setBuildingFloors", id: "b1", n: 5 },
      now: 1100,
    });
    const s3 = undoableReducer(s2, {
      kind: "edit",
      action: { type: "setBuildingFloors", id: "b1", n: 6 },
      now: 1300,
    });
    expect(s3.past).toHaveLength(1);
    expect(s3.past[0].buildings[0].floors).toBe(3);
    expect(s3.present.buildings[0].floors).toBe(6);
  });

  it("rename followed by setBuildingFloors on the same building does NOT coalesce", () => {
    const s0 = stateWith(aBuilding("b1", { name: "", floors: 3 }));
    const s1 = undoableReducer(s0, {
      kind: "edit",
      action: { type: "renameBuilding", id: "b1", name: "A" },
      now: 1000,
    });
    const s2 = undoableReducer(s1, {
      kind: "edit",
      action: { type: "setBuildingFloors", id: "b1", n: 5 },
      now: 1100,
    });
    expect(s2.past).toHaveLength(2);
  });

  it("non-coalescing actions (delete, draw) always push a new entry", () => {
    const s0 = baseUndoable({
      present: baseEdit({
        buildings: [aBuilding("b1"), aBuilding("b2")],
        selectedId: "b1",
      }),
    });
    const s1 = undoableReducer(s0, {
      kind: "edit",
      action: { type: "deleteSelected" },
      now: 1000,
    });
    const s2 = undoableReducer(s1, {
      kind: "edit",
      action: { type: "renameBuilding", id: "b2", name: "X" },
      now: 1010,
    });
    expect(s2.past).toHaveLength(2);
  });
});

describe("undoableReducer — importScene clears history", () => {
  const anImportedScene = (buildings: Building[]): ImportedScene => ({
    buildings,
    roadPaths: [],
    elevationGrid: {
      width: 1,
      height: 1,
      data: new Float32Array([0]),
      bbox: { north: 0, south: 0, east: 0, west: 0 },
    },
    worldWidth: 100,
    worldHeight: 100,
    bbox: { north: 0, south: 0, east: 0, west: 0 },
    mode: "3d",
  });

  it("importScene wipes both past and future", () => {
    const state = baseUndoable({
      present: baseEdit({
        buildings: [aBuilding("old1"), aBuilding("old2")],
        selectedId: "old1",
      }),
      past: [
        { buildings: [aBuilding("older")], selectedId: null },
        { buildings: [aBuilding("oldest")], selectedId: null },
      ],
      future: [{ buildings: [], selectedId: null }],
      lastCoalesceKey: "rename:old1",
      lastCoalesceAt: 999,
    });
    const scene = anImportedScene([aBuilding("new1")]);
    const next = undoableReducer(state, {
      kind: "edit",
      action: { type: "importScene", scene },
      now: 2000,
    });
    expect(next.past).toEqual([]);
    expect(next.future).toEqual([]);
    expect(next.lastCoalesceKey).toBeNull();
    expect(next.present.buildings.map((b) => b.id)).toEqual(["new1"]);
    expect(next.present.importedScene).toBe(scene);
  });
});

describe("undoableReducer — mid-draw undo cancels the gesture", () => {
  it("mid-draw undo cancels the in-progress draw without touching past", () => {
    const priorSnap: Snapshot = {
      buildings: [aBuilding("b1")],
      selectedId: null,
    };
    const state = baseUndoable({
      present: baseEdit({
        mode: "draw",
        drawPoints: [[1, 2]],
        buildings: [aBuilding("b1")],
      }),
      past: [priorSnap],
    });
    const next = undoableReducer(state, { kind: "undo" });
    expect(next.present.mode).toBe("idle");
    expect(next.present.drawPoints).toEqual([]);
    expect(next.present.buildings.map((b) => b.id)).toEqual(["b1"]);
    // Critically, the prior snapshot is NOT popped — mid-draw cancel is
    // a separate gesture from undo'ing a committed edit.
    expect(next.past).toEqual([priorSnap]);
    expect(next.future).toEqual([]);
  });

  it("undo with drawPoints empty (mode=draw but no point placed) pops history normally", () => {
    const priorSnap: Snapshot = {
      buildings: [aBuilding("b1")],
      selectedId: "b1",
    };
    const state = baseUndoable({
      present: baseEdit({
        mode: "draw",
        drawPoints: [],
        buildings: [],
      }),
      past: [priorSnap],
    });
    const next = undoableReducer(state, { kind: "undo" });
    expect(next.present.buildings.map((b) => b.id)).toEqual(["b1"]);
    expect(next.past).toEqual([]);
  });
});

describe("undoableReducer — MAX_HISTORY eviction", () => {
  it("pushing more than MAX_HISTORY entries drops the oldest (FIFO)", () => {
    let state = baseUndoable({
      present: baseEdit({
        buildings: [aBuilding("b1"), aBuilding("b2")],
        selectedId: "b1",
      }),
    });
    // Tag each edit's pre-state by mutating selectedId via a delete + recreate
    // pattern is overkill; just push MAX_HISTORY + 1 deletes/renames and
    // confirm the cap.
    for (let i = 0; i < MAX_HISTORY + 1; i++) {
      state = undoableReducer(state, {
        kind: "edit",
        action: { type: "renameBuilding", id: "b1", name: `n${i}` },
        // Use a `now` value that grows past COALESCE_MS so each edit pushes
        // a new entry rather than coalescing into one.
        now: 1000 + i * 1000,
      });
    }
    expect(state.past).toHaveLength(MAX_HISTORY);
  });
});
