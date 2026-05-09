import * as THREE from "three";
import { getHeight } from "./terrain";
import { acquireMaterial, releaseMaterial, type MatRole } from "./materialCache";
import { polygonAreaXZ } from "./geometry";

export type RoofShape = "pyramidal" | "conical" | "dome" | "onion";

/**
 * Phase B (ADR-036) per-feature detail toggles. Discriminator that tags a
 * building with the OSM-derived "kind" so the renderer can pick a non-default
 * material role. Phase B uses the value only to switch between `"default"` and
 * the shared `"landmark"` material; Phase D may split per-kind tints.
 *
 * Set by `osmFeaturesToBuildings` when `detail.landmarks` or `detail.monuments`
 * is on; absent / `"generic"` for Draw-tool buildings, seed buildings, and any
 * non-landmark imported building.
 *
 *   "historic"   — historic=ruins/castle/church/monastery/archaeological_site
 *                  + any other historic=* without a more specific match
 *   "religious"  — building=mosque/church/cathedral/temple/synagogue/chapel/monastery
 *   "landmark"   — building=palace/castle, tourism=attraction
 *   "tower"      — way man_made=tower/obelisk/chimney (admitted by the
 *                  buildings converter only when detail.monuments is on)
 */
export type BuildingKind =
  | "generic"
  | "historic"
  | "religious"
  | "landmark"
  | "tower";

// `name` added for Phase 3 Step 7 (Selection panel; wired at Step 11 per ADR-019).
export type Building = {
  id: string;
  /**
   * User-set display name. When undefined, the UI falls back to
   * `Building #{i+1}` based on index in `state.buildings`. Optional so the
   * existing seed/import data stays unchanged. Wired by Step 7's
   * `SelectionPanel` via the `renameBuilding` reducer action; geometry code
   * does not read this field.
   */
  name?: string;
  x: number;
  z: number;
  w: number;
  d: number;
  floors: number;
  /**
   * Optional true polygon footprint in world XZ coordinates (absolute, not
   * relative to centroid). When present, the renderer extrudes this polygon
   * instead of a `w × d` box. `x`/`z`/`w`/`d` are still populated as the
   * axis-aligned bbox of the polygon — used by the Draw tool, by selection
   * raycast fallbacks, and by anything that wants a quick rectangular handle
   * on the building. Buildings authored by the Draw tool omit this field and
   * keep rendering as a box.
   */
  footprint?: Array<[number, number]>;
  /**
   * Vertical offset above the local terrain where this volume starts, in
   * metres. Used by Simple-3D-Buildings parts (e.g. a side dome that sits on
   * top of a 52 m drum). Defaults to 0 — the volume starts at terrain level.
   */
  baseY?: number;
  /**
   * Explicit extrusion height in metres. When set, takes precedence over
   * `floors * FLOOR_HEIGHT`. OSM `building:part` features always carry this;
   * parent buildings derive height from `floors`.
   */
  height?: number;
  /**
   * Optional roof cap geometry placed at the top of the wall section. Only
   * populated for parts today.
   */
  roofShape?: RoofShape;
  /**
   * Height of the roof cap in metres. Falls back to the OSM convention
   * (≈ inscribed radius for domes, smaller for pyramids) when absent.
   */
  roofHeight?: number;
  /**
   * Phase B (ADR-036): OSM-derived semantic kind. Drives the building's
   * non-selected material role — `"generic"` (or absent) → `"default"`;
   * anything else → `"landmark"`. Selection still wins via `applySelection
   * Highlight`, which restores this kind's material role on deselect.
   */
  kind?: BuildingKind;
};

const FLOOR_HEIGHT = 3.2;

/**
 * Build a roof-cap mesh sitting on top of a wall, given a resolved cap height.
 *
 *   - pyramidal → 4-sided cone (matches the OSM 4-sided pyramid convention)
 *   - conical   → many-sided cone (smooth)
 *   - dome      → top hemisphere
 *   - onion     → treated as dome for v1
 */
