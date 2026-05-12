import { createContext, useContext, useReducer, useMemo, type Dispatch, type ReactNode, createElement } from "react";
import type { Building } from "../scene/buildings";
import type { ImportedScene } from "../geo/types";

export type Vec2 = [number, number];
export type Vec3 = [number, number, number];
export type EditMode = "idle" | "select" | "draw" | "measure";

export type EditState = {
  mode: EditMode;
  selectedId: string | null;
  buildings: Building[];
  drawPoints: Vec2[];
  floorCount: number;
  measurePoints: Vec3[];
  measureDistance: number | null;
  importedScene: ImportedScene | null;
  isImporting: boolean;
};

// `renameBuilding` / `setBuildingFloors` added for Phase 3 Step 7
// (Selection panel; wired at Step 11 per ADR-019).
export type EditAction =
  | { type: "select"; id: string }
  | { type: "deselect" }
  | { type: "deleteSelected" }
  | { type: "enterSelectMode" }
  | { type: "cancelSelect" }
  | { type: "enterDrawMode" }
  | { type: "cancelDraw" }
  | { type: "addDrawPoint"; point: Vec2 }
  | { type: "setFloorCount"; n: number }
  | { type: "renameBuilding"; id: string; name: string }
  | { type: "setBuildingFloors"; id: string; n: number }
  | { type: "enterMeasureMode" }
  | { type: "cancelMeasure" }
  | { type: "addMeasurePoint"; point: Vec3 }
  | { type: "startImport" }
  | { type: "cancelImport" }
  | { type: "importScene"; scene: ImportedScene };

function clampFloors(n: number): number {
  if (!Number.isFinite(n)) return 1;
  return Math.max(1, Math.min(20, Math.round(n)));
}

// Exported so unit tests can drive it as a pure function (see #62).
export function reducer(state: EditState, action: EditAction): EditState {
  switch (action.type) {
    case "select": {
      if (state.mode !== "select") return state;
      return { ...state, selectedId: action.id };
    }
    case "enterSelectMode": {
      if (state.mode === "select") return state;
      // selectedId is left untouched on entry — in practice it is always
      // null at this point because the preceding cancelDraw / cancelMeasure
      // / cancelSelect transitions cleared it.
      return {
        ...state,
        mode: "select",
        drawPoints: [],
        measurePoints: [],
        measureDistance: null,
      };
    }
    case "cancelSelect": {
      if (state.mode !== "select") return state;
      // Leaving Select mode clears the selection too, so the right panel
      // falls back to DefaultPanel (Site / Layers) instead of clinging to
      // a selection the user can no longer act on.
      return { ...state, mode: "idle", selectedId: null };
    }
    case "enterMeasureMode": {
      if (state.mode === "measure") return state;
      return {
        ...state,
        mode: "measure",
        selectedId: null,
        drawPoints: [],
        measurePoints: [],
        measureDistance: null,
      };
    }
    case "cancelMeasure": {
      if (state.mode !== "measure") return state;
      return {
        ...state,
        mode: "idle",
        measurePoints: [],
        measureDistance: null,
      };
    }
    case "addMeasurePoint": {
      if (state.mode !== "measure") return state;
      const prev = state.measurePoints;
      // After a 2-point measurement is committed, the next click restarts.
      if (prev.length >= 2) {
        return { ...state, measurePoints: [action.point], measureDistance: null };
      }
      const next: Vec3[] = [...prev, action.point];
      if (next.length < 2) {
        return { ...state, measurePoints: next, measureDistance: null };
      }
      const [a, b] = next;
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      const dz = b[2] - a[2];
      const distance = Math.hypot(dx, dy, dz);
      return { ...state, measurePoints: next, measureDistance: distance };
    }
    case "deselect": {
      if (state.selectedId === null) return state;
      return { ...state, selectedId: null };
    }
    case "deleteSelected": {
      if (!state.selectedId) return state;
      return {
        ...state,
        buildings: state.buildings.filter((b) => b.id !== state.selectedId),
        selectedId: null,
      };
    }
    case "enterDrawMode": {
      return {
        ...state,
        mode: "draw",
        selectedId: null,
        drawPoints: [],
        measurePoints: [],
        measureDistance: null,
      };
    }
    case "cancelDraw": {
      if (state.mode !== "draw") return state;
      return { ...state, mode: "idle", drawPoints: [] };
    }
    case "addDrawPoint": {
      if (state.mode !== "draw") return state;
      const drawPoints: Vec2[] = [...state.drawPoints, action.point];
      if (drawPoints.length < 2) return { ...state, drawPoints };
      const [p1, p2] = drawPoints;
      const w = Math.max(0.5, Math.abs(p1[0] - p2[0]));
      const d = Math.max(0.5, Math.abs(p1[1] - p2[1]));
      const newBuilding: Building = {
        id: crypto.randomUUID(),
        x: (p1[0] + p2[0]) / 2,
        z: (p1[1] + p2[1]) / 2,
        w,
        d,
        floors: state.floorCount,
      };
      return {
        ...state,
        buildings: [...state.buildings, newBuilding],
        drawPoints: [],
        mode: "idle",
      };
    }
    case "setFloorCount": {
      return { ...state, floorCount: clampFloors(action.n) };
    }
    case "renameBuilding": {
      return {
        ...state,
        buildings: state.buildings.map((b) =>
          b.id === action.id ? { ...b, name: action.name } : b,
        ),
      };
    }
    case "setBuildingFloors": {
      const n = clampFloors(action.n);
      return {
        ...state,
        buildings: state.buildings.map((b) =>
          b.id === action.id ? { ...b, floors: n } : b,
        ),
      };
    }
    case "startImport": {
      return { ...state, isImporting: true };
    }
    case "cancelImport": {
      return { ...state, isImporting: false };
    }
    case "importScene": {
      return {
        ...state,
        importedScene: action.scene,
        buildings: action.scene.buildings,
        selectedId: null,
        drawPoints: [],
        measurePoints: [],
        measureDistance: null,
        mode: "idle",
        isImporting: false,
      };
    }
    default:
      return state;
  }
}

const initialState: EditState = {
  mode: "idle",
  selectedId: null,
  buildings: [],
  drawPoints: [],
  floorCount: 3,
  measurePoints: [],
  measureDistance: null,
  importedScene: null,
  isImporting: false,
};

type Ctx = { state: EditState; dispatch: Dispatch<EditAction> };

const EditStateContext = createContext<Ctx | null>(null);

export function EditStateProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(reducer, initialState);
  const value = useMemo<Ctx>(() => ({ state, dispatch }), [state]);
  return createElement(EditStateContext.Provider, { value }, children);
}

export function useEditState(): Ctx {
  const ctx = useContext(EditStateContext);
  if (!ctx) throw new Error("useEditState must be used within EditStateProvider");
  return ctx;
}
