import { useEffect, type Dispatch, type RefObject, type MutableRefObject } from "react";
import * as THREE from "three";
import type { EditAction, EditState } from "./useEditState";
import { pickBuildingId } from "./selection";
import { buildPreviewLoop, clearPreview, pickGroundPoint } from "./drawMode";
import {
  buildMeasureGroup,
  clearMeasureGroup,
  distanceBetween,
  pickPoint3D,
} from "./measureMode";

export type SceneInteractionRefs = {
  domElement: RefObject<HTMLElement | null>;
  camera: RefObject<THREE.PerspectiveCamera | THREE.OrthographicCamera | null>;
  scene: RefObject<THREE.Scene | null>;
  buildingsGroup: RefObject<THREE.Group | null>;
  terrainMesh: RefObject<THREE.Mesh | null>;
  previewLine: MutableRefObject<THREE.Line | null>;
  measureGroup: MutableRefObject<THREE.Group | null>;
};

export function useSceneInteraction(
  refs: SceneInteractionRefs,
  ready: boolean,
  state: EditState,
  dispatch: Dispatch<EditAction>,
  setLiveMeasureDistance: (d: number | null) => void,
): void {
  useEffect(() => {
    if (!ready) return;
    const domElement = refs.domElement.current;
    const camera = refs.camera.current;
    const scene = refs.scene.current;
    const buildingsGroup = refs.buildingsGroup.current;
    const terrainMesh = refs.terrainMesh.current;
    if (!domElement || !camera || !scene || !buildingsGroup || !terrainMesh) return;

    // Overlay sync. Mirrors `state.measurePoints` to the scene so a click
    // (which only dispatches into the reducer) gets a guaranteed rebuild
    // even if no mousemove follows. Mousemove still owns the live cursor
    // preview while the user is between point 1 and point 2.
    const measureRef = refs.measureGroup;
    if (state.mode !== "measure" || state.measurePoints.length === 0) {
      clearMeasureGroup(scene, measureRef);
      setLiveMeasureDistance(null);
    } else if (state.measurePoints.length === 1) {
      clearMeasureGroup(scene, measureRef);
      const group = buildMeasureGroup(state.measurePoints[0], null);
      scene.add(group);
      measureRef.current = group;
    } else {
      clearMeasureGroup(scene, measureRef);
      const [p1, p2] = state.measurePoints;
      const group = buildMeasureGroup(p1, p2);
      scene.add(group);
      measureRef.current = group;
      setLiveMeasureDistance(null);
    }

    const onClick = (ev: MouseEvent) => {
      if (ev.button !== 0) return;
      if (state.mode === "idle") {
        const id = pickBuildingId(ev, domElement, camera, buildingsGroup);
        if (id) dispatch({ type: "select", id });
        else if (state.selectedId !== null) dispatch({ type: "deselect" });
      } else if (state.mode === "draw") {
        const point = pickGroundPoint(ev, domElement, camera, terrainMesh);
        if (point) dispatch({ type: "addDrawPoint", point });
      } else if (state.mode === "measure") {
        const point = pickPoint3D(ev, domElement, camera, [terrainMesh, buildingsGroup]);
        if (point) dispatch({ type: "addMeasurePoint", point });
      }
    };

    const onMouseMove = (ev: MouseEvent) => {
      if (state.mode === "draw" && state.drawPoints.length === 1) {
        const point = pickGroundPoint(ev, domElement, camera, terrainMesh);
        if (!point) return;
        clearPreview(scene, refs.previewLine);
        const line = buildPreviewLoop(state.drawPoints[0], point, 0.4);
        scene.add(line);
        refs.previewLine.current = line;
        return;
      }
      if (state.mode === "measure" && state.measurePoints.length === 1) {
        const point = pickPoint3D(ev, domElement, camera, [terrainMesh, buildingsGroup]);
        if (!point) return;
        clearMeasureGroup(scene, refs.measureGroup);
        const group = buildMeasureGroup(state.measurePoints[0], point);
        scene.add(group);
        refs.measureGroup.current = group;
        setLiveMeasureDistance(distanceBetween(state.measurePoints[0], point));
      }
    };

    domElement.addEventListener("click", onClick);
    domElement.addEventListener("mousemove", onMouseMove);
    return () => {
      domElement.removeEventListener("click", onClick);
      domElement.removeEventListener("mousemove", onMouseMove);
    };
  }, [refs, ready, state, dispatch, setLiveMeasureDistance]);
}
