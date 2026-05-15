import { useEffect, useRef, type Dispatch, type RefObject, type MutableRefObject } from "react";
import * as THREE from "three";
import type { EditAction, EditState } from "./useEditState";
import { pickBuildingId } from "./selection";
import { buildPreviewLoop, clearPreview, pickGroundPoint } from "./drawMode";
import {
  buildMeasureGroup,
  clearMeasureGroup,
  pickPoint3D,
} from "./measureMode";

export type SceneInteractionRefs = {
  domElement: RefObject<HTMLElement | null>;
  camera: RefObject<THREE.PerspectiveCamera | THREE.OrthographicCamera | null>;
  scene: RefObject<THREE.Scene | null>;
  // Buildings are split across several parent groups (generic, landmarks,
  // tower-kind) so each can be hidden independently per ADR-038. Selection
  // and measure raycasts iterate the whole array.
  buildingGroups: RefObject<readonly THREE.Group[] | null>;
  terrainMesh: RefObject<THREE.Mesh | null>;
  previewLine: MutableRefObject<THREE.Line | null>;
  measureGroup: MutableRefObject<THREE.Group | null>;
};

// A gesture only counts as a "click" if the cursor moved less than this
// distance (CSS px) between mousedown and mouseup. Above the threshold we
// treat it as a drag and skip the select/draw/measure dispatch — the
// browser still fires `click` after a drag, and its `clientX/Y` are the
// release position, which would otherwise raycast and (de)select whatever
// building happens to be under the cursor when the user lets go of an
// orbit/pan drag (cameraControls.ts:148-185).
const DRAG_THRESHOLD_PX = 5;
const DRAG_THRESHOLD_SQ = DRAG_THRESHOLD_PX * DRAG_THRESHOLD_PX;

export function useSceneInteraction(
  refs: SceneInteractionRefs,
  ready: boolean,
  state: EditState,
  dispatch: Dispatch<EditAction>,
): void {
  // Mirror live state into a ref so the click/mousemove handlers can read the
  // freshest reducer state without the listener-attach effect re-running on
  // every state change. The ref update runs after every render; user events
  // can only fire after commit, so handlers always see the latest value.
  const latestStateRef = useRef(state);
  useEffect(() => {
    latestStateRef.current = state;
  });

  // Effect 1 — listener attach. Mounts mousedown / mouseup / mousemove once
  // per ready/refs/dispatch change, never tears down on draw/measure
  // mousemove. The mousedown/mouseup pair (instead of `click`) lets us
  // discriminate a true click from a drag — see DRAG_THRESHOLD_PX above.
  //
  // Scene refs (camera, scene, buildingGroups, terrainMesh) are read lazily
  // inside the handlers, not captured at attach time. Reason: in 3D import
  // mode the terrain CDT runs in a worker (ADR-035), so terrainMesh is set
  // *after* setReady(true) commits — capturing it here would freeze it to
  // `null` and the listeners would silently no-op for every click. The
  // attach-time guard only checks `domElement`, which is always populated
  // by the time `ready` is true.
  useEffect(() => {
    if (!ready) return;
    const domElement = refs.domElement.current;
    if (!domElement) return;

    // mousedown/mouseup instead of `click` so we can discriminate a true
    // click from a drag. `downValid` only becomes true on a left mousedown
    // over the canvas, so a mouseup whose corresponding mousedown happened
    // off-canvas (e.g. on a panel) is silently ignored.
    let downX = 0;
    let downY = 0;
    let downValid = false;

    const onMouseDown = (ev: MouseEvent) => {
      if (ev.button !== 0) return;
      downX = ev.clientX;
      downY = ev.clientY;
      downValid = true;
    };

    const onMouseUp = (ev: MouseEvent) => {
      if (ev.button !== 0) return;
      if (!downValid) return;
      downValid = false;
      const dx = ev.clientX - downX;
      const dy = ev.clientY - downY;
      if (dx * dx + dy * dy > DRAG_THRESHOLD_SQ) return;

      const camera = refs.camera.current;
      const buildingGroups = refs.buildingGroups.current;
      if (!camera || !buildingGroups) return;
      const s = latestStateRef.current;
      // Selection requires explicit Select mode — entered via the rail's
      // top icon or programmatically by dispatching `enterSelectMode`. In
      // `idle` the canvas swallows clicks silently.
      if (s.mode === "select") {
        const id = pickBuildingId(ev, domElement, camera, buildingGroups);
        if (id) dispatch({ type: "select", id });
        else if (s.selectedId !== null) dispatch({ type: "deselect" });
        return;
      }
      // Draw / Measure need terrain to find a ground point. In 3D mode
      // terrain populates after the worker resolves; a click before then
      // is a no-op.
      const terrainMesh = refs.terrainMesh.current;
      if (!terrainMesh) return;
      if (s.mode === "draw") {
        const point = pickGroundPoint(ev, domElement, camera, terrainMesh);
        if (point) dispatch({ type: "addDrawPoint", point });
      } else if (s.mode === "measure") {
        const point = pickPoint3D(ev, domElement, camera, [terrainMesh, ...buildingGroups]);
        if (point) dispatch({ type: "addMeasurePoint", point });
      }
    };

    const onMouseMove = (ev: MouseEvent) => {
      const s = latestStateRef.current;
      if (s.mode !== "draw" && s.mode !== "measure") return;
      const camera = refs.camera.current;
      const scene = refs.scene.current;
      const buildingGroups = refs.buildingGroups.current;
      const terrainMesh = refs.terrainMesh.current;
      if (!camera || !scene || !buildingGroups || !terrainMesh) return;
      if (s.mode === "draw" && s.drawPoints.length === 1) {
        const point = pickGroundPoint(ev, domElement, camera, terrainMesh);
        if (!point) return;
        clearPreview(scene, refs.previewLine);
        const line = buildPreviewLoop(s.drawPoints[0], point, 0.4);
        scene.add(line);
        refs.previewLine.current = line;
        return;
      }
      if (s.mode === "measure" && s.measurePoints.length === 1) {
        const point = pickPoint3D(ev, domElement, camera, [terrainMesh, ...buildingGroups]);
        if (!point) return;
        clearMeasureGroup(scene, refs.measureGroup);
        const group = buildMeasureGroup(s.measurePoints[0], point);
        scene.add(group);
        refs.measureGroup.current = group;
      }
    };

    domElement.addEventListener("mousedown", onMouseDown);
    domElement.addEventListener("mouseup", onMouseUp);
    domElement.addEventListener("mousemove", onMouseMove);
    return () => {
      domElement.removeEventListener("mousedown", onMouseDown);
      domElement.removeEventListener("mouseup", onMouseUp);
      domElement.removeEventListener("mousemove", onMouseMove);
    };
  }, [refs, ready, dispatch]);

  // Effect 2 — measure-overlay sync. Mirrors `state.measurePoints` to the
  // scene so a click (which only dispatches into the reducer) gets a
  // guaranteed rebuild even if no mousemove follows. Mousemove (in effect 1)
  // still owns the live cursor preview while the user is between points.
  useEffect(() => {
    if (!ready) return;
    const scene = refs.scene.current;
    if (!scene) return;
    const measureRef = refs.measureGroup;

    if (state.mode !== "measure" || state.measurePoints.length === 0) {
      clearMeasureGroup(scene, measureRef);
      return;
    }
    clearMeasureGroup(scene, measureRef);
    const [p1, p2] = state.measurePoints;
    const group = buildMeasureGroup(p1, p2 ?? null);
    scene.add(group);
    measureRef.current = group;
  }, [refs, ready, state.mode, state.measurePoints]);
}
