import { describe, it, expect } from "vitest";
import { reducer, type EditState, type Vec2, type Vec3 } from "./useEditState";
import type { Building } from "../scene/buildings";
import type { ImportedScene } from "../geo/types";

// ---------------------------------------------------------------------------
// Test factories
// ---------------------------------------------------------------------------

const aBuilding = (id: string, overrides?: Partial<Building>): Building => ({
  id,
  x: 0,
  z: 0,
  w: 5,
  d: 5,
  floors: 3,
  ...overrides,
});

const baseState = (overrides?: Partial<EditState>): EditState => ({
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

// Minimal ImportedScene for the `importScene` action.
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

// ---------------------------------------------------------------------------
// select / deselect / deleteSelected
// ---------------------------------------------------------------------------

describe("select", () => {
  it("sets selectedId in select mode", () => {
    const next = reducer(baseState({ mode: "select" }), { type: "select", id: "b1" });
    expect(next.selectedId).toBe("b1");
  });

  it("is a no-op when mode is idle (selection requires explicit Select mode)", () => {
    const state = baseState({ mode: "idle" });
    const next = reducer(state, { type: "select", id: "b1" });
    expect(next).toBe(state);
  });

  it("is a no-op when mode is draw", () => {
    const state = baseState({ mode: "draw" });
    const next = reducer(state, { type: "select", id: "b1" });
    expect(next).toBe(state);
  });
});

describe("deselect", () => {
  it("clears selectedId", () => {
    const next = reducer(baseState({ selectedId: "b1" }), { type: "deselect" });
    expect(next.selectedId).toBeNull();
  });

  it("is a no-op when selectedId is already null (returns same reference)", () => {
    const state = baseState({ selectedId: null });
    expect(reducer(state, { type: "deselect" })).toBe(state);
  });
});

describe("deleteSelected", () => {
  it("removes the matching building and clears selection", () => {
    const state = baseState({
      selectedId: "b2",
      buildings: [aBuilding("b1"), aBuilding("b2"), aBuilding("b3")],
    });
    const next = reducer(state, { type: "deleteSelected" });
    expect(next.buildings.map((b) => b.id)).toEqual(["b1", "b3"]);
    expect(next.selectedId).toBeNull();
  });

  it("is a no-op when nothing is selected", () => {
    const state = baseState({ buildings: [aBuilding("b1")] });
    expect(reducer(state, { type: "deleteSelected" })).toBe(state);
  });
});

// ---------------------------------------------------------------------------
// Select mode (explicit selection — user must click the rail Select icon)
// ---------------------------------------------------------------------------

describe("enterSelectMode", () => {
  it("enters select mode and clears draw / measure state but preserves selectedId", () => {
    const state = baseState({
      selectedId: "b1",
      drawPoints: [[1, 2]],
      measurePoints: [[1, 2, 3]],
      measureDistance: 5,
    });
    const next = reducer(state, { type: "enterSelectMode" });
    expect(next.mode).toBe("select");
    expect(next.selectedId).toBe("b1");
    expect(next.drawPoints).toEqual([]);
    expect(next.measurePoints).toEqual([]);
    expect(next.measureDistance).toBeNull();
  });

  it("is a no-op when already in select mode (returns same reference)", () => {
    const state = baseState({ mode: "select" });
    expect(reducer(state, { type: "enterSelectMode" })).toBe(state);
  });
});

describe("cancelSelect", () => {
  it("returns to idle and clears selectedId", () => {
    const state = baseState({ mode: "select", selectedId: "b1" });
    const next = reducer(state, { type: "cancelSelect" });
    expect(next.mode).toBe("idle");
    expect(next.selectedId).toBeNull();
  });

  it("is a no-op outside select mode", () => {
    const state = baseState({ mode: "idle" });
    expect(reducer(state, { type: "cancelSelect" })).toBe(state);
  });
});

// ---------------------------------------------------------------------------
// Draw flow
// ---------------------------------------------------------------------------

describe("enterDrawMode", () => {
  it("enters draw mode and clears selection / measure state", () => {
    const state = baseState({
      selectedId: "b1",
      measurePoints: [[1, 2, 3]],
      measureDistance: 5,
    });
    const next = reducer(state, { type: "enterDrawMode" });
    expect(next.mode).toBe("draw");
    expect(next.selectedId).toBeNull();
    expect(next.drawPoints).toEqual([]);
    expect(next.measurePoints).toEqual([]);
    expect(next.measureDistance).toBeNull();
  });
});

describe("cancelDraw", () => {
  it("returns to idle and clears drawPoints", () => {
    const state = baseState({ mode: "draw", drawPoints: [[1, 2]] });
    const next = reducer(state, { type: "cancelDraw" });
    expect(next.mode).toBe("idle");
    expect(next.drawPoints).toEqual([]);
  });

  it("is a no-op outside draw mode", () => {
    const state = baseState({ mode: "idle" });
    expect(reducer(state, { type: "cancelDraw" })).toBe(state);
  });
});

describe("addDrawPoint", () => {
  it("is ignored outside draw mode", () => {
    const state = baseState({ mode: "idle" });
    expect(reducer(state, { type: "addDrawPoint", point: [1, 2] })).toBe(state);
  });

  it("appends the first point without emitting a building", () => {
    const state = baseState({ mode: "draw" });
    const next = reducer(state, { type: "addDrawPoint", point: [3, 4] });
    expect(next.mode).toBe("draw");
    expect(next.drawPoints).toEqual([[3, 4]]);
    expect(next.buildings).toHaveLength(0);
  });

  it("emits a Building on the second point and returns to idle", () => {
    const state = baseState({
      mode: "draw",
      drawPoints: [[0, 0]],
      floorCount: 5,
    });
    const next = reducer(state, { type: "addDrawPoint", point: [10, 6] });
    expect(next.mode).toBe("idle");
    expect(next.drawPoints).toEqual([]);
    expect(next.buildings).toHaveLength(1);
    const b = next.buildings[0];
    // Centroid is the midpoint of the two diagonal corners.
    expect(b.x).toBe(5);
    expect(b.z).toBe(3);
    // Width/depth come from |Δx| and |Δz| of the two corners.
    expect(b.w).toBe(10);
    expect(b.d).toBe(6);
    expect(b.floors).toBe(5);
    expect(typeof b.id).toBe("string");
  });

  it("clamps degenerate widths to a 0.5 m floor", () => {
    // Two clicks at the same point would otherwise yield w=d=0; the reducer
    // floors both to 0.5 so the rendered building isn't infinitesimal.
    const point: Vec2 = [4, 4];
    const state = baseState({ mode: "draw", drawPoints: [point] });
    const next = reducer(state, { type: "addDrawPoint", point });
    expect(next.buildings[0].w).toBe(0.5);
    expect(next.buildings[0].d).toBe(0.5);
  });
});

// ---------------------------------------------------------------------------
// Floor count + per-building edits
// ---------------------------------------------------------------------------

describe("setFloorCount", () => {
  it("clamps NaN to 1", () => {
    expect(reducer(baseState(), { type: "setFloorCount", n: NaN }).floorCount).toBe(1);
  });

  it("clamps above-range to 20", () => {
    expect(reducer(baseState(), { type: "setFloorCount", n: 50 }).floorCount).toBe(20);
  });

  it("rounds fractional values then clamps to ≥1", () => {
    expect(reducer(baseState(), { type: "setFloorCount", n: 0.6 }).floorCount).toBe(1);
  });
});

describe("renameBuilding", () => {
  it("updates `name` on the matching building only", () => {
    const state = baseState({
      buildings: [aBuilding("b1", { name: "Old" }), aBuilding("b2")],
    });
    const next = reducer(state, { type: "renameBuilding", id: "b1", name: "New" });
    expect(next.buildings[0].name).toBe("New");
    expect(next.buildings[1].name).toBeUndefined();
  });
});

describe("setBuildingFloors", () => {
  it("clamps the new floor count and updates only the matching building", () => {
    const state = baseState({
      buildings: [aBuilding("b1", { floors: 3 }), aBuilding("b2", { floors: 7 })],
    });
    const next = reducer(state, { type: "setBuildingFloors", id: "b2", n: 99 });
    expect(next.buildings[0].floors).toBe(3);
    expect(next.buildings[1].floors).toBe(20);
  });
});

// ---------------------------------------------------------------------------
// Measure flow
// ---------------------------------------------------------------------------

describe("enterMeasureMode", () => {
  it("enters measure mode and clears selection / draw / measure state", () => {
    const state = baseState({
      selectedId: "b1",
      drawPoints: [[1, 2]],
      measurePoints: [[1, 2, 3]],
      measureDistance: 5,
    });
    const next = reducer(state, { type: "enterMeasureMode" });
    expect(next.mode).toBe("measure");
    expect(next.selectedId).toBeNull();
    expect(next.drawPoints).toEqual([]);
    expect(next.measurePoints).toEqual([]);
    expect(next.measureDistance).toBeNull();
  });

  it("is a no-op when already in measure mode (returns same reference)", () => {
    const state = baseState({ mode: "measure" });
    expect(reducer(state, { type: "enterMeasureMode" })).toBe(state);
  });
});

describe("cancelMeasure", () => {
  it("returns to idle and clears measure state", () => {
    const state = baseState({
      mode: "measure",
      measurePoints: [[1, 2, 3], [4, 5, 6]],
      measureDistance: 7,
    });
    const next = reducer(state, { type: "cancelMeasure" });
    expect(next.mode).toBe("idle");
    expect(next.measurePoints).toEqual([]);
    expect(next.measureDistance).toBeNull();
  });

  it("is a no-op outside measure mode", () => {
    const state = baseState({ mode: "idle" });
    expect(reducer(state, { type: "cancelMeasure" })).toBe(state);
  });
});

describe("addMeasurePoint", () => {
  it("is ignored outside measure mode", () => {
    const state = baseState({ mode: "idle" });
    expect(reducer(state, { type: "addMeasurePoint", point: [1, 2, 3] })).toBe(state);
  });

  it("appends the first point with no distance computed", () => {
    const state = baseState({ mode: "measure" });
    const next = reducer(state, { type: "addMeasurePoint", point: [1, 2, 3] });
    expect(next.measurePoints).toEqual([[1, 2, 3]]);
    expect(next.measureDistance).toBeNull();
  });

  it("computes the Euclidean distance on the second point", () => {
    const a: Vec3 = [0, 0, 0];
    const b: Vec3 = [3, 0, 4];
    const state = baseState({ mode: "measure", measurePoints: [a] });
    const next = reducer(state, { type: "addMeasurePoint", point: b });
    expect(next.measurePoints).toEqual([a, b]);
    expect(next.measureDistance).toBe(5);
  });

  it("restarts with just the new point on the third click", () => {
    const a: Vec3 = [0, 0, 0];
    const b: Vec3 = [3, 0, 4];
    const c: Vec3 = [10, 0, 10];
    const state = baseState({
      mode: "measure",
      measurePoints: [a, b],
      measureDistance: 5,
    });
    const next = reducer(state, { type: "addMeasurePoint", point: c });
    expect(next.measurePoints).toEqual([c]);
    expect(next.measureDistance).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Import flow
// ---------------------------------------------------------------------------

describe("startImport / cancelImport", () => {
  it("startImport sets isImporting=true without touching other fields", () => {
    const state = baseState({ selectedId: "b1", buildings: [aBuilding("b1")] });
    const next = reducer(state, { type: "startImport" });
    expect(next.isImporting).toBe(true);
    expect(next.selectedId).toBe("b1");
    expect(next.buildings).toBe(state.buildings);
  });

  it("cancelImport sets isImporting=false without touching other fields", () => {
    const state = baseState({ isImporting: true, selectedId: "b1" });
    const next = reducer(state, { type: "cancelImport" });
    expect(next.isImporting).toBe(false);
    expect(next.selectedId).toBe("b1");
  });
});

describe("importScene", () => {
  it("replaces buildings, clears in-flight UI state, exits any mode", () => {
    const state = baseState({
      mode: "draw",
      selectedId: "old1",
      buildings: [aBuilding("old1")],
      drawPoints: [[1, 2]],
      measurePoints: [[1, 2, 3]],
      measureDistance: 9,
      isImporting: true,
    });
    const scene = anImportedScene([aBuilding("new1"), aBuilding("new2")]);
    const next = reducer(state, { type: "importScene", scene });
    expect(next.buildings.map((b) => b.id)).toEqual(["new1", "new2"]);
    expect(next.importedScene).toBe(scene);
    expect(next.mode).toBe("idle");
    expect(next.selectedId).toBeNull();
    expect(next.drawPoints).toEqual([]);
    expect(next.measurePoints).toEqual([]);
    expect(next.measureDistance).toBeNull();
    expect(next.isImporting).toBe(false);
  });
});
