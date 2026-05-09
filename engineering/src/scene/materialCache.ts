import * as THREE from "three";
import { theme } from "../theme";

// Roles split across material kinds:
//   default / selected / landmark / wall → MeshStandardMaterial (building shells, walls)
//   edge                                 → LineBasicMaterial    (per-floor outline lines)
// Overloads on acquireMaterial preserve the precise return type at the call
// site, so consumers don't need to cast.
//
// `landmark` / `wall` were added in Phase B (ADR-036) for the per-feature
// detail toggles. `landmark` is shared across every non-generic
// `Building.kind` (historic / religious / landmark / tower) plus the
// monuments group — one warm sandstone tint to read as "the user asked for
// these." Per-kind tints are deferred to Phase D.
//
// Plazas don't take a cache role: they live inside `landscape.ts`'s local
// material set so they can carry a polygonOffset bias that wins against
// terrain, matching the park/water pattern there. `theme.plazaSurface`
// holds their colour.
export type MatRole =
  | "default"
  | "selected"
  | "edge"
  | "landmark"
  | "wall";

type Entry = { material: THREE.Material; count: number };

const cache = new Map<MatRole, Entry>();

// Every scene material is created DoubleSide from the start so the section
// cut tool's clipping plane reveals filled interior walls (not hollow shells)
// without needing to mutate `.side` at runtime. Visually identical to
// FrontSide for normal viewing — the depth test discards the back face of
// any solid the camera sits outside of.
//
// shadowSide must be pinned to BackSide. The auto-resolution for DoubleSide
// is DoubleSide (see WebGLShadowMap.js shadowSide table), which writes the
// front face's own depth into the shadow map. Front fragments then
// shadow-test against their own recorded depth and self-shadow into a
// cardboard-stripe pattern. BackSide records the far side of solids; front
// fragments are always closer than the recorded depth and pass the test
// cleanly. ADR-024.
function create(role: MatRole): THREE.Material {
  switch (role) {
    case "default": {
      const m = new THREE.MeshStandardMaterial({
        color: theme.building,
        roughness: 0.6,
        metalness: 0.0,
      });
      m.side = THREE.DoubleSide;
      m.shadowSide = THREE.BackSide;
      return m;
    }
    case "selected": {
      const m = new THREE.MeshStandardMaterial({
        color: theme.buildingSelected,
        roughness: 0.5,
        metalness: 0.0,
      });
      m.side = THREE.DoubleSide;
      m.shadowSide = THREE.BackSide;
      return m;
    }
    case "edge":
      return new THREE.LineBasicMaterial({ color: theme.edge });
    case "landmark": {
      const m = new THREE.MeshStandardMaterial({
        color: theme.landmarkTint,
        roughness: 0.55,
        metalness: 0.0,
      });
      m.side = THREE.DoubleSide;
      m.shadowSide = THREE.BackSide;
      return m;
    }
    case "wall": {
      const m = new THREE.MeshStandardMaterial({
        color: theme.wallBase,
        roughness: 0.7,
        metalness: 0.0,
      });
      m.side = THREE.DoubleSide;
      m.shadowSide = THREE.BackSide;
      return m;
    }
  }
}

export function acquireMaterial(
  role: "default" | "selected" | "landmark" | "wall",
): THREE.MeshStandardMaterial;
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
