import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { theme } from "../theme";
import { buildBasePlatform, buildContourGroup, buildTerrainMesh, getHeight } from "./terrain";
import { buildRoadGroup } from "./roads";
import { rebuildBuildingsGroup } from "./buildings";
import { makeHeightSampler } from "../import/terrainClient";
import { createLights, updateSun } from "./lighting";
import { attachCameraControls, type CameraControlsHandle, type CameraRefs } from "./cameraControls";
import { useEditState } from "../editing/useEditState";
import { applySelectionHighlight } from "../editing/selection";
import { clearPreview } from "../editing/drawMode";
import { useSceneInteraction, type SceneInteractionRefs } from "../editing/useSceneInteraction";
import { DrawHint } from "../ui/DrawHint";

type Props = {
  showBuildings: boolean;
  showRoads: boolean;
  showContours: boolean;
  lightAngle: number;
  lightElevation: number;
};

export function TopoModel({
  showBuildings,
  showRoads,
  showContours,
  lightAngle,
  lightElevation,
}: Props) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const canvasRef = useRef<HTMLElement | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const dirLightRef = useRef<THREE.DirectionalLight | null>(null);
  const buildingsGroupRef = useRef<THREE.Group | null>(null);
  const roadsGroupRef = useRef<THREE.Group | null>(null);
  const contoursGroupRef = useRef<THREE.Group | null>(null);
  const terrainMeshRef = useRef<THREE.Mesh | null>(null);
  const previewLineRef = useRef<THREE.Line | null>(null);
  const controlsRef = useRef<CameraControlsHandle | null>(null);
  const frameRef = useRef<number | null>(null);
  const heightFnRef = useRef<(x: number, z: number) => number>(getHeight);

  const { state, dispatch } = useEditState();

  const [ready, setReady] = useState(false);

  const interactionRefs = useMemo<SceneInteractionRefs>(
    () => ({
      domElement: canvasRef,
      camera: cameraRef,
      scene: sceneRef,
      buildingsGroup: buildingsGroupRef,
      terrainMesh: terrainMeshRef,
      previewLine: previewLineRef,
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
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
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

    const { ambient, dirLight, fillLight } = createLights();
    scene.add(ambient);
    scene.add(dirLight);
    scene.add(fillLight);
    dirLightRef.current = dirLight;

    scene.add(buildBasePlatform());

    const terrain = buildTerrainMesh();
    scene.add(terrain);
    terrainMeshRef.current = terrain;

    const contours = buildContourGroup();
    scene.add(contours);
    contoursGroupRef.current = contours;

    const roads = buildRoadGroup();
    scene.add(roads);
    roadsGroupRef.current = roads;

    const buildings = new THREE.Group();
    scene.add(buildings);
    buildingsGroupRef.current = buildings;

    const camRefs: CameraRefs = {
      theta: Math.PI / 5,
      phi: Math.PI / 5.5,
      dist: 90,
      target: new THREE.Vector3(50, 0, 50),
    };
    const controls = attachCameraControls(renderer.domElement, camera, camRefs);
    controls.updateCamera();
    controlsRef.current = controls;

    updateSun(dirLight, 45, 55);
    setReady(true);

    const animate = () => {
      frameRef.current = requestAnimationFrame(animate);
      renderer.render(scene, camera);
    };
    animate();

    const onResize = () => {
      const nw = mount.clientWidth;
      const nh = mount.clientHeight;
      camera.aspect = nw / nh;
      camera.updateProjectionMatrix();
      renderer.setSize(nw, nh);
    };
    window.addEventListener("resize", onResize);

    return () => {
      if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
      controls.dispose();
      window.removeEventListener("resize", onResize);
      clearPreview(scene, previewLineRef);
      if (buildingsGroupRef.current) {
        rebuildBuildingsGroup(buildingsGroupRef.current, []);
      }
      renderer.dispose();
      if (mount.contains(renderer.domElement)) mount.removeChild(renderer.domElement);
      canvasRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (buildingsGroupRef.current) buildingsGroupRef.current.visible = showBuildings;
  }, [showBuildings]);

  useEffect(() => {
    if (roadsGroupRef.current) roadsGroupRef.current.visible = showRoads;
  }, [showRoads]);

  useEffect(() => {
    if (contoursGroupRef.current) contoursGroupRef.current.visible = showContours;
  }, [showContours]);

  useEffect(() => {
    if (dirLightRef.current) updateSun(dirLightRef.current, lightAngle, lightElevation);
  }, [lightAngle, lightElevation]);

  // Rebuild terrain, contours, and roads when imported data changes
  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;

    const heightFn = state.importedTerrain
      ? makeHeightSampler(state.importedTerrain)
      : getHeight;
    heightFnRef.current = heightFn;

    if (terrainMeshRef.current) {
      scene.remove(terrainMeshRef.current);
      terrainMeshRef.current.geometry.dispose();
      (terrainMeshRef.current.material as THREE.Material).dispose();
    }
    const terrain = buildTerrainMesh(heightFn);
    scene.add(terrain);
    terrainMeshRef.current = terrain;

    if (contoursGroupRef.current) {
      scene.remove(contoursGroupRef.current);
      contoursGroupRef.current.traverse((obj) => {
        if (obj instanceof THREE.Line) obj.geometry.dispose();
      });
    }
    const contours = buildContourGroup(heightFn);
    scene.add(contours);
    contoursGroupRef.current = contours;
    contours.visible = showContours;

    if (roadsGroupRef.current) {
      scene.remove(roadsGroupRef.current);
      roadsGroupRef.current.traverse((obj) => {
        if (obj instanceof THREE.Mesh) obj.geometry.dispose();
      });
    }
    const roads = buildRoadGroup(state.importedRoads ?? undefined, heightFn);
    scene.add(roads);
    roadsGroupRef.current = roads;
    roads.visible = showRoads;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.importedTerrain, state.importedRoads]);

  useEffect(() => {
    if (!buildingsGroupRef.current) return;
    rebuildBuildingsGroup(buildingsGroupRef.current, state.buildings, heightFnRef.current);
    buildingsGroupRef.current.visible = showBuildings;
    applySelectionHighlight(buildingsGroupRef.current, state.selectedId);
  }, [state.buildings, showBuildings, state.selectedId]);

  useEffect(() => {
    if (!buildingsGroupRef.current) return;
    applySelectionHighlight(buildingsGroupRef.current, state.selectedId);
  }, [state.selectedId]);

  useEffect(() => {
    if (!controlsRef.current) return;
    controlsRef.current.setCursor(state.mode === "draw" ? "crosshair" : "grab");
  }, [state.mode]);

  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;
    if (state.mode !== "draw" || state.drawPoints.length === 0) {
      clearPreview(scene, previewLineRef);
    }
  }, [state.mode, state.drawPoints]);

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

      {/* Compass */}
      <div className="absolute top-4 right-4 bg-panel/80 backdrop-blur-[8px] rounded-md px-3 py-[10px] border border-stroke flex flex-col items-center">
        <span className="text-[9px] text-warm font-mono font-bold">N</span>
        <span className="text-sm text-hi leading-none">↑</span>
      </div>

      {state.mode === "draw" && <DrawHint pointsPlaced={state.drawPoints.length} />}

      {state.buildings.length === 0 && state.mode === "idle" && (
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 text-dim font-mono text-xs tracking-[2px] pointer-events-none text-center">
          NO BUILDINGS
          <br />
          <span className="text-[10px]">Use Draw to add one</span>
        </div>
      )}

      {!ready && (
        <div className="absolute inset-0 flex items-center justify-center bg-bg z-10">
          <div className="text-dim font-mono text-xs tracking-[2px]">GENERATING TERRAIN...</div>
        </div>
      )}
    </div>
  );
}
