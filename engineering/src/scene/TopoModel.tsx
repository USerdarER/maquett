import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { theme } from "../theme";
import {
  buildContourGroup,
  buildTerrainMesh,
  buildFlatGroundMesh,
  setHeightFn,
  resetHeightFn,
  setTerrainBounds,
  resetTerrainBounds,
  setWaterCarvings,
  resetWaterCarvings,
  getTerrainBounds,
} from "./terrain";
import type { TerrainBuildPhase } from "./terrainMesh";
import type { SerializableHeightSource } from "./terrainCdt.workerProtocol";
import { buildRoadGroup } from "./roads";
import { rebuildBuildingsGroup, isLandmarkKind, isTowerKind } from "./buildings";
import {
  buildLandscapeGroup,
  prepareWaterCarvings,
  buildFlatLargeWaterCarvings,
} from "./landscape";
import { buildWallGroup, disposeWallGroup } from "./walls";
import { buildMonumentGroup, disposeMonumentGroup } from "./monuments";
import { createLights, updateSun, updateShadowFrustum } from "./lighting";
import { attachCameraControls, type CameraControlsHandle, type CameraRefs } from "./cameraControls";
import { useEditState } from "../editing/useEditState";
import { makeGetHeightFromGrid } from "../geo/elevationImport";
import { applySelectionHighlight } from "../editing/selection";
import { clearPreview } from "../editing/drawMode";
import { clearMeasureGroup } from "../editing/measureMode";
import { useSceneInteraction, type SceneInteractionRefs } from "../editing/useSceneInteraction";
import { tickFrameClock } from "./frameClock";
import { buildSectionPlane, type SectionState } from "./sectionPlane";
import { exportSceneToObj } from "../export/exportObj";
import { exportSceneToDae } from "../export/exportDae";
import type { SceneExportHandle } from "../export/types";

// ---------------------------------------------------------------------------
// Dispose helper — safely disposes geometries + deduplicated materials
// ---------------------------------------------------------------------------
function disposeSceneObject(obj: THREE.Object3D): void {
  const materials = new Set<THREE.Material>();
  obj.traverse((child) => {
    if (child instanceof THREE.Mesh || child instanceof THREE.Line) {
      child.geometry.dispose();
      if (Array.isArray(child.material)) {
        child.material.forEach((m) => materials.add(m));
      } else {
        materials.add(child.material as THREE.Material);
      }
    }
  });
  materials.forEach((m) => m.dispose());
}

// THREE.PlaneGeometry's geometry-local normal is +Z; we rotate the ghost
// mesh's quaternion so its local +Z aligns with the section plane's world-
// space normal.
const GHOST_BASE_NORMAL = new THREE.Vector3(0, 0, 1);

// ADR-034 flat-mode height function. Module-scoped so re-imports don't
// allocate a fresh closure for the cascading `setHeightFn` call.
const FLAT_HEIGHT_FN = () => 0;

// ---------------------------------------------------------------------------
// Workspace camera handle — exposed via the `onControlsReady` prop. A wrapped
// subset of `CameraControlsHandle` bound to the scene root, so consumers
// don't need access to `THREE.Object3D`. Phase 3 Step 11+: Workspace3D's
// ViewportControls calls these.
// ---------------------------------------------------------------------------
export type WorkspaceCameraHandle = {
  setProjection: (kind: "persp" | "ortho") => void;
  animateToView: (view: "iso" | "top" | "front" | "side") => void;
  frameAll: () => void;
};

type Props = {
  showBuildings: boolean;
  // ADR-038: per-layer visibility for the four detail-flag features that
  // produce separable scene objects. Walls + monuments + tower-kind
  // buildings + landmark-kind buildings + plazas no longer piggyback on
  // showBuildings / showParks; each owns a dedicated flag.
  showLandmarks: boolean;
  showMonuments: boolean;
  showWalls: boolean;
  showPlazas: boolean;
  showRoads: boolean;
  showContours: boolean;
  showTerrain: boolean;
  showTrees: boolean;
  showParks: boolean;
  showWater: boolean;
  lightAngle: number;
  lightElevation: number;
  /**
   * Section cut state. `null` when the section tool is inactive — clipping is
   * fully disabled (renderer.clippingPlanes = []) and the ghost-plane preview
   * is hidden. When non-null, ADR-024's effect either applies the cut or shows
   * the ghost depending on `hideBack`.
   */
  section: SectionState | null;
  /**
   * Called once when the camera + scene are ready (with a scene-bound handle),
   * and again with `null` on unmount. Optional — only Workspace3D (Phase 3
   * Step 11+) consumes it. Wrapped because `frameAll` needs the scene root,
   * which TopoModel owns.
   */
  onControlsReady?: (handle: WorkspaceCameraHandle | null) => void;
  /**
   * Called once when the scene's group refs are populated, and again with
   * `null` on unmount. Phase 4 — WorkspaceExport calls
   * `handle.exportToObj(opts)` (Wavefront OBJ + MTL) or
   * `handle.exportToDae(opts)` (Collada 1.4.1 / SketchUp) to serialize the
   * live scene. Refs are read on every invocation, so re-exports after the
   * scene mutates (building added/deleted, material role swapped) reflect
   * the current state.
   */
  onSceneReady?: (handle: SceneExportHandle | null) => void;
  /**
   * Sub-step progress while the CDT worker is running. Fires with the
   * worker's phase (`pslg`/`cleanPSLG`/`cdt2d`/`heights`) and again with
   * `null` once the import effect finishes (or is aborted). Drives the
   * `ASSEMBLY · TRIANGULATING…` sub-label in the import banner. ADR-035.
   */
  onTerrainPhase?: (phase: TerrainBuildPhase | null) => void;
};

