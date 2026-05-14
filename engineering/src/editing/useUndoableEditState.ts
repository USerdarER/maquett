import { useReducer, useCallback, useMemo, type Dispatch } from "react";
import {
  reducer as editReducer,
  type EditAction,
  type EditState,
} from "./useEditState";
import type { Building } from "../scene/buildings";

export const MAX_HISTORY = 50;
export const COALESCE_MS = 500;

export type Snapshot = {
  buildings: Building[];
  selectedId: string | null;
};

export type UndoableState = {
  present: EditState;
  past: Snapshot[];
  future: Snapshot[];
  lastCoalesceKey: string | null;
  lastCoalesceAt: number;
};

export type UndoableAction =
  | { kind: "edit"; action: EditAction; now: number }
  | { kind: "undo" }
  | { kind: "redo" };

const initialEdit: EditState = {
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

export const initialUndoableState: UndoableState = {
  present: initialEdit,
  past: [],
  future: [],
  lastCoalesceKey: null,
  lastCoalesceAt: 0,
};

function snapshotOf(state: EditState): Snapshot {
  return { buildings: state.buildings, selectedId: state.selectedId };
}

// Rapid bursts of the same-target rename or floor-count edits collapse into
// one undo step. Other action types never coalesce.
function coalesceKeyFor(action: EditAction): string | null {
  if (action.type === "renameBuilding") return `rename:${action.id}`;
  if (action.type === "setBuildingFloors") return `floors:${action.id}`;
  return null;
}

export function undoableReducer(
  state: UndoableState,
  action: UndoableAction,
): UndoableState {
  switch (action.kind) {
    case "edit": {
      const nextPresent = editReducer(state.present, action.action);
      // Import is a hard discontinuity: Cmd+Z should not resurrect a previous
      // city. Clear both stacks; the import itself is not a history entry.
      if (action.action.type === "importScene") {
        return {
          present: nextPresent,
          past: [],
          future: [],
          lastCoalesceKey: null,
          lastCoalesceAt: action.now,
        };
      }
      // Only the `buildings` reference changing counts as a document edit.
      // Selection, mode flips, tool-default floor count, measure points, and
      // import-banner toggles all leave `buildings` alone and don't enter
      // history.
      const buildingsChanged = nextPresent.buildings !== state.present.buildings;
      if (!buildingsChanged) {
        return nextPresent === state.present ? state : { ...state, present: nextPresent };
      }
      const coalesceKey = coalesceKeyFor(action.action);
      const coalescing =
        coalesceKey !== null &&
        coalesceKey === state.lastCoalesceKey &&
        action.now - state.lastCoalesceAt < COALESCE_MS;
      if (coalescing) {
        // Same-key burst within the window: apply the edit but keep the
        // pre-burst snapshot at the top of `past` as the single undo step.
        return {
          ...state,
          present: nextPresent,
          lastCoalesceAt: action.now,
        };
      }
      const newPast =
        state.past.length >= MAX_HISTORY
          ? [...state.past.slice(1), snapshotOf(state.present)]
          : [...state.past, snapshotOf(state.present)];
      return {
        present: nextPresent,
        past: newPast,
        future: [],
        lastCoalesceKey: coalesceKey,
        lastCoalesceAt: action.now,
      };
    }
    case "undo": {
      // Mid-draw (one corner placed, no commit yet): treat undo as "cancel
      // the active gesture" rather than reaching back into committed history.
      // Matches what Esc does in keybindings.ts and gives users a non-no-op
      // when they hit Cmd+Z mid-stroke.
      if (state.present.mode === "draw" && state.present.drawPoints.length === 1) {
        const cancelled = editReducer(state.present, { type: "cancelDraw" });
        return cancelled === state.present ? state : { ...state, present: cancelled };
      }
      if (state.past.length === 0) return state;
      const prior = state.past[state.past.length - 1];
      return {
        present: applySnapshot(state.present, prior),
        past: state.past.slice(0, -1),
        future: [...state.future, snapshotOf(state.present)],
        lastCoalesceKey: null,
        lastCoalesceAt: state.lastCoalesceAt,
      };
    }
    case "redo": {
      if (state.future.length === 0) return state;
      const ahead = state.future[state.future.length - 1];
      return {
        present: applySnapshot(state.present, ahead),
        past: [...state.past, snapshotOf(state.present)],
        future: state.future.slice(0, -1),
        lastCoalesceKey: null,
        lastCoalesceAt: state.lastCoalesceAt,
      };
    }
  }
}

function applySnapshot(present: EditState, snap: Snapshot): EditState {
  return { ...present, buildings: snap.buildings, selectedId: snap.selectedId };
}

export function useUndoableEditState(): {
  state: EditState;
  dispatch: Dispatch<EditAction>;
  undo: () => void;
  redo: () => void;
  canUndo: boolean;
  canRedo: boolean;
} {
  const [internal, internalDispatch] = useReducer(
    undoableReducer,
    initialUndoableState,
  );

  const dispatch = useCallback<Dispatch<EditAction>>(
    (action) => internalDispatch({ kind: "edit", action, now: Date.now() }),
    [],
  );
  const undo = useCallback(() => internalDispatch({ kind: "undo" }), []);
  const redo = useCallback(() => internalDispatch({ kind: "redo" }), []);

  return useMemo(
    () => ({
      state: internal.present,
      dispatch,
      undo,
      redo,
      canUndo: internal.past.length > 0,
      canRedo: internal.future.length > 0,
    }),
    [internal.present, internal.past.length, internal.future.length, dispatch, undo, redo],
  );
}
