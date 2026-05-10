import * as THREE from "three";
import { acquireMaterial, releaseMaterial } from "./materialCache";
import { getHeight } from "./terrain";
import type { MonumentMarker } from "../geo/types";

// Plinth: square box, ankle-high. The cone sits on top — a 4-sided pyramid
// reads as an obelisk at typical viewing distances and survives ortho top-
// down well (the four-side count is not an accident: a circular cone reads
// as a generic memorial; a 4-sided pyramid reads as a monument).
const PLINTH_W = 0.6;
const PLINTH_H = 0.5;
const CONE_R = 0.5;
const CONE_H = 2.0;
const CONE_SIDES = 4;

/**
 * Build a render group for monument markers — node-tagged
 * `historic=memorial|monument` and `man_made=obelisk` features always
 * fetched alongside building data. Way-tagged towers go through
 * `buildBuildingGroup` as ordinary buildings; this group is just for true
 * point features.
 *
 * Geometry per marker: a short square plinth (0.6 m wide, 0.5 m tall) with
 * a 4-sided cone (0.5 m radius, 2 m tall) on top. Total height ~2.5 m,
 * footprint 0.6 × 0.6 m. Both meshes share the cached `"default"` material
 * so they read identically to ordinary buildings — ADR-040 dropped the
 * warm-sandstone tint that landmarks used pre-merge.
 *
 * Y is sampled from `getHeight(x, z)` per marker so the plinth bottom sits
 * on the ground instead of hovering or sinking on sloped terrain.
 */
export function buildMonumentGroup(monuments: MonumentMarker[]): THREE.Group {
  const group = new THREE.Group();
  group.userData.kind = "monuments";
  if (monuments.length === 0) return group;

  const mat = acquireMaterial("default");

  for (const m of monuments) {
    const baseY = getHeight(m.x, m.z);

    const plinth = new THREE.Mesh(
      new THREE.BoxGeometry(PLINTH_W, PLINTH_H, PLINTH_W),
      mat,
    );
    plinth.position.set(m.x, baseY + PLINTH_H / 2, m.z);
    plinth.castShadow = true;
    plinth.receiveShadow = true;

    const cone = new THREE.Mesh(
      new THREE.ConeGeometry(CONE_R, CONE_H, CONE_SIDES),
      mat,
    );
    // Cone origin is mid-height, so the base sits at the plinth top when
    // y = plinth top + CONE_H/2.
    cone.position.set(m.x, baseY + PLINTH_H + CONE_H / 2, m.z);
    cone.castShadow = true;
    cone.receiveShadow = true;

    const markerGroup = new THREE.Group();
    markerGroup.userData.monumentId = m.id;
    markerGroup.userData.monumentKind = m.kind;
    if (m.name) markerGroup.userData.monumentName = m.name;
    markerGroup.add(plinth);
    markerGroup.add(cone);
    group.add(markerGroup);
  }

  return group;
}

/**
 * Dispose plinth + cone geometries and release the shared `"default"`
 * material once. The material is acquired once in `buildMonumentGroup`, so
 * we release it once here. `releaseMaterial` is a no-op when the role isn't
 * in the cache, so this is safe even if `buildMonumentGroup` short-circuited
 * on an empty array (no acquire, no release needed — the no-op handles it).
 */
export function disposeMonumentGroup(group: THREE.Group): void {
  group.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.geometry.dispose();
    }
  });
  releaseMaterial("default");
}
