import * as THREE from "three";
import { getHeight } from "./terrain";
import { acquireMaterial, releaseMaterial, type MatRole } from "./materialCache";
import { polygonAreaXZ } from "./geometry";

/**
 * Roof-cap shapes recognised by `buildRoofCap`. The original four (cone/dome
 * family) are radius-based and run on `building:part` in OSM imports plus
 * any explicitly-set parent. Phase C (ADR-036) adds five rectangular-bbox
 * shapes — `gabled` / `hipped` / `mansard` / `flat` / `skillion` — and
 * extends `osmFeaturesToBuildings` to populate the field on parent
 * buildings under `detail.roofShapes`.
 *
 * Bbox-based shapes use `b.w` × `b.d` for sizing and `b.roofDirection`
 * (degrees, 0 = ridge along world X) for ridge / slope orientation. On
 * non-rectangular footprints the cap may overhang or undercover the
 * actual outline by a metre or two — Phase D problem.
 */
export type RoofShape =
  | "pyramidal"
  | "conical"
  | "dome"
  | "onion"
  | "gabled"
  | "hipped"
  | "mansard"
  | "flat"
  | "skillion";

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

// ADR-038 layer routing. The "landmarks" layer covers historic, religious,
// and palace/castle/tourism kinds (those that arrive under the Landmarks
// import flag); "monuments" covers man_made=tower (those that arrive under
// the Monuments flag). Generic and Draw-tool-created buildings (`kind`
// undefined) fall through to the Buildings layer.
export type BuildingLayer = "buildings" | "landmarks" | "monuments";

// Single source of truth for the partition. `isLandmarkKind` and
// `isTowerKind` (kept for call-site ergonomics — both are read-only
// predicates the rebuild loop and the panel use) delegate to this. The
// `_exhaustive: never` line is the load-bearing part: adding a new
// `BuildingKind` literal without extending this switch fails
// `npm run type-check` at compile time, so a new kind cannot silently
// route to the generic bucket the way layerVisibility.test.ts's hand-
// maintained `ALL_KINDS` array would otherwise let it.
export function buildingKindLayer(
  kind: BuildingKind | undefined,
): BuildingLayer {
  if (kind === undefined) return "buildings";
  switch (kind) {
    case "generic":
      return "buildings";
    case "historic":
    case "religious":
    case "landmark":
      return "landmarks";
    case "tower":
      return "monuments";
    default: {
      const _exhaustive: never = kind;
      void _exhaustive;
      return "buildings";
    }
  }
}

export function isLandmarkKind(kind: BuildingKind | undefined): boolean {
  return buildingKindLayer(kind) === "landmarks";
}
export function isTowerKind(kind: BuildingKind | undefined): boolean {
  return buildingKindLayer(kind) === "monuments";
}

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
  /**
   * Phase C (ADR-036) courtyards: inner ring footprints in world XZ
   * (absolute, not relative to centroid). Each entry is an open ring
   * (last vertex != first), CCW or CW — `THREE.Shape.holes` accepts
   * either. Empty / missing for buildings without courtyards. Set by
   * `osmFeaturesToBuildings` from multipolygon `inner` members when
   * `detail.courtyards` is on.
   */
  holes?: Array<Array<[number, number]>>;
  /**
   * Phase C (ADR-036) terrain hug: when true, the polygon-extrusion
   * path samples `getHeight` per footprint+hole vertex and re-Ys the
   * resulting BufferGeometry. Walls slope to terrain at the bottom;
   * top stays flat at `max(bottoms) + wallH`. Floor lines are skipped
   * (anchoring horizontal slices on a sloped wall is gnarly). Ignored
   * for Draw-tool / seed buildings (no footprint). Set per-import by
   * `osmFeaturesToBuildings` when `detail.terrainHugging` is on.
   */
  terrainHug?: boolean;
  /**
   * Phase C (ADR-036) roof orientation: explicit ridge / slope direction
   * in degrees. 0 = ridge along world X, 90 = ridge along world Z. Read
   * from OSM `roof:direction`, falling back to `roof:orientation`
   * (`"along"` → 0, `"across"` → 90). Consumed by gabled / hipped /
   * mansard / skillion shapes; ignored for cone / dome / pyramidal /
   * onion / flat (rotational symmetry or no ridge).
   */
  roofDirection?: number;
};