export function TopoModel({
  showBuildings,
  showLandmarks,
  showMonuments,
  showWalls,
  showPlazas,
  showRoads,
  showContours,
  showTerrain,
  showTrees,
  showParks,
  showWater,
  lightAngle,
  lightElevation,
  section,
  onControlsReady,
  onSceneReady,
  onTerrainPhase,
}: Props) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const canvasRef = useRef<HTMLElement | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | THREE.OrthographicCamera | null>(null);
  const dirLightRef = useRef<THREE.DirectionalLight | null>(null);
  const buildingsGroupRef = useRef<THREE.Group | null>(null);
  // ADR-038: buildings split across three sibling parent groups so each can
  // be hidden independently. `buildingsGroupRef` holds generic-kind groups,
  // `landmarksGroupRef` holds historic/religious/landmark, and
  // `towerBuildingsGroupRef` holds man_made=tower extrusions. Selection
  // (selection.ts: pickBuildingId / applySelectionHighlight) iterates all
  // three via `buildingGroupsRef` so a click on Hagia Sophia still selects.
  const landmarksGroupRef = useRef<THREE.Group | null>(null);
  const towerBuildingsGroupRef = useRef<THREE.Group | null>(null);
  // Snapshot of the three building-parent refs as a single array so
  // useSceneInteraction can pass it through to selection / measure
  // raycasts in one read. Populated once at scene init (the parents
  // themselves are stable across rebuilds — only their children change).
  const buildingGroupsRef = useRef<readonly THREE.Group[]>([]);
  const roadsGroupRef = useRef<THREE.Group | null>(null);
  const contoursGroupRef = useRef<THREE.Group | null>(null);
  const landscapeGroupRef = useRef<THREE.Group | null>(null);
  // Four subgroups inside landscapeGroupRef — see landscape.ts
  // buildLandscapeGroup. The parent ref still owns disposal + export; these
  // refs exist so the per-layer visibility effects below can flip each
  // independently. Plazas split off their own group per ADR-038 so they can
  // hide separately from Greenery (parks).
  const treesGroupRef = useRef<THREE.Group | null>(null);
  const parksGroupRef = useRef<THREE.Group | null>(null);
  const plazasGroupRef = useRef<THREE.Group | null>(null);
  const waterGroupRef = useRef<THREE.Group | null>(null);
  // Phase B (ADR-036): wall + monument groups gated by Walls / Monuments
  // toggles. They're top-level scene children (not landscape sub-groups).
  // Refs are null until an import with the corresponding flag ON populates
  // them; OFF imports leave them null and the visibility effects no-op.
  // ADR-038 promotes them to first-class layers — they no longer piggyback
  // on `showBuildings`.
  const wallsGroupRef = useRef<THREE.Group | null>(null);
  const monumentsGroupRef = useRef<THREE.Group | null>(null);
  const terrainMeshRef = useRef<THREE.Mesh | null>(null);
  const previewLineRef = useRef<THREE.Line | null>(null);
  const measureGroupRef = useRef<THREE.Group | null>(null);
  const controlsRef = useRef<CameraControlsHandle | null>(null);
  const frameRef = useRef<number | null>(null);
  // Dev compass overlay — stays until a finalised compass design lands.
  // See effect below + JSX at the end of return().
  const compassRotorRef = useRef<HTMLDivElement | null>(null);
  // Section tool — one shared THREE.Plane mutated in place so the renderer's
  // clippingPlanes array reference is stable across slider drags. The ghost
  // mesh visualises the cut when `hideBack` is off (no real clipping then).
  // ADR-024.
  const sectionPlaneRef = useRef<THREE.Plane>(new THREE.Plane());
  const sectionGhostRef = useRef<THREE.Mesh | null>(null);

  const { state, dispatch } = useEditState();

  const [ready, setReady] = useState(false);

  const interactionRefs = useMemo<SceneInteractionRefs>(
    () => ({
      domElement: canvasRef,
      camera: cameraRef,
      scene: sceneRef,
      // ADR-038: hand the array of building-parent groups to selection /
      // measure so a click on a landmark or tower-kind building still
      // resolves through the multi-parent raycast.
      buildingGroups: buildingGroupsRef,
      terrainMesh: terrainMeshRef,
      previewLine: previewLineRef,
      measureGroup: measureGroupRef,
    }),
    [],
  );
  useSceneInteraction(interactionRefs, ready, state, dispatch);

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;
    const w = mount.clientWidth;
    const h = mount.clientHeight;

    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setSize(w, h);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    // PCFSoftShadowMap was deprecated in three.js r184; the renderer silently
    // falls back to PCFShadowMap. Use PCFShadowMap explicitly + shadow.radius
    // (set in createLights) for soft edges.
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.0;
    renderer.setClearColor(theme.sceneClear);
    rendererRef.current = renderer;
    canvasRef.current = renderer.domElement;
    mount.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.fog = new THREE.Fog(theme.sceneFog, 150, 300);
    sceneRef.current = scene;

    const camera = new THREE.PerspectiveCamera(40, w / h, 0.1, 500);
    cameraRef.current = camera;
    // The handle owns camera lifecycle from here on (Phase 3 Step 9).
    // `setProjection` swaps the camera in place; `onCameraChanged` keeps
    // `cameraRef.current` in sync for `useSceneInteraction`'s consumption.

    const { ambient, dirLight, fillLight } = createLights();
    scene.add(ambient);
    scene.add(dirLight);
    scene.add(fillLight);
    dirLightRef.current = dirLight;

    // Phase 5 (ADR-025): TopoModel only mounts after `state.importedScene` is
    // non-null, so terrain / contours / roads / landscape are no longer
    // pre-built procedurally on mount. The imported-scene effect below builds
    // them from the bbox payload on first commit. The three building parent
    // groups (ADR-038) are created empty here so the buildings effect has
    // stable parents to populate by kind.
    const buildings = new THREE.Group();
    buildings.userData.kind = "buildings";
    scene.add(buildings);
    buildingsGroupRef.current = buildings;
    const landmarks = new THREE.Group();
    landmarks.userData.kind = "landmarks";
    scene.add(landmarks);
    landmarksGroupRef.current = landmarks;
    const towerBuildings = new THREE.Group();
    towerBuildings.userData.kind = "towerBuildings";
    scene.add(towerBuildings);
    towerBuildingsGroupRef.current = towerBuildings;
    // Snapshot the three parents into the array used by selection / measure
    // raycasts. Stable for the scene lifetime — children rebuild but the
    // parents stay the same.
    buildingGroupsRef.current = [buildings, landmarks, towerBuildings];

    // Section ghost — a translucent unit plane scaled and oriented per-update
    // when "Hide back half" is off. Hidden by default; the section effect
    // toggles visibility. Color matches the warm UI accent (#d4a574) used
    // for selection / focus.
    const ghostMat = new THREE.MeshBasicMaterial({
      color: 0xd4a574,
      transparent: true,
      opacity: 0.18,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const ghost = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), ghostMat);
    ghost.visible = false;
    ghost.renderOrder = 999;
    scene.add(ghost);
    sectionGhostRef.current = ghost;

    const camRefs: CameraRefs = {
      theta: Math.PI / 5,
      phi: Math.PI / 5.5,
      dist: 90,
      target: new THREE.Vector3(50, 0, 50),
    };
    const controls = attachCameraControls(renderer.domElement, camera, camRefs, {
      getViewport: () => ({ w: mount.clientWidth, h: mount.clientHeight }),
      onCameraChanged: (next) => {
        cameraRef.current = next;
      },
    });
    controls.updateCamera();
    controlsRef.current = controls;

    updateSun(dirLight, 45, 55);
    setReady(true);

    const animate = () => {
      frameRef.current = requestAnimationFrame(animate);
      tickFrameClock(performance.now());
      renderer.render(scene, controls.getCamera());
    };
    animate();

    const onResize = () => {
      const nw = mount.clientWidth;
      const nh = mount.clientHeight;
      const cam = controls.getCamera();
      if (cam instanceof THREE.PerspectiveCamera) {
        cam.aspect = nw / nh;
        cam.updateProjectionMatrix();
      } else {
        // Ortho frustum is recomputed inside controls.updateCamera() via
        // the getViewport callback we passed at attach time.
        controls.updateCamera();
      }
      renderer.setSize(nw, nh);
    };
    window.addEventListener("resize", onResize);

    return () => {
      if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
      controls.dispose();
      window.removeEventListener("resize", onResize);
      clearPreview(scene, previewLineRef);
      clearMeasureGroup(scene, measureGroupRef);
      // ADR-038: dispose all three building parents — generic, landmarks,
      // and tower-kind. Same `rebuildBuildingsGroup(parent, [])` recipe
      // releases each child group's geometry + materials uniformly.
      if (buildingsGroupRef.current) {
        rebuildBuildingsGroup(buildingsGroupRef.current, []);
      }
      if (landmarksGroupRef.current) {
        rebuildBuildingsGroup(landmarksGroupRef.current, []);
      }
      if (towerBuildingsGroupRef.current) {
        rebuildBuildingsGroup(towerBuildingsGroupRef.current, []);
      }
      // Dispose terrain / contours / roads geometries + materials. The
      // [importedScene] effect's cleanup only resets the height function; the
      // GPU resources for the procedural-or-imported meshes still need release.
      if (terrainMeshRef.current) disposeSceneObject(terrainMeshRef.current);
      if (contoursGroupRef.current) disposeSceneObject(contoursGroupRef.current);
      if (roadsGroupRef.current) disposeSceneObject(roadsGroupRef.current);
      if (landscapeGroupRef.current) disposeSceneObject(landscapeGroupRef.current);
      // Walls + monuments use cache-acquired materials (ADR-008 ref-count),
      // NOT local ones, so they take their own dispose helpers — calling
      // `disposeSceneObject` would dispose the cached material outright and
      // break any other consumer that still references it.
      if (wallsGroupRef.current) disposeWallGroup(wallsGroupRef.current);
      if (monumentsGroupRef.current) disposeMonumentGroup(monumentsGroupRef.current);
      // Section-tool cleanup: clear renderer-level clipping so a hot-reload
      // doesn't leave the next mount with a clipped scene; dispose the ghost.
      renderer.clippingPlanes = [];
      if (sectionGhostRef.current) {
        scene.remove(sectionGhostRef.current);
        disposeSceneObject(sectionGhostRef.current);
        sectionGhostRef.current = null;
      }
      // Restore fog + camera far plane so a hot-reload / next mount starts
      // from the procedural-mode defaults (mirrors resetTerrainBounds).
      if (sceneRef.current?.fog instanceof THREE.Fog) {
        sceneRef.current.fog.near = 150;
        sceneRef.current.fog.far = 300;
      }
      if (cameraRef.current) {
        cameraRef.current.far = 500;
        cameraRef.current.updateProjectionMatrix();
      }
      resetTerrainBounds();
      resetWaterCarvings();
      renderer.dispose();
      if (mount.contains(renderer.domElement)) mount.removeChild(renderer.domElement);
      canvasRef.current = null;
    };
  }, []);

  // ADR-038: visibility for each detail-flag-derived feature owns its own
  // effect now. Pre-ADR-038 walls + monuments + landmark/tower-kind buildings
  // piggybacked on `showBuildings`, plazas piggybacked on `showParks` — see
  // ADR-037 §2 for the deferred-decision context this closes.
  useEffect(() => {
    if (buildingsGroupRef.current) buildingsGroupRef.current.visible = showBuildings;
  }, [showBuildings]);

  useEffect(() => {
    if (landmarksGroupRef.current) landmarksGroupRef.current.visible = showLandmarks;
  }, [showLandmarks]);

  // Monuments layer covers two scene branches: standalone marker meshes
  // (memorials, obelisks) and tower-kind buildings (man_made=tower). Both
  // arrive under the Monuments import toggle, so their layer toggle hides
  // both in lockstep — the user-mental-model rule from the planning fork.
  useEffect(() => {
    if (monumentsGroupRef.current) monumentsGroupRef.current.visible = showMonuments;
    if (towerBuildingsGroupRef.current) towerBuildingsGroupRef.current.visible = showMonuments;
  }, [showMonuments]);

  useEffect(() => {
    if (wallsGroupRef.current) wallsGroupRef.current.visible = showWalls;
  }, [showWalls]);

  useEffect(() => {
    if (plazasGroupRef.current) plazasGroupRef.current.visible = showPlazas;
  }, [showPlazas]);

  useEffect(() => {
    if (roadsGroupRef.current) roadsGroupRef.current.visible = showRoads;
  }, [showRoads]);

  useEffect(() => {
    if (contoursGroupRef.current) contoursGroupRef.current.visible = showContours;
  }, [showContours]);

  // Terrain mesh visibility. Note: hiding the terrain also makes Draw and
  // Measure tools unable to pick a ground point — Three.js's raycaster skips
  // objects with `.visible = false`. drawMode/measureMode raycast directly
  // against terrainMesh, so a hidden terrain silently no-ops their clicks.
  // Re-show the terrain layer to draw or measure on it again.
  useEffect(() => {
    if (terrainMeshRef.current) terrainMeshRef.current.visible = showTerrain;
  }, [showTerrain]);

  // Trees / Greenery (parks) / Water visibility — each is its own subgroup
  // inside landscapeGroup (see landscape.ts buildLandscapeGroup). The parent
  // landscapeGroupRef stays visible; the children control what shows. Refs
  // are null in procedural mode (no landscape built during init), so toggles
  // are no-ops there until an import populates the groups.
  useEffect(() => {
    if (treesGroupRef.current) treesGroupRef.current.visible = showTrees;
  }, [showTrees]);

  useEffect(() => {
    if (parksGroupRef.current) parksGroupRef.current.visible = showParks;
  }, [showParks]);

  useEffect(() => {
    if (waterGroupRef.current) waterGroupRef.current.visible = showWater;
  }, [showWater]);

  useEffect(() => {
    if (dirLightRef.current) updateSun(dirLightRef.current, lightAngle, lightElevation);
  }, [lightAngle, lightElevation]);

  // ---------------------------------------------------------------------------
  // Terrain + roads hot-swap when an ImportedScene arrives
  // Must be declared BEFORE the buildings effect so setHeightFn is active
  // before rebuildBuildingsGroup calls getHeight.
  //
  // Skip the initial mount where importedScene is null — the init effect has
  // already built procedural terrain/contours/roads. Re-running the rebuild
  // here would duplicate that work (and on every StrictMode double-mount).
  // Per spec, in-UI reset to procedural is out of scope; importedScene only
  // transitions null → non-null in the UI.
  // ---------------------------------------------------------------------------
  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;
    if (!state.importedScene) return;

    // CDT runs in a worker (ADR-035); the effect spans an async boundary.
    // `abortController` powers terminate-on-restart: if the user kicks off a
    // new import before this one's worker resolves, the effect cleanup aborts
    // the in-flight worker and the awaiter bails out of the post-await block.
    // `cancelled` is a redundant flag for the post-await scene mutations,
    // which run synchronously after the worker resolves but still need to
    // bail if cleanup ran in the same microtask window.
    const abortController = new AbortController();
    let cancelled = false;

    const tEffect = performance.now();
    const { elevationGrid, worldWidth, worldHeight, mode } = state.importedScene;
    const isFlat = mode === "flat";

    // 1. Resize the world to the bbox metric dimensions BEFORE rebuilding
    //    anything that reads getTerrainBounds().
    setTerrainBounds(worldWidth, worldHeight);

    // 2. Hot-swap height function. Flat mode (ADR-034) forces every consumer
    //    that calls getHeight() — buildings, roads, parks, trees — to Y=0
    //    with no per-consumer code change.
    if (isFlat) {
      setHeightFn(FLAT_HEIGHT_FN);
    } else {
      setHeightFn(makeGetHeightFromGrid(elevationGrid, worldWidth, worldHeight));
    }

    // 2b. Compute water carvings.
    //     - 3D mode: register with terrain so buildTerrainMesh + buildContourGroup
    //       carve basins under each water polygon. Pass the same carvings to
    //       buildLandscapeGroup (step 6) so water mesh and terrain agree on
    //       a single per-polygon surfaceY.
    //     - Flat mode: skip terrain carving (no relief to carve), but still
    //       produce flat-Y=0 carvings for buildLandscapeGroup so rivers and
    //       lakes render as flat slabs instead of disappearing.
    const tCarvings = performance.now();
    const terrainCarvings = isFlat
      ? []
      : prepareWaterCarvings(
          state.importedScene.landscape ?? [],
          { width: worldWidth, height: worldHeight },
        );
    setWaterCarvings(terrainCarvings);

    const landscapeWaterCarvings = isFlat
      ? buildFlatLargeWaterCarvings(
          state.importedScene.landscape ?? [],
          { width: worldWidth, height: worldHeight },
        )
      : terrainCarvings;
    console.log(`[perf mesh] waterCarvings: ${(performance.now() - tCarvings).toFixed(0)}ms (${terrainCarvings.length} carvings)`);

    // The worker takes captured-data form of the height function (ADR-035) —
    // closures don't cross postMessage. Same `makeGetHeightFromGrid` is
    // reconstructed inside the worker, so output is byte-identical.
    const heightSource: SerializableHeightSource = isFlat
      ? { kind: "flat" }
      : { kind: "grid", grid: elevationGrid, worldWidth, worldHeight };

    void (async () => {
      // 3. Build ground mesh — CDT terrain (3D, async via worker) or single
      //    Y=0 quad (flat, sync). The await is the only main-thread yield in
      //    the import effect; everything before runs synchronously and
      //    everything after runs synchronously once the worker resolves.
      const tTerrain = performance.now();
      let newTerrain: THREE.Mesh;
      try {
        if (isFlat) {
          newTerrain = buildFlatGroundMesh();
        } else {
          newTerrain = await buildTerrainMesh({
            heightSource,
            signal: abortController.signal,
            onProgress: (phase) => {
              if (cancelled) return;
              onTerrainPhase?.(phase);
            },
          });
        }
      } catch (err) {
        // Re-import abort is the expected case — bail silently. Any other
        // worker error gets logged so it's visible during dev.
        if ((err as { name?: string }).name === "AbortError") return;
        console.error("[terrainMesh] worker error:", err);
        onTerrainPhase?.(null);
        return;
      }

      if (cancelled) {
        // Cleanup ran while we were awaiting; discard the freshly-built mesh
        // so it can't leak into the scene. The next effect run will build
        // its own.
        newTerrain.geometry.dispose();
        return;
      }
      onTerrainPhase?.(null);

      const oldTerrain = terrainMeshRef.current;
      if (oldTerrain) {
        scene.remove(oldTerrain);
        disposeSceneObject(oldTerrain);
      }
      newTerrain.visible = showTerrain;
      scene.add(newTerrain);
      terrainMeshRef.current = newTerrain;
      console.log(`[perf mesh] terrain: ${(performance.now() - tTerrain).toFixed(0)}ms`);

      // 4. Rebuild contour group. Flat mode emits an empty group naturally —
      //    `buildFlatGroundMesh` cleared `activeTerrainCdt` in step 3, so
      //    `buildContourGroup` short-circuits to an empty group with no
      //    triangles to march on. The layer toggle still flips visually
      //    (same harmless no-op as toggling Trees in a scene with no trees).
      const tContours = performance.now();
      const oldContours = contoursGroupRef.current;
      if (oldContours) {
        scene.remove(oldContours);
        disposeSceneObject(oldContours);
      }
      const newContours = buildContourGroup();
      newContours.visible = showContours;
      scene.add(newContours);
      contoursGroupRef.current = newContours;
      console.log(`[perf mesh] contours: ${(performance.now() - tContours).toFixed(0)}ms`);

      // 5. Rebuild road group (OSM paths or procedural fallback)
      const tRoads = performance.now();
      const oldRoads = roadsGroupRef.current;
      if (oldRoads) {
        scene.remove(oldRoads);
        disposeSceneObject(oldRoads);
      }
      const newRoads = buildRoadGroup(state.importedScene?.roadPaths);
      newRoads.visible = showRoads;
      scene.add(newRoads);
      roadsGroupRef.current = newRoads;
      console.log(`[perf mesh] roads: ${(performance.now() - tRoads).toFixed(0)}ms`);

      // 6. Rebuild landscape group (parks, water, trees) — empty for non-imports.
      //    Each layer is its own subgroup so the layer panel can toggle them
      //    independently. The parent ref still owns disposal + export.
      const tLandscape = performance.now();
      const oldLandscape = landscapeGroupRef.current;
      if (oldLandscape) {
        scene.remove(oldLandscape);
        disposeSceneObject(oldLandscape);
      }
      const landscapeGroups = buildLandscapeGroup(
        state.importedScene!.landscape ?? [],
        state.importedScene!.trees ?? [],
        { width: worldWidth, height: worldHeight },
        landscapeWaterCarvings,
        isFlat,
      );
      landscapeGroups.trees.visible = showTrees;
      landscapeGroups.parks.visible = showParks;
      landscapeGroups.plazas.visible = showPlazas;
      landscapeGroups.water.visible = showWater;
      scene.add(landscapeGroups.root);
      landscapeGroupRef.current = landscapeGroups.root;
      treesGroupRef.current = landscapeGroups.trees;
      parksGroupRef.current = landscapeGroups.parks;
      plazasGroupRef.current = landscapeGroups.plazas;
      waterGroupRef.current = landscapeGroups.water;
      console.log(`[perf mesh] landscape: ${(performance.now() - tLandscape).toFixed(0)}ms`);

      // 6b. Rebuild walls + monuments groups gated by the Walls / Monuments
      //     toggles. Both arrays default to `[]` in the orchestrator when
      //     the toggle is OFF, so the build helpers return empty groups —
      //     no acquireMaterial, no scene noise. ADR-038: walls and monuments
      //     own their visibility flags; pre-ADR-038 they piggybacked on
      //     `showBuildings`.
      const tWalls = performance.now();
      const oldWalls = wallsGroupRef.current;
      if (oldWalls) {
        scene.remove(oldWalls);
        disposeWallGroup(oldWalls);
        wallsGroupRef.current = null;
      }
      const wallsArr = state.importedScene!.walls ?? [];
      if (wallsArr.length > 0) {
        const newWalls = buildWallGroup(wallsArr);
        newWalls.visible = showWalls;
        scene.add(newWalls);
        wallsGroupRef.current = newWalls;
      }
      console.log(`[perf mesh] walls: ${(performance.now() - tWalls).toFixed(0)}ms (${wallsArr.length} segments)`);

      const tMonuments = performance.now();
      const oldMonuments = monumentsGroupRef.current;
      if (oldMonuments) {
        scene.remove(oldMonuments);
        disposeMonumentGroup(oldMonuments);
        monumentsGroupRef.current = null;
      }
      const monumentsArr = state.importedScene!.monuments ?? [];
      if (monumentsArr.length > 0) {
        const newMonuments = buildMonumentGroup(monumentsArr);
        newMonuments.visible = showMonuments;
        scene.add(newMonuments);
        monumentsGroupRef.current = newMonuments;
      }
      console.log(`[perf mesh] monuments: ${(performance.now() - tMonuments).toFixed(0)}ms (${monumentsArr.length} markers)`);

      console.log(`[perf mesh] import effect total: ${(performance.now() - tEffect).toFixed(0)}ms`);

      // 7. Recenter the camera at the new world centre, scale zoom limits
      const longest = Math.max(worldWidth, worldHeight);
      if (controlsRef.current) {
        // Distance ~longest dim gives a comfortable framing for any bbox.
        const dist = Math.max(40, longest);
        controlsRef.current.setDistLimits(20, Math.max(180, longest * 4));
        controlsRef.current.setPanSpeed(Math.max(0.15, longest / 600));
        controlsRef.current.recenter(
          new THREE.Vector3(worldWidth / 2, 0, worldHeight / 2),
          dist,
        );
      }

      // 8. Scale fog + camera far plane to the new world. The original 150/300
      //    fog and 500 m far plane were tuned for the procedural 100 m world;
      //    on metric imports the camera is allowed out to longest*4, easily
      //    putting the model in the fog ramp. longest*5 keeps fog as a horizon
      //    fade; longest*8 keeps the far plane beyond setDistLimits + diagonal.
      if (scene.fog instanceof THREE.Fog) {
        scene.fog.near = Math.max(150, longest * 1.5);
        scene.fog.far = Math.max(300, longest * 5);
      }
      if (cameraRef.current) {
        cameraRef.current.far = Math.max(500, longest * 8);
        cameraRef.current.updateProjectionMatrix();
      }

      // 9. Anchor sun orbit + shadow frustum to the new scene bounds. Both read
      //    getTerrainBounds() set in step 1, so this must run after. updateSun
      //    re-orbits around the bbox centre with a radius that scales to the
      //    longest dim; updateShadowFrustum sizes the orthographic projection so
      //    corner shadows are not clipped on imports > 100 m.
      if (dirLightRef.current) {
        updateShadowFrustum(dirLightRef.current);
        updateSun(dirLightRef.current, lightAngle, lightElevation);
      }
    })();

    return () => {
      cancelled = true;
      abortController.abort();
      onTerrainPhase?.(null);
      resetHeightFn();
    };
  // showContours / showRoads / showTerrain / showTrees / showParks /
  // showWater / lightAngle / lightElevation / onTerrainPhase are
  // intentionally omitted — visibility and slider changes are handled by
  // their own effects, and the phase callback identity is stable enough
  // that re-running the import effect on its change would be wrong.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.importedScene]);

  useEffect(() => {
    const generic = buildingsGroupRef.current;
    const landmarks = landmarksGroupRef.current;
    const towers = towerBuildingsGroupRef.current;
    if (!generic || !landmarks || !towers) return;
    const tRebuild = performance.now();
    // ADR-038: partition by Building.kind into the three sibling parents.
    // Buildings without a `kind` (Draw-tool-created) route to the generic
    // bucket. The split happens at this orchestration boundary so
    // buildBuildingGroup itself stays unchanged.
    const genericBuildings = state.buildings.filter(
      (b) => !isLandmarkKind(b.kind) && !isTowerKind(b.kind),
    );
    const landmarkBuildings = state.buildings.filter((b) =>
      isLandmarkKind(b.kind),
    );
    const towerBuildings = state.buildings.filter((b) =>
      isTowerKind(b.kind),
    );
    rebuildBuildingsGroup(generic, genericBuildings);
    rebuildBuildingsGroup(landmarks, landmarkBuildings);
    rebuildBuildingsGroup(towers, towerBuildings);
    console.log(
      `[perf buildings] rebuild ${state.buildings.length} buildings (${genericBuildings.length} generic / ${landmarkBuildings.length} landmark / ${towerBuildings.length} tower): ${(performance.now() - tRebuild).toFixed(0)}ms`,
    );
    // Re-assert each parent's visibility — children rebuild but `.visible`
    // sticks across rebuilds; this is defensive against future flows that
    // might reset it.
    generic.visible = showBuildings;
    landmarks.visible = showLandmarks;
    towers.visible = showMonuments;
    applySelectionHighlight([generic, landmarks, towers], state.selectedId);
  }, [
    state.buildings,
    showBuildings,
    showLandmarks,
    showMonuments,
    state.selectedId,
  ]);

  useEffect(() => {
    const generic = buildingsGroupRef.current;
    const landmarks = landmarksGroupRef.current;
    const towers = towerBuildingsGroupRef.current;
    if (!generic || !landmarks || !towers) return;
    applySelectionHighlight([generic, landmarks, towers], state.selectedId);
  }, [state.selectedId]);

  // Section cut — wires `section` prop to the renderer's global clipping
  // plane (ADR-024). Three states:
  //   1. section === null              → tool inactive: clear clipping, hide ghost
  //   2. section.hideBack === true     → real cut: install plane, hide ghost
  //   3. section.hideBack === false    → preview: clear clipping, show ghost
  //
  // No side-flip logic here: every scene material is created `side =
  // DoubleSide` + `shadowSide = BackSide` from the start, so the cut
  // shows filled interior walls without runtime mutation. The
  // "Show cut hatch" toggle in SectionPanel is a UI placeholder for a
  // future SketchUp-style cap renderer (real flat caps with hatch lines).
  useEffect(() => {
    const renderer = rendererRef.current;
    const ghost = sectionGhostRef.current;
    if (!renderer || !ghost) return;

    if (section === null) {
      renderer.clippingPlanes = [];
      ghost.visible = false;
      return;
    }

    const plane = sectionPlaneRef.current;
    buildSectionPlane(section, plane);

    if (section.hideBack) {
      renderer.clippingPlanes = [plane];
      ghost.visible = false;
    } else {
      renderer.clippingPlanes = [];
      // Position + orient the ghost to coincide with the section plane.
      // PlaneGeometry's natural normal is +Z; rotate it to match plane.normal.
      // Scale it to comfortably cover the active world (procedural 100m or
      // imported bbox) plus headroom for tilt.
      plane.coplanarPoint(ghost.position);
      ghost.quaternion.setFromUnitVectors(GHOST_BASE_NORMAL, plane.normal);
      const { width, height } = getTerrainBounds();
      const span = Math.max(width, height) * 2;
      ghost.scale.set(span, span, 1);
      ghost.visible = true;
    }
  }, [section]);

  useEffect(() => {
    if (!controlsRef.current) return;
    const cursor = state.mode === "draw" || state.mode === "measure" ? "crosshair" : "grab";
    controlsRef.current.setCursor(cursor);
  }, [state.mode]);

  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;
    if (state.mode !== "draw" || state.drawPoints.length === 0) {
      clearPreview(scene, previewLineRef);
    }
  }, [state.mode, state.drawPoints]);

  // Publish a wrapped camera handle to the parent (Phase 3 Step 11+).
  // Gated on `ready` so the refs are populated before we wrap. The handle
  // binds `frameAll` to this TopoModel's scene root, keeping callers free of
  // THREE imports. On unmount, emit `null` so the parent can clear its mirror.
  useEffect(() => {
    if (!ready) return;
    const controls = controlsRef.current;
    const scene = sceneRef.current;
    if (!controls || !scene || !onControlsReady) return;
    const handle: WorkspaceCameraHandle = {
      setProjection: (kind) => controls.setProjection(kind),
      animateToView: (view) => controls.animateToView(view),
      frameAll: () => controls.frameAll(scene),
    };
    onControlsReady(handle);
    return () => onControlsReady(null);
  }, [ready, onControlsReady]);

  // Publish a scene-export handle to the parent (Phase 4). Same gating shape
  // as the camera handle — wait until the scene refs are populated, then wrap
  // them in a closure so the consumer never touches THREE.* directly. The
  // refs are React refs so each invocation reads the current values; an
  // export after a building is added or deleted picks up the new state.
  useEffect(() => {
    if (!ready) return;
    if (!onSceneReady) return;
    // ADR-038: walls + monuments + landmarks + plazas now go through the
    // export pipeline as first-class groups, closing a pre-existing gap
    // where wall + monument geometry never reached OBJ/DAE output.
    const sceneRefs = () => ({
      buildingsGroup: buildingsGroupRef.current,
      landmarksGroup: landmarksGroupRef.current,
      towerBuildingsGroup: towerBuildingsGroupRef.current,
      wallsGroup: wallsGroupRef.current,
      monumentsGroup: monumentsGroupRef.current,
      terrainMesh: terrainMeshRef.current,
      roadsGroup: roadsGroupRef.current,
      landscapeGroup: landscapeGroupRef.current,
      plazasGroup: plazasGroupRef.current,
    });
    const handle: SceneExportHandle = {
      exportToObj: (opts) => exportSceneToObj(sceneRefs(), opts),
      exportToDae: (opts) => exportSceneToDae(sceneRefs(), opts),
    };
    onSceneReady(handle);
    return () => onSceneReady(null);
  }, [ready, onSceneReady]);

  // Drive the dev compass overlay's rotation directly from the camera's
  // world-direction. World convention is +Z=south / -Z=north (ADR-033), so
  // heading is CW from -Z: 0=N, 90=E, 180=S, 270=W. We rotate the inner
  // ring by `-heading` so the cardinal label matching the camera-forward
  // direction climbs to the top of the compass. Direct DOM write avoids
  // per-frame React re-renders.
  useEffect(() => {
    if (!ready) return;
    const fwd = new THREE.Vector3();
    let rafId = 0;
    const tick = () => {
      const cam = cameraRef.current;
      const rotor = compassRotorRef.current;
      if (cam && rotor) {
        cam.getWorldDirection(fwd);
        const headingDeg = (Math.atan2(fwd.x, -fwd.z) * 180) / Math.PI;
        rotor.style.transform = `rotate(${-headingDeg}deg)`;
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [ready]);

  return (
    <div className="absolute inset-0">
      <div ref={mountRef} className="w-full h-full" />

      {/* Scale bar */}
      <div className="absolute bottom-4 left-4 bg-panel/80 backdrop-blur-[8px] rounded-md px-[14px] py-2 border border-stroke">
        <div className="flex items-center gap-2">
          <div className="w-[60px] h-[2px] bg-hi relative">
            <div className="absolute left-0 top-[-3px] w-px h-2 bg-hi" />
            <div className="absolute right-0 top-[-3px] w-px h-2 bg-hi" />
          </div>
          <span className="text-[9px] text-dim font-mono">~10m</span>
        </div>
      </div>

      {/* Dev compass overlay — stays until a finalised compass design lands.
          Bottom-right (top-right is taken by ViewportControls).
          Rotor element is mutated directly per-frame by the rAF effect above. */}
      <div className="absolute bottom-4 right-4 w-[88px] h-[88px] bg-panel/80 backdrop-blur-[8px] rounded-full border border-stroke flex items-center justify-center select-none pointer-events-none">
        {/* Fixed top-of-ring marker — points to the camera-forward direction. */}
        <span className="absolute top-1 left-1/2 -translate-x-1/2 text-warm text-[10px] leading-none">▲</span>
        {/* Rotating ring with cardinals (N highlighted) + ordinals. */}
        <div ref={compassRotorRef} className="relative w-full h-full">
          <span className="absolute top-1.5 left-1/2 -translate-x-1/2 text-[11px] font-mono font-bold text-warm">N</span>
          <span className="absolute right-1.5 top-1/2 -translate-y-1/2 text-[11px] font-mono font-bold text-hi">E</span>
          <span className="absolute bottom-1.5 left-1/2 -translate-x-1/2 text-[11px] font-mono font-bold text-hi">S</span>
          <span className="absolute left-1.5 top-1/2 -translate-y-1/2 text-[11px] font-mono font-bold text-hi">W</span>
          <span className="absolute top-[14%] right-[14%] text-[8px] font-mono text-dim">NE</span>
          <span className="absolute bottom-[14%] right-[14%] text-[8px] font-mono text-dim">SE</span>
          <span className="absolute bottom-[14%] left-[14%] text-[8px] font-mono text-dim">SW</span>
          <span className="absolute top-[14%] left-[14%] text-[8px] font-mono text-dim">NW</span>
        </div>
      </div>

      {state.importedScene !== null && state.buildings.length === 0 && state.mode === "idle" && (
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 text-dim font-mono text-xs tracking-[2px] pointer-events-none text-center">
          NO BUILDINGS
          <br />
          <span className="text-[10px]">Use Draw to add one</span>
        </div>
      )}

      {!ready && (
        <div className="absolute inset-0 flex items-center justify-center bg-bg z-10">
          <div className="text-dim font-mono text-xs tracking-[2px]">LOADING SCENE...</div>
        </div>
      )}
    </div>
  );
}
