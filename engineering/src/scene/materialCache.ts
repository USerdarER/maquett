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

// Every scene material is created DoubleSide from the start so the section
// cut tool's clipping plane reveals filled interior walls (not hollow shells)
// without needing to mutate `.side` at runtime. Visually identical to
// FrontSide for normal viewing — the depth test discards the back face of
// any solid the camera sits outside of. shadowSide is left at the default
// (null), which Three.js auto-resolves to BackSide for DoubleSide materials
// — recording the FAR side of solids in the shadow map keeps front faces
// reliably lit (no self-shadow acne). See ADR-024.
function create(role: MatRole): THREE.Material {
  switch (role) {
    case "default": {
      const m = new THREE.MeshStandardMaterial({
        color: theme.building,
        roughness: 0.6,
        metalness: 0.0,
      });
      m.side = THREE.DoubleSide;
      return m;
    }
    case "selected": {
      const m = new THREE.MeshStandardMaterial({
        color: theme.buildingSelected,
        roughness: 0.5,
        metalness: 0.0,
      });
      m.side = THREE.DoubleSide;
      return m;
    }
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