const FLOOR_HEIGHT = 3.2;

/**
 * Pitched-roof cap (gabled / hipped / pyramidal-rectangular). Topologically
 * the three are one shape — only the ridge length differs:
 *   - ridgeFraction = 1.0 → gabled (ridge spans the full long axis)
 *   - 0 < ridgeFraction < 1 → hipped (short ridge, sloped end faces)
 *   - ridgeFraction = 0    → rectangular pyramid (ridge collapses to a point)
 * Returned mesh has its base at y=0 in local coordinates and footprint
 * dimensions (longLen × shortLen) along (X × Z) when `ridgeAlongX` is true,
 * else (Z × X) after a -90° rotation around Y.
 */
function buildPitchedRoofGeometry(
  longLen: number,
  shortLen: number,
  capH: number,
  ridgeAlongX: boolean,
  ridgeFraction: number,
): THREE.BufferGeometry {
  const w2 = longLen / 2;
  const d2 = shortLen / 2;
  const rh = (longLen * Math.max(0, Math.min(1, ridgeFraction))) / 2;
  // Vertices: 4 base corners + 2 ridge endpoints (collapsed to one point at
  // ridgeFraction=0 — pyramid case is degenerate but still produces valid
  // triangles since the duplicate ridge vertex creates two zero-area triangles
  // on the long-edge slopes that compute-vertex-normals tolerates).
  const positions = new Float32Array([
    -w2, 0, -d2, // 0 NW
     w2, 0, -d2, // 1 NE
     w2, 0,  d2, // 2 SE
    -w2, 0,  d2, // 3 SW
    -rh, capH, 0, // 4 ridge W
     rh, capH, 0, // 5 ridge E
  ]);
  // Indices wound for outward face normals — N slope faces -Z+up, S slope
  // faces +Z+up, W slope faces -X+up, E slope faces +X+up. Verified via
  // (B-A)×(D-A) cross-products.
  const indices = [
    // North slope (-Z): quad 4-5-1-0 → triangles
    4, 5, 1,
    4, 1, 0,
    // South slope (+Z): quad 5-4-3-2 → triangles
    5, 4, 3,
    5, 3, 2,
    // West slope/gable (-X): triangle 0-3-4
    0, 3, 4,
    // East slope/gable (+X): triangle 1-5-2
    1, 5, 2,
  ];
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  // For ridge along Z, rotate the canonical X-ridge layout -90° around Y.
  // Three's Y-rotation by -π/2 maps +X → +Z and +Z → -X, so the long axis
  // (originally X) becomes Z and the short axis (originally Z) becomes -X.
  // Bbox is preserved because we built it with longLen/shortLen mapped to
  // the right canonical axes.
  if (!ridgeAlongX) geo.rotateY(-Math.PI / 2);
  return geo;
}

