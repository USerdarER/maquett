import * as THREE from "three";
import { getTerrainBounds } from "./terrain";

// Procedural-mode defaults sized for the 100 m world. createLights() seeds
// the shadow camera with these; updateShadowFrustum re-derives from
// getTerrainBounds() on import.
const DEFAULT_FRUSTUM_HALF = 80;
const DEFAULT_SHADOW_FAR = 200;
const DEFAULT_ORBIT_RADIUS = 80;

export type Lights = {
  ambient: THREE.AmbientLight;
  dirLight: THREE.DirectionalLight;
  fillLight: THREE.DirectionalLight;
};

export function createLights(): Lights {
  const ambient = new THREE.AmbientLight(0xffffff, 0.45);

  const dirLight = new THREE.DirectionalLight(0xfff5e8, 1.6);
  dirLight.castShadow = true;
  dirLight.shadow.mapSize.width = 2048;
  dirLight.shadow.mapSize.height = 2048;
  dirLight.shadow.camera.left = -DEFAULT_FRUSTUM_HALF;
  dirLight.shadow.camera.right = DEFAULT_FRUSTUM_HALF;
  dirLight.shadow.camera.top = DEFAULT_FRUSTUM_HALF;
  dirLight.shadow.camera.bottom = -DEFAULT_FRUSTUM_HALF;
  dirLight.shadow.camera.near = 1;
  dirLight.shadow.camera.far = DEFAULT_SHADOW_FAR;
  dirLight.shadow.bias = -0.001;

  const fillLight = new THREE.DirectionalLight(0xc8d8f0, 0.3);
  fillLight.position.set(-40, 20, -30);

  return { ambient, dirLight, fillLight };
}

// Orbit the sun around the active scene centre (from getTerrainBounds) and aim
// it at that centre. On imports the orbit re-anchors so azimuth/elevation feel
// on-axis and the shadow ray runs through the bbox centre rather than the
// procedural (50, 50).
export function updateSun(
  light: THREE.DirectionalLight,
  azimuthDeg: number,
  elevationDeg: number,
): void {
  const { width, height } = getTerrainBounds();
  const cx = width / 2;
  const cz = height / 2;
  const longest = Math.max(width, height);
  // Floor at the procedural radius so default mode is identical; scale up on
  // imports so the sun stays well outside the bbox.
  const r = Math.max(DEFAULT_ORBIT_RADIUS, longest * 0.8);
  const az = (azimuthDeg * Math.PI) / 180;
  const el = (elevationDeg * Math.PI) / 180;
  light.position.set(
    cx + r * Math.cos(el) * Math.sin(az),
    r * Math.sin(el),
    cz + r * Math.cos(el) * Math.cos(az),
  );
  light.target.position.set(cx, 0, cz);
  // target is not parented to the scene graph, so its world matrix has to be
  // refreshed manually for three.js to read the updated lookAt at shadow time.
  light.target.updateMatrixWorld();
}

// Resize the shadow-camera frustum to the active scene bounds. Half-extent is
// the world half-diagonal — the worst case for projecting the ground rectangle
// onto the shadow plane regardless of sun azimuth — so corner shadows survive
// on big-bbox imports. Far plane scales with the longest dim to wrap the
// orbiting sun.
export function updateShadowFrustum(light: THREE.DirectionalLight): void {
  const { width, height } = getTerrainBounds();
  const half = Math.max(DEFAULT_FRUSTUM_HALF, 0.5 * Math.hypot(width, height));
  light.shadow.camera.left = -half;
  light.shadow.camera.right = half;
  light.shadow.camera.top = half;
  light.shadow.camera.bottom = -half;
  const longest = Math.max(width, height);
  light.shadow.camera.far = Math.max(DEFAULT_SHADOW_FAR, longest * 2);
  light.shadow.camera.updateProjectionMatrix();
}
