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
  // 4096² depth texture (~64 MB). 2× linear shadow resolution over 2048² —
  // matters most on big imports where each texel covers >1 m of ground.
  dirLight.shadow.mapSize.width = 4096;
  dirLight.shadow.mapSize.height = 4096;
  dirLight.shadow.camera.left = -DEFAULT_FRUSTUM_HALF;
  dirLight.shadow.camera.right = DEFAULT_FRUSTUM_HALF;
  dirLight.shadow.camera.top = DEFAULT_FRUSTUM_HALF;
  dirLight.shadow.camera.bottom = -DEFAULT_FRUSTUM_HALF;
  dirLight.shadow.camera.near = 1;
  dirLight.shadow.camera.far = DEFAULT_SHADOW_FAR;
  // normalBias is in world units along the surface normal; scale-invariant,
  // so it stays correct from the 100 m procedural scene up to km-scale
  // imports. The previous NDC-space `bias` translated to ~0.1 m on default
  // and ~1.6 m on a 1.6 km bbox, causing peter-panning on tall buildings.
  dirLight.shadow.normalBias = 0.04;
  // Soft-edge blur for PCFShadowMap (renderer.shadowMap.type). Replaces the
  // deprecated PCFSoftShadowMap constant. With a 4096² map, radius ~3 reads
  // as a comparable soft edge.
  dirLight.shadow.radius = 3;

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
// on big-bbox imports. Near/far form a tight depth slab around the orbit
// radius (see updateSun): looser slack here would waste depth precision per
// texel and round-trip into peter-panning on big imports.
const BUILDING_CEILING = 100;

export function updateShadowFrustum(light: THREE.DirectionalLight): void {
  const { width, height } = getTerrainBounds();
  const diag = Math.hypot(width, height);
  const half = Math.max(DEFAULT_FRUSTUM_HALF, 0.5 * diag);
  light.shadow.camera.left = -half;
  light.shadow.camera.right = half;
  light.shadow.camera.top = half;
  light.shadow.camera.bottom = -half;

  const longest = Math.max(width, height);
  const r = Math.max(DEFAULT_ORBIT_RADIUS, longest * 0.8);
  light.shadow.camera.near = Math.max(1, r - 0.5 * diag - BUILDING_CEILING);
  light.shadow.camera.far = Math.max(
    DEFAULT_SHADOW_FAR,
    r + 0.5 * diag + BUILDING_CEILING,
  );
  light.shadow.camera.updateProjectionMatrix();
}
