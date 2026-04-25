import type { MutableRefObject } from "react";
import * as THREE from "three";
import { theme } from "../theme";
import type { Vec3 } from "./useEditState";

const raycaster = new THREE.Raycaster();
const ndc = new THREE.Vector2();

const MARKER_RADIUS = 0.4; // metres
const SURFACE_OFFSET = 0.1; // metres — lift line above terrain so it doesn't z-fight

/**
 * Raycast against an arbitrary set of pickable objects (typically
 * `[terrainMesh, buildingsGroup]`) and return the first hit as a 3D world
 * point. Recurses into groups so building meshes inside `buildingsGroup` are
 * pickable. Returns null when the ray misses every pickable surface (e.g.
 * the user clicked the sky).
 */
export function pickPoint3D(
  event: MouseEvent,
  domEl: HTMLElement,
  camera: THREE.Camera,
  pickables: THREE.Object3D[],
): Vec3 | null {
  const rect = domEl.getBoundingClientRect();
  ndc.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
  ndc.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(ndc, camera);
  const hits = raycaster.intersectObjects(pickables, true);
  if (hits.length === 0) return null;
  const p = hits[0].point;
  return [p.x, p.y, p.z];
}

/**
 * Build a measure-tool overlay group: optional line between the two points,
 * plus a small sphere at each placed endpoint. `p2 === null` means the user
 * has placed the start but not yet committed the end — only the start sphere
 * renders. The line/spheres sit `SURFACE_OFFSET` above their picked points to
 * avoid z-fighting with terrain or building faces.
 */
export function buildMeasureGroup(p1: Vec3, p2: Vec3 | null): THREE.Group {
  const group = new THREE.Group();
  const colour = theme.buildingSelected;
  const sphereGeo = new THREE.SphereGeometry(MARKER_RADIUS, 12, 8);
  const sphereMat = new THREE.MeshBasicMaterial({ color: colour });

  const startMarker = new THREE.Mesh(sphereGeo, sphereMat);
  startMarker.position.set(p1[0], p1[1] + SURFACE_OFFSET, p1[2]);
  group.add(startMarker);

  if (p2) {
    const endMarker = new THREE.Mesh(sphereGeo, sphereMat);
    endMarker.position.set(p2[0], p2[1] + SURFACE_OFFSET, p2[2]);
    group.add(endMarker);

    const lineGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(p1[0], p1[1] + SURFACE_OFFSET, p1[2]),
      new THREE.Vector3(p2[0], p2[1] + SURFACE_OFFSET, p2[2]),
    ]);
    const lineMat = new THREE.LineBasicMaterial({ color: colour });
    group.add(new THREE.Line(lineGeo, lineMat));
  }
  return group;
}

/**
 * Remove the measure-tool overlay group from the scene and dispose every
 * geometry / material it owns. Idempotent: calling on an already-cleared ref
 * is a no-op.
 */
export function clearMeasureGroup(
  scene: THREE.Scene,
  ref: MutableRefObject<THREE.Group | null>,
): void {
  const group = ref.current;
  if (!group) return;
  scene.remove(group);
  group.traverse((obj) => {
    if (obj instanceof THREE.Mesh || obj instanceof THREE.Line) {
      obj.geometry.dispose();
      const m = obj.material;
      if (Array.isArray(m)) m.forEach((mm) => mm.dispose());
      else m.dispose();
    }
  });
  ref.current = null;
}

/**
 * Format a distance in metres as the user-facing string. Always metres,
 * always two decimals, always a comma decimal separator (per the spec):
 *   4.234   → "4,23 m"
 *   0.05    → "0,05 m"
 *   1234.5  → "1234,50 m"
 */
export function formatDistance(metres: number): string {
  return `${metres.toFixed(2).replace(".", ",")} m`;
}

/**
 * Compute the 3D Euclidean (slant) distance between two world points in
 * metres. Slant rather than plan-XZ because both points are picked off real
 * 3D surfaces — the Y comes free from the raycast hit and is the truthful
 * answer for what the user actually clicked.
 */
export function distanceBetween(p1: Vec3, p2: Vec3): number {
  return Math.hypot(p2[0] - p1[0], p2[1] - p1[1], p2[2] - p1[2]);
}