// Skillion (mono-pitch) — single sloped quad with high edge at +X (canonical).
// Caller rotates around Y to align with `roofDirection`. The wall extrusion
// below the cap provides the vertical drop on the high side; we don't emit
// gable ends (so a side view shows the wall meeting the sloped roof cleanly
// instead of a thin vertical face at the cap).
function buildSkillionGeometry(
  w: number,
  d: number,
  capH: number,
): THREE.BufferGeometry {
  const w2 = w / 2;
  const d2 = d / 2;
  const positions = new Float32Array([
    -w2,    0, -d2, // 0 NW (low)
     w2, capH, -d2, // 1 NE (high)
     w2, capH,  d2, // 2 SE (high)
    -w2,    0,  d2, // 3 SW (low)
  ]);
  // Top quad with normal up + toward -X (since slope rises in +X direction).
  // CCW from outside: 0-3-2-1 → triangles 0-3-2, 0-2-1.
  const indices = [0, 3, 2, 0, 2, 1];
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

// Mansard — steep lower section with an inset flat top. v1 omits the
// optional shallow upper roof; the flat top reads as "mansard with platform"
// which is the most common form in OSM data. Inset fraction is fixed at
// 0.25 (75% steep ridge → flat top covers the inner 50% of the bbox).
function buildMansardGeometry(
  w: number,
  d: number,
  capH: number,
): THREE.BufferGeometry {
  const w2 = w / 2;
  const d2 = d / 2;
  const inset = 0.25;
  const iw = w * (0.5 - inset); // ridge half-width on X
  const id = d * (0.5 - inset); // ridge half-depth on Z
  const positions = new Float32Array([
    -w2,    0, -d2, // 0 base NW
     w2,    0, -d2, // 1 base NE
     w2,    0,  d2, // 2 base SE
    -w2,    0,  d2, // 3 base SW
    -iw, capH, -id, // 4 top NW
     iw, capH, -id, // 5 top NE
     iw, capH,  id, // 6 top SE
    -iw, capH,  id, // 7 top SW
  ]);
  const indices = [
    // N steep slope (-Z): quad 4-5-1-0
    4, 5, 1,
    4, 1, 0,
    // E steep slope (+X): quad 5-6-2-1
    5, 6, 2,
    5, 2, 1,
    // S steep slope (+Z): quad 6-7-3-2
    6, 7, 3,
    6, 3, 2,
    // W steep slope (-X): quad 7-4-0-3
    7, 4, 0,
    7, 0, 3,
    // Flat top (+Y): quad 4-7-6-5 (CCW from above for upward normal)
    4, 7, 6,
    4, 6, 5,
  ];
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Build a roof-cap mesh sitting on top of a wall, given a resolved cap height.
 *
 * Cone family (pre-Phase-C, radius-driven):
 *   - pyramidal → 4-sided cone (matches the OSM 4-sided pyramid convention)
 *   - conical   → many-sided cone (smooth)
 *   - dome      → top hemisphere
 *   - onion     → treated as dome for v1
 *
 * Bbox family (Phase C, ADR-036):
 *   - gabled    → two sloped quads meeting at a ridge (ridge spans full long axis)
 *   - hipped    → four trapezoids meeting at a short ridge
 *   - mansard   → 4 steep trapezoids + flat inner top (no upper sloped section)
 *   - flat      → thin slab — reads as a deliberately flat roof
 *   - skillion  → single sloped quad, mono-pitch
 *
 * Bbox-family shapes use `w × d` for sizing and `ridgeAngleDeg` for ridge or
 * slope orientation (0 = along world +X, 90 = along world +Z). On non-
 * rectangular footprints the cap may overhang or undercover the actual
 * outline by up to a metre — Phase D problem.
 */
function buildRoofCap(
  shape: RoofShape,
  centerX: number,
  centerZ: number,
  topY: number,
  radius: number,
  capH: number,
  mat: THREE.Material,
  w?: number,
  d?: number,
  ridgeAngleDeg?: number,
): THREE.Mesh | null {
  if (capH <= 0) return null;

  let geo: THREE.BufferGeometry | null = null;

  if (shape === "pyramidal" || shape === "conical") {
    if (radius <= 0) return null;
    const sides = shape === "pyramidal" ? 4 : 16;
    geo = new THREE.ConeGeometry(radius, capH, sides);
    geo.translate(0, capH / 2, 0);
  } else if (shape === "dome" || shape === "onion") {
    if (radius <= 0) return null;
    geo = new THREE.SphereGeometry(radius, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2);
    if (capH !== radius) geo.scale(1, capH / radius, 1);
  } else if (shape === "gabled" || shape === "hipped") {
    if (!w || !d || w <= 0 || d <= 0) return null;
    // Default ridge along the longer axis when no explicit direction is given.
    // `ridgeAngleDeg < 45` or `>= 135` means ridge along X; otherwise Z.
    const dirNorm =
      ridgeAngleDeg !== undefined
        ? ((ridgeAngleDeg % 180) + 180) % 180
        : w >= d ? 0 : 90;
    const ridgeAlongX = dirNorm < 45 || dirNorm >= 135;
    const longLen = ridgeAlongX ? w : d;
    const shortLen = ridgeAlongX ? d : w;
    const ridgeFraction =
      shape === "gabled" ? 1 : Math.max(0, (longLen - shortLen) / longLen);
    geo = buildPitchedRoofGeometry(longLen, shortLen, capH, ridgeAlongX, ridgeFraction);
  } else if (shape === "mansard") {
    if (!w || !d || w <= 0 || d <= 0) return null;
    geo = buildMansardGeometry(w, d, capH);
  } else if (shape === "flat") {
    if (!w || !d || w <= 0 || d <= 0) return null;
    // Thin slab matching the Draw-tool/seed roof recipe so a flat-tagged
    // parent reads the same as a Draw-tool box from above. Slight outset
    // (+0.3 m) makes the slab rim visible against the wall extrusion.
    geo = new THREE.BoxGeometry(w + 0.3, 0.2, d + 0.3);
    geo.translate(0, 0.1, 0);
  } else if (shape === "skillion") {
    if (!w || !d || w <= 0 || d <= 0) return null;
    geo = buildSkillionGeometry(w, d, capH);
    // Canonical skillion has the high edge at +X. Rotate around Y so the
    // high edge points in `ridgeAngleDeg` direction. Canonical = 0° (high at
    // +X). Three.Y-rotation by ψ maps +X → (cos ψ, 0, -sin ψ). For the high
    // edge to land at angle θ in the XZ plane (measured from +X toward +Z),
    // ψ = -θ. We use `θ = ridgeAngleDeg`.
    if (ridgeAngleDeg !== undefined && Number.isFinite(ridgeAngleDeg)) {
      geo.rotateY(-(ridgeAngleDeg * Math.PI) / 180);
    }
  }

  if (!geo) return null;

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
  if (!shape) return 0;
  if (roofHeightHint && roofHeightHint > 0) return Math.min(roofHeightHint, totalH * 0.9);
  // Cone family — radius-driven; bail when radius is degenerate so the wall
  // section is sized to the full totalH instead of zero.
  if (shape === "pyramidal" || shape === "conical") {
    if (radius <= 0) return 0;
    return Math.min(2 * radius, totalH * 0.25);
  }
  if (shape === "dome" || shape === "onion") {
    if (radius <= 0) return 0;
    return Math.min(radius, totalH * 0.5);
  }
  // Phase C bbox family — proportional to overall height, with shape-specific
  // scaling that matches the visual silhouette OSM users expect:
  //   gabled / hipped → ~20 % of height (typical European pitched roof)
  //   mansard         → ~25 % of height (taller cap reads as mansard)
  //   skillion        → ~12 % of height (shallow mono-pitch)
  //   flat            → 0.2 m thin slab — height baked into the geometry, the
  //                     wall section uses the full totalH below
  if (shape === "gabled" || shape === "hipped") {
    return radius > 0 ? Math.min(radius * 0.6, totalH * 0.2) : totalH * 0.2;
  }
  if (shape === "mansard") {
    return radius > 0 ? Math.min(radius * 0.8, totalH * 0.25) : totalH * 0.25;
  }
  if (shape === "skillion") {
    return radius > 0 ? Math.min(radius * 0.4, totalH * 0.12) : totalH * 0.12;
  }
  if (shape === "flat") return 0.2;
  // Exhaustive — TypeScript will flag a future RoofShape addition.
  return 0;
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
    // Phase C (ADR-036) courtyards: feed inner rings to `Shape.holes` so
    // ExtrudeGeometry's earcut triangulation punches them through. Holes use
    // the same `(worldX, -worldZ)` mapping as the outer ring so the inverse
    // rotateX bakes them at the same world-space positions.
    if (b.holes) {
      for (const hole of b.holes) {
        if (hole.length < 3) continue;
        const path = new THREE.Path();
        path.moveTo(hole[0][0], -hole[0][1]);
        for (let i = 1; i < hole.length; i++) {
          path.lineTo(hole[i][0], -hole[i][1]);
        }
        shape.holes.push(path);
      }
    }
    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: wallH,
      bevelEnabled: false,
    });
    geo.rotateX(-Math.PI / 2);

    // Phase C (ADR-036) terrain hugging: re-Y the geometry's vertices so
    // the bottom follows getHeight per (x, z) and the top stays flat at
    // max(bottoms) + wallH. After `rotateX(-π/2)` a vertex's local y is its
    // extrusion depth (0 at bottom, wallH at top), so we partition by y and
    // reassign. Sets the cap's reference height too so the roof cap sits on
    // the highest wall corner instead of dipping into a slope.
    let capTopY = wallTopY;
    if (b.terrainHug) {
      let maxBottom = -Infinity;
      for (const [x, z] of b.footprint) {
        const h = getHeight(x, z);
        if (h > maxBottom) maxBottom = h;
      }
      if (b.holes) {
        for (const hole of b.holes) {
          for (const [x, z] of hole) {
            const h = getHeight(x, z);
            if (h > maxBottom) maxBottom = h;
          }
        }
      }
      const topYWorld = maxBottom + wallH;
      const positions = geo.attributes.position;
      // Tolerance covers float noise from rotateX (a vertex that should be at
      // y=0 may sit at ~1e-7 instead). 1 mm is well below any real building
      // dimension and well above rotation noise.
      const TOL = 1e-3;
      for (let i = 0; i < positions.count; i++) {
        const wx = positions.getX(i);
        const wy = positions.getY(i);
        const wz = positions.getZ(i);
        if (Math.abs(wy) < TOL) {
          positions.setY(i, getHeight(wx, wz));
        } else {
          positions.setY(i, topYWorld);
        }
      }
      positions.needsUpdate = true;
      geo.computeVertexNormals();
      capTopY = topYWorld;
    }

    const mesh = new THREE.Mesh(geo, mat);
    // When terrain-hugging, world Y is baked into vertex positions; the mesh
    // origin must stay at 0 (any offset would double-shift). Otherwise the
    // pre-Phase-C path: lift the mesh's local origin to wallBaseY so the
    // ExtrudeGeometry's local y=0 corresponds to terrain at the centroid.
    mesh.position.y = b.terrainHug ? 0 : wallBaseY;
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
        capTopY,
        radius,
        capH,
        mat,
        b.w,
        b.d,
        b.roofDirection,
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
    // Phase C terrain-hug skips them too: anchoring horizontal slices on a
    // sloped wall is a Phase D problem.
    if (!isPart && !b.terrainHug) {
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
        // Phase C courtyards: hole rings carry their own floor outlines so
        // selection highlights look right on a donut footprint.
        if (b.holes) {
          for (const hole of b.holes) {
            if (hole.length < 3) continue;
            const holePts: THREE.Vector3[] = hole.map(
              ([x, z]) => new THREE.Vector3(x, fy, z),
            );
            holePts.push(new THREE.Vector3(hole[0][0], fy, hole[0][1]));
            const holeLineGeo = new THREE.BufferGeometry().setFromPoints(holePts);
            const holeLine = new THREE.Line(holeLineGeo, edgeMat);
            holeLine.userData.role = "floorLine";
            holeLine.visible = false;
            group.add(holeLine);
          }
        }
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
