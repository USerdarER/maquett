// Pure converter: Overture building features (from /api/buildings/overture) →
// Maquett `Building[]`, reusing the existing `polygonToBuilding` seam exactly
// as `osmFeaturesToBuildings` does. The Overture provider replaces the OSM
// building stream for an import (BACKEND_PHASE_4 SPEC); nothing else in the
// scene changes. Pure + unit-tested.

import { polygonToBuilding } from "./coordinateConvert";
import type { Building } from "../scene/buildings";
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

// Same fallback as osmImport's DEFAULT_FLOORS (private there) — used only when
// Overture carries neither a height nor a floor count for a feature.
const DEFAULT_FLOORS = 3;

/**
 * Convert Overture features to `Building[]`. `height` (metres) wins over
 * `numFloors`; both map through the existing tag-driven derivation in
 * `polygonToBuilding` so Overture and OSM produce identical `Building` shapes.
 * Pure.
 */
export function overtureFeaturesToBuildings(
  features: OvertureBuildingFeature[],
  proj: Projection,
): Building[] {
  const out: Building[] = [];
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
    if (b) out.push(b);
  }
  return out;
}