function buildRoofCap(
  shape: RoofShape,
  centerX: number,
  centerZ: number,
  topY: number,
  radius: number,
  capH: number,
  mat: THREE.Material,
): THREE.Mesh | null {
  if (radius <= 0 || capH <= 0) return null;
  const isCone = shape === "pyramidal" || shape === "conical";
  const isDome = shape === "dome" || shape === "onion";
  if (!isCone && !isDome) return null;

  let geo: THREE.BufferGeometry;
  if (isCone) {
    const sides = shape === "pyramidal" ? 4 : 16;
    geo = new THREE.ConeGeometry(radius, capH, sides);
    // Cone origin is mid-height; lift so the base sits at y=0.
    geo.translate(0, capH / 2, 0);
  } else {
    // Top hemisphere; base already at y=0. Vertical-scale to non-spherical caps.
    geo = new THREE.SphereGeometry(radius, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2);
    if (capH !== radius) geo.scale(1, capH / radius, 1);
  }
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(centerX, topY, centerZ);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * Resolve cap height (metres) given the part metrics. Mirrors the fallback
 * rules in `buildRoofCap` so the wall section can be sized to match — OSM's
 * `height` includes the roof, so wallH = totalH - capH.
 */
function resolveCapHeight(
  shape: RoofShape | undefined,
  radius: number,
  totalH: number,
  roofHeightHint: number | undefined,
): number {
  if (!shape || radius <= 0) return 0;
  if (roofHeightHint && roofHeightHint > 0) return Math.min(roofHeightHint, totalH * 0.9);
  if (shape === "dome" || shape === "onion") return Math.min(radius, totalH * 0.5);
  // pyramidal / conical
  return Math.min(2 * radius, totalH * 0.25);
}

export function buildBuildingGroup(b: Building): THREE.Group {
  const group = new THREE.Group();
  group.userData.buildingId = b.id;
  // Phase B (ADR-036): non-generic kinds tint via the shared "landmark" role.
  // `restRole` lets `applySelectionHighlight` revert to the kind-correct role
  // on deselect instead of always snapping to "default".
  const restRole: MatRole =
    b.kind && b.kind !== "generic" ? "landmark" : "default";
  group.userData.materialRole = restRole;
  group.userData.restRole = restRole;

  const totalH = b.height ?? b.floors * FLOOR_HEIGHT;
  const baseOffset = b.baseY ?? 0;
  const terrainY = getHeight(b.x, b.z);
  const wallBaseY = terrainY + baseOffset;
  const isPart = b.height !== undefined;

  const radius = b.footprint && b.footprint.length >= 3
    ? Math.sqrt(polygonAreaXZ(b.footprint) / Math.PI)
    : Math.min(b.w, b.d) / 2;
  const capH = resolveCapHeight(b.roofShape, radius, totalH, b.roofHeight);
  const wallH = Math.max(0.1, totalH - capH);
  const wallTopY = wallBaseY + wallH;

  const mat = acquireMaterial(restRole);
  // Edge material is shared via the cache (ADR-008 ref-count model). Acquired
  // unconditionally per group so disposal stays uniform; the cache holds one
  // instance regardless of how many buildings reference it.
  const edgeMat = acquireMaterial("edge");

  if (b.footprint && b.footprint.length >= 3) {
    // True polygon extrusion (imported OSM buildings).
    // Shape lives in 2D (XY); we feed it (worldX, -worldZ) so that after
    // rotateX(-π/2) the geometry's X stays X and the shape's Y maps to +Z.
    // Extrusion (originally +Z) then runs along +Y from wallBaseY.
    const shape = new THREE.Shape();
    shape.moveTo(b.footprint[0][0], -b.footprint[0][1]);
    for (let i = 1; i < b.footprint.length; i++) {
      shape.lineTo(b.footprint[i][0], -b.footprint[i][1]);
    }
    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: wallH,
      bevelEnabled: false,
    });
    geo.rotateX(-Math.PI / 2);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.y = wallBaseY;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData.buildingId = b.id;
    mesh.userData.role = "mainBox";
    group.add(mesh);

    if (b.roofShape && capH > 0) {
      const cap = buildRoofCap(
        b.roofShape,
        b.x,
        b.z,
        wallTopY,
        radius,
        capH,
        mat,
      );
      if (cap) {
        cap.userData.buildingId = b.id;
        cap.userData.role = "roof";
        group.add(cap);
      }
    }

    // Per-floor outlines only on parent-style buildings (legacy floors mode).
    // Parts (explicit metric height, often stacked with min_height) skip this
    // — striping a 64 m minaret with horizontal lines reads as Stripe tape.
    if (!isPart) {
      // Floor lines default hidden; applySelectionHighlight reveals them
      // for the selected building.
      for (let f = 1; f < b.floors; f++) {
        const fy = wallBaseY + f * FLOOR_HEIGHT;
        if (fy >= wallTopY) break;
        const pts: THREE.Vector3[] = b.footprint.map(
          ([x, z]) => new THREE.Vector3(x, fy, z),
        );
        pts.push(new THREE.Vector3(b.footprint[0][0], fy, b.footprint[0][1]));
        const lineGeo = new THREE.BufferGeometry().setFromPoints(pts);
        const line = new THREE.Line(lineGeo, edgeMat);
        line.userData.role = "floorLine";
        line.visible = false;
        group.add(line);
      }
    }
  } else {
    // Axis-aligned box (Draw tool + seed buildings).
    const box = new THREE.Mesh(new THREE.BoxGeometry(b.w, wallH, b.d), mat);
    box.position.set(b.x, wallBaseY + wallH / 2, b.z);
    box.castShadow = true;
    box.receiveShadow = true;
    box.userData.buildingId = b.id;
    box.userData.role = "mainBox";
    group.add(box);

    const roof = new THREE.Mesh(new THREE.BoxGeometry(b.w + 0.3, 0.2, b.d + 0.3), mat);
    roof.position.set(b.x, wallTopY + 0.1, b.z);
    roof.castShadow = true;
    roof.userData.buildingId = b.id;
    roof.userData.role = "roof";
    group.add(roof);

    if (!isPart) {
      for (let f = 1; f < b.floors; f++) {
        const fy = wallBaseY + f * FLOOR_HEIGHT;
        if (fy >= wallTopY) break;
        const hw = b.w / 2;
        const hd = b.d / 2;
        const pts = [
          new THREE.Vector3(b.x - hw, fy, b.z - hd),
          new THREE.Vector3(b.x + hw, fy, b.z - hd),
          new THREE.Vector3(b.x + hw, fy, b.z + hd),
          new THREE.Vector3(b.x - hw, fy, b.z + hd),
          new THREE.Vector3(b.x - hw, fy, b.z - hd),
        ];
        const lineGeo = new THREE.BufferGeometry().setFromPoints(pts);
        const line = new THREE.Line(lineGeo, edgeMat);
        line.userData.role = "floorLine";
        line.visible = false;
        group.add(line);
      }
    }
  }

  return group;
}

export function disposeBuildingGroup(group: THREE.Group): void {
  group.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.geometry.dispose();
    } else if (obj instanceof THREE.Line) {
      // Geometry is per-line; the material is the shared edge cache entry,
      // released below via releaseMaterial("edge"). Disposing it here would
      // break every other building that still references it.
      obj.geometry.dispose();
    }
  });
  const role = group.userData.materialRole as MatRole | undefined;
  if (role) releaseMaterial(role);
  releaseMaterial("edge");
}

export function rebuildBuildingsGroup(
  parent: THREE.Group,
  buildings: Building[],
): void {
  for (let i = parent.children.length - 1; i >= 0; i--) {
    const child = parent.children[i];
    parent.remove(child);
    if (child instanceof THREE.Group) disposeBuildingGroup(child);
  }
  for (const b of buildings) {
    parent.add(buildBuildingGroup(b));
  }
}
