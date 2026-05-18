// Pure converter: Overture road features (from /api/roads/overture) → Maquett
// `RoadPath[]`, reusing the SAME projection + bbox clip the OSM road path uses
// (`lonLatToWorld` + the additively-exported `clipPolylineToBbox`) so Overture
// and OSM produce byte-identical `RoadPath` shapes. The Overture provider
// replaces the OSM road stream for an import (BACKEND_PHASE_5 SPEC). Pure +
// unit-tested.

import { lonLatToWorld } from "./coordinateConvert";
import { clipPolylineToBbox } from "./osmImport";
import type { Projection, RoadPath } from "./types";

/**
 * Compact road feature returned by `/api/roads/overture` — structurally the
 * server's `OvertureRoadFeature` (functions/_lib/overtureRoads.ts). Declared
 * here too so the client has no cross-tsconfig import (the Phase 2/4 precedent:
 * server + client each own a structurally-identical wire type).
 */
export type OvertureRoadFeature = {
  coords: [number, number][];
  class?: string;
};

/**
 * Convert Overture road centrelines to `RoadPath[]`. Each lon/lat polyline is
 * projected to world XZ then clipped against the bbox AABB exactly like
 * `osmFeaturesToRoadPaths` (one sub-path per inside-interval). Overture's
 * `RoadClass` enum is OSM-derived and aligns with the `highway=*` strings
 * `scene/roads.ts ROAD_WIDTH_BY_CLASS` keys on, so `class` passes through
 * unchanged — an unrecognised value falls back to the default width, the same
 * behaviour the OSM path already has for unknown classes. Pure.
 */
export function overtureFeaturesToRoadPaths(
  features: OvertureRoadFeature[],
  proj: Projection,
): RoadPath[] {
  const out: RoadPath[] = [];
  for (const f of features) {
    if (f.coords.length < 2) continue;
    const world: Array<[number, number]> = f.coords.map(([lon, lat]) =>
      lonLatToWorld(lon, lat, proj),
    );
    const subPaths = clipPolylineToBbox(
      world,
      proj.worldWidth,
      proj.worldHeight,
    );
    for (const sub of subPaths) {
      out.push(f.class ? { coords: sub, class: f.class } : { coords: sub });
    }
  }
  return out;
}
