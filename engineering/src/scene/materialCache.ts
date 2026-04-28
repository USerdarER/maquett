import * as THREE from "three";
import { theme } from "../theme";

// Roles split across material kinds:
//   default / selected → MeshStandardMaterial (building shells)
//   edge               → LineBasicMaterial    (per-floor outline lines)
// Overloads on acquireMaterial preserve the precise return type at the call
// site, so consumers don't need to cast.
export type MatRole = "default" | "selected" | "edge";

type Entry = { material: THREE.Material; count: number };

const cache = new Map<MatRole, Entry>();

function create(role: MatRole): THREE.Material {
  switch (role) {
    case "default":
      return new THREE.MeshStandardMaterial({
        color: theme.building,
        roughness: 0.6,
        metalness: 0.0,
      });
    case "selected":
      return new THREE.MeshStandardMaterial({
        color: theme.buildingSelected,
        roughness: 0.5,
        metalness: 0.0,
      });
    case "edge":
      return new THREE.LineBasicMaterial({ color: theme.edge });
  }
}

export function acquireMaterial(role: "default" | "selected"): THREE.MeshStandardMaterial;
export function acquireMaterial(role: "edge"): THREE.LineBasicMaterial;
export function acquireMaterial(role: MatRole): THREE.Material;
export function acquireMaterial(role: MatRole): THREE.Material {
  const existing = cache.get(role);
  if (existing) {
    existing.count++;
    return existing.material;
  }
  const entry: Entry = { material: create(role), count: 1 };
  cache.set(role, entry);
  return entry.material;
}

export function releaseMaterial(role: MatRole): void {
  const entry = cache.get(role);
  if (!entry) return;
  entry.count--;
  if (entry.count <= 0) {
    entry.material.dispose();
    cache.delete(role);
  }
}

export function disposeAllMaterials(): void {
  for (const entry of cache.values()) entry.material.dispose();
  cache.clear();
}
