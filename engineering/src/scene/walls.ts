import * as THREE from "three";
import { acquireMaterial, releaseMaterial } from "./materialCache";
import { getHeight } from "./terrain";
import type { WallSegment } from "../geo/types";

/**
 * Build a render group for Phase B (ADR-036) wall segments — `barrier=wall|
 * city_wall|fence|retaining_wall` features pulled in by the Walls toggle.
 *
 * Geometry strategy: one `BoxGeometry(length, height, thickness)` per
 * consecutive node pair along each segment's `path`. The box is positioned
 * at the segment midpoint with `getHeight(midX, midZ)` for the bottom and
 * rotated around Y so its X axis aligns with the segment direction.
 *
 * Per-segment box is the simplest correct rendering: it produces a flat-base
 * wall that drapes only at midpoint heights, so very long sloping walls will
 * step rather than slope continuously. Phase C's terrain-hugging path will
 * replace this with a draped extrusion that samples per-vertex height. Per-
 * segment box is good enough to confirm walls are coming through at all and
 * to read structurally on screen — Topkapı outer walls and Theodosian wall
 * fragments look correct at typical city-block bbox sizes today.
 *
 * All segments share the cached `"wall"` material — one acquireMaterial
 * call regardless of segment count, so the ref-count reads as 1 on the
 * cache. Disposal releases that single ref.
 */
export function buildWallGroup(walls: WallSegment[]): THREE.Group {
  const group = new THREE.Group();
  group.userData.kind = "walls";
  if (walls.length === 0) return group;

  const mat = acquireMaterial("wall");

  for (const wall of walls) {
    const segGroup = new THREE.Group();
    segGroup.userData.wallId = wall.id;
    segGroup.userData.wallKind = wall.kind;

    for (let i = 0; i < wall.path.length - 1; i++) {
      const [x1, z1] = wall.path[i];
      const [x2, z2] = wall.path[i + 1];
      const dx = x2 - x1;
      const dz = z2 - z1;
      const length = Math.hypot(dx, dz);
      if (length < 0.01) continue; // drop zero-length pairs (duplicate nodes)

      const midX = (x1 + x2) / 2;
      const midZ = (z1 + z2) / 2;
      const baseY = getHeight(midX, midZ);

      const box = new THREE.Mesh(
        new THREE.BoxGeometry(length, wall.height, wall.thickness),
        mat,
      );
      box.position.set(midX, baseY + wall.height / 2, midZ);
      // BoxGeometry's long axis is +X. Rotate around Y so it aligns with
      // the segment direction. Three's rotation-around-Y by ψ maps +X to
      // (cosψ, 0, -sinψ), so to map +X onto (dx, dz)/L we need
      // ψ = atan2(-dz, dx). Equivalent to -atan2(dz, dx).
      box.rotation.y = Math.atan2(-dz, dx);
      box.castShadow = true;
      box.receiveShadow = true;
      segGroup.add(box);
    }

    if (segGroup.children.length > 0) group.add(segGroup);
  }

  return group;
}

/**
 * Dispose every per-segment box geometry and release the shared `"wall"`
 * material exactly once. Mirrors `disposeBuildingGroup`'s ref-count contract:
 * the material is acquired once in `buildWallGroup`, so we release it once
 * here regardless of how many boxes were built.
 */
export function disposeWallGroup(group: THREE.Group): void {
  group.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.geometry.dispose();
    }
  });
  releaseMaterial("wall");
}
