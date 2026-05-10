import * as THREE from "three";
import { acquireMaterial, releaseMaterial, type MatRole } from "../scene/materialCache";

const raycaster = new THREE.Raycaster();
const ndc = new THREE.Vector2();

export function pickBuildingId(
  event: MouseEvent,
  domEl: HTMLElement,
  camera: THREE.Camera,
  buildingGroups: readonly THREE.Group[],
): string | null {
  const rect = domEl.getBoundingClientRect();
  ndc.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
  ndc.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(ndc, camera);
  // Buildings are split across several parent groups (generic, landmarks,
  // tower-kind) so visibility can be flipped per-layer. Raycast against all
  // of them in a single pass — the recursive flag walks each subtree.
  const hits = raycaster.intersectObjects(buildingGroups as unknown as THREE.Object3D[], true);
  for (const hit of hits) {
    let obj: THREE.Object3D | null = hit.object;
    while (obj) {
      if (obj.userData && typeof obj.userData.buildingId === "string") {
        return obj.userData.buildingId as string;
      }
      obj = obj.parent;
    }
  }
  return null;
}

/**
 * Apply all per-building visual state derived from `selectedId`:
 *  - shell/roof material role on `userData.role === "mainBox" | "roof"` meshes
 *  - visibility on `userData.role === "floorLine"` lines (selected only)
 *
 * The floor-line visibility loop runs BEFORE the material early-return on
 * purpose: when buildings rebuild but `selectedId` is unchanged, every fresh
 * group starts with `materialRole = restRole`, so the early-return would
 * otherwise skip the visibility update on a previously-selected, now-rebuilt
 * group. Keep this ordering.
 *
 * Phase B (ADR-036): the deselect target role is read from
 * `userData.restRole` rather than hard-coded to `"default"`, so kind-tagged
 * buildings (`landmark` material) revert to their kind tint instead of
 * collapsing to the generic white. Every building group is constructed via
 * `buildBuildingGroup` ([`scene/buildings.ts`](../scene/buildings.ts)),
 * which stamps `restRole` unconditionally — `"default"` for generic
 * buildings, `"landmark"` for kind-tagged ones. The `?? "default"` fallback
 * here is defensive: if a future scene module creates a building group
 * without going through that helper, the editor stays usable, but a
 * `console.warn` fires once per group at the deselect call site (see
 * ADR-037 §3) so the silent regression surfaces in dev / test.
 */
export function applySelectionHighlight(
  buildingGroups: readonly THREE.Group[],
  selectedId: string | null,
): void {
  for (const parent of buildingGroups) {
    for (const child of parent.children) {
      if (!(child instanceof THREE.Group)) continue;
      const id = child.userData.buildingId as string | undefined;
      const isSelected = id !== undefined && id === selectedId;

      for (const part of child.children) {
        if (part instanceof THREE.Line && part.userData.role === "floorLine") {
          part.visible = isSelected;
        }
      }

      const restRoleRaw = child.userData.restRole as MatRole | undefined;
      const restRole: MatRole = restRoleRaw ?? "default";
      const newRole: MatRole = isSelected ? "selected" : restRole;
      const oldRole = child.userData.materialRole as MatRole | undefined;
      if (oldRole === newRole) continue;

      // ADR-037 §3: a missing `restRole` on a deselect path means a building
      // group was constructed without going through `buildBuildingGroup` and
      // is about to silently fall back to `"default"` — masking any
      // kind-derived tint. Warn once per group so the regression doesn't
      // hide. The `?? "default"` above keeps the editor running.
      if (
        !isSelected &&
        restRoleRaw === undefined &&
        !child.userData.restRoleWarned
      ) {
        console.warn(
          `[selection] building group ${id ?? "(no id)"} is missing userData.restRole; deselect is falling back to "default" and may silently revert a kind-derived tint. Every building group must stamp userData.restRole at construction (see ADR-037 §3).`,
        );
        child.userData.restRoleWarned = true;
      }

      const newMat = acquireMaterial(newRole);
      if (oldRole) releaseMaterial(oldRole);
      child.userData.materialRole = newRole;

      for (const part of child.children) {
        if (
          part instanceof THREE.Mesh &&
          (part.userData.role === "mainBox" || part.userData.role === "roof")
        ) {
          part.material = newMat;
        }
      }
    }
  }
}
