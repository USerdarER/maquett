// Pure converter: Overture building + building_part features (from
// /api/buildings/overture) → Maquett `Building[]`, reusing the existing
// `polygonToBuilding` seam and the OSM Simple-3D `assembleParentsAndParts`
// cover-test exactly as `osmFeaturesToBuildings` does — so Overture and OSM
// produce byte-identical `Building` shapes downstream (BACKEND_PHASE_4 +
// BACKEND_PHASE_6 SPEC). Nothing else in the scene changes. Pure + unit-tested.

import { polygonToBuilding } from "./coordinateConvert";
import { assembleParentsAndParts, type ParentCandidate } from "./osmImport";
import type { Building, RoofShape } from "../scene/buildings";
import type { Projection } from "./types";

/**
 * Compact building feature returned by `/api/buildings/overture` — structurally
 * the server's `OvertureBuildingFeature` (functions/_lib/overtureBuildings.ts).
 * Declared here too so the client has no cross-tsconfig import (the Phase 2
 * precedent: server + client each own a structurally-identical wire type).
 */
export type OvertureBuildingFeature = {
  ring: [number, number][];
  height?: number;
  numFloors?: number;
  name?: string;
};

/**
 * Compact building-PART feature returned by `/api/buildings/overture` ALONGSIDE
 * `features` — structurally the server's `OvertureBuildingPartFeature`.
 * Overture's Simple-3D stacked massing, the analogue of OSM `building:part`
 * (ADR-043 / BACKEND_PHASE_6 SPEC).
 */
export type OvertureBuildingPartFeature = {
  ring: [number, number][];
  height?: number;
  minHeight?: number;
  numFloors?: number;
  roofShape?: string;
  roofHeight?: number;
  name?: string;
};

// Same fallback as osmImport's DEFAULT_FLOORS (private there) — used only when
// Overture carries neither a height nor a floor count for a feature.
const DEFAULT_FLOORS = 3;
// Mirrors osmImport's DEFAULT_PART_HEIGHT — used only when a part carries
// neither a height nor a floor count.
const DEFAULT_PART_HEIGHT = 6;
// Matches osmImport's `building:levels` → metres factor and scene FLOOR_HEIGHT.
const FLOOR_HEIGHT_M = 3.2;

// Cone-family roof shapes — mirrors osmImport's ROOF_SHAPE_MAP exactly: only
// these map to a renderer cap; any other Overture `roof_shape`
// (flat/gabled/hipped/…) resolves to undefined and leaves the part cap-less,
// identical to the OSM path.
const ROOF_SHAPE_MAP: Record<string, RoofShape> = {
  pyramidal: "pyramidal",
  conical: "conical",
  cone: "conical",
  dome: "dome",
  onion: "onion",
};

/**
 * Convert Overture features to `Building[]`.
 *
 * Footprints (`features`) → parent candidates exactly as Phase 4 did (`height`
 * in metres wins over `numFloors`; both map through `polygonToBuilding`).
 * Parts (`parts`) → one extruded volume each, mirroring osmImport's
 * `building:part` branch: `height` is the top above ground, `minHeight` the
 * bottom; the extrusion is the difference, clamped so a malformed
 * `minHeight ≥ height` collapses to ground level (not negative). Both streams
 * then run the SHARED `assembleParentsAndParts` cover-test, so a parent
 * envelope covered by its parts is dropped and its `name` propagates to the
 * parts (the Eiffel-skirt nuance) — identical to the OSM path.
 *
 * With no parts (the common case while Overture `building_part` coverage is
 * sparse) `assembleParentsAndParts` returns every parent unchanged → the
 * result is byte-identical to Phase 4. Pure.
 */
export function overtureFeaturesToBuildings(
  features: OvertureBuildingFeature[],
  parts: OvertureBuildingPartFeature[],
  proj: Projection,
): Building[] {
  const parentCandidates: ParentCandidate[] = [];
  for (const f of features) {
    if (f.ring.length < 3) continue;
    const tags: Record<string, string> = {};
    const hasHeight = typeof f.height === "number" && f.height > 0;
    if (hasHeight) {
      tags["height"] = String(f.height);
    } else if (typeof f.numFloors === "number" && f.numFloors > 0) {
      tags["building:levels"] = String(f.numFloors);
    }
    if (f.name) tags["name"] = f.name;
    const b = polygonToBuilding(
      f.ring,
      proj,
      tags,
      DEFAULT_FLOORS,
      hasHeight ? { height: f.height } : undefined,
    );
    if (!b || !b.footprint) continue;
    // World-XZ AABB of the projected footprint — the same computation
    // osmImport does inline (a trivial, non-subtle bbox; only the cover-test
    // itself is shared, per the BACKEND_PHASE_6 decision).
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const [x, z] of b.footprint) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;
    }
    parentCandidates.push({ building: b, bbox: [minX, minZ, maxX, maxZ] });
  }

  const partBuildings: Building[] = [];
  for (const p of parts) {
    if (p.ring.length < 3) continue;
    const topY =
      typeof p.height === "number" && p.height > 0
        ? p.height
        : typeof p.numFloors === "number" && p.numFloors > 0
          ? p.numFloors * FLOOR_HEIGHT_M
          : DEFAULT_PART_HEIGHT;
    const baseY =
      typeof p.minHeight === "number" && p.minHeight > 0 ? p.minHeight : 0;
    const extrusionH = Math.max(0.1, topY - baseY);
    const roofShape = p.roofShape
      ? ROOF_SHAPE_MAP[p.roofShape.toLowerCase()]
      : undefined;
    const roofHeight =
      typeof p.roofHeight === "number" && p.roofHeight > 0
        ? p.roofHeight
        : undefined;
    const tags: Record<string, string> = {};
    if (p.name) tags["name"] = p.name;
    const b = polygonToBuilding(p.ring, proj, tags, DEFAULT_FLOORS, {
      baseY,
      height: extrusionH,
      roofShape,
      roofHeight,
    });
    if (b) partBuildings.push(b);
  }

  return assembleParentsAndParts(parentCandidates, partBuildings);
}
