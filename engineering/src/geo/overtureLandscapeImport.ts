// Pure converter: Overture base areas (from /api/base/overture) → Maquett
// `LandscapeArea[]`, reusing the SAME projection + area floor + small/large
// water threshold the OSM landscape path uses (`lonLatToWorld`,
// `polygonAreaXZ`, and the additively-exported `MIN_LANDSCAPE_AREA` /
// `SMALL_WATER_AREA_M2`) so Overture and OSM produce byte-identical
// `LandscapeArea` shapes. The Overture provider replaces the OSM landscape
// stream for an import (BACKEND_PHASE_5 SPEC). Pure + unit-tested.

import { lonLatToWorld } from "./coordinateConvert";
import { polygonAreaXZ } from "../scene/geometry";
import { MIN_LANDSCAPE_AREA, SMALL_WATER_AREA_M2 } from "./osmImport";
import type { DetailFlags, LandscapeArea, Projection } from "./types";

/**
 * Compact landscape feature returned by `/api/base/overture` — structurally
 * the server's `OvertureAreaFeature` (functions/_lib/overtureLandscape.ts).
 * Declared here too so the client has no cross-tsconfig import (the Phase 2/4
 * precedent). `subKind` is intentionally absent on the wire: it depends on the
 * projected area in metres², computed here exactly like the OSM path.
 */
export type OvertureAreaFeature = {
  ring: [number, number][];
  kind: "water" | "park" | "plaza";
};

/**
 * Convert Overture base areas to `LandscapeArea[]`, mirroring the OSM
 * `pushLandscapeRing` logic exactly: project to world XZ, strip a closing
 * duplicate, drop <3-vertex / sub-`MIN_LANDSCAPE_AREA` rings, and classify
 * water `subKind` by the shared `SMALL_WATER_AREA_M2` threshold. Plazas honour
 * the same `detail.plazas` gate the OSM path applies (a pedestrian land_use is
 * dropped, not downgraded, when the flag is off). Pure.
 */
export function overtureFeaturesToLandscape(
  areas: OvertureAreaFeature[],
  proj: Projection,
  detail: DetailFlags,
): LandscapeArea[] {
  const out: LandscapeArea[] = [];
  for (const a of areas) {
    if (a.kind === "plaza" && !detail.plazas) continue;
    const ring: Array<[number, number]> = a.ring.map(([lon, lat]) =>
      lonLatToWorld(lon, lat, proj),
    );
    if (ring.length >= 2) {
      const first = ring[0];
      const last = ring[ring.length - 1];
      if (first[0] === last[0] && first[1] === last[1]) ring.pop();
    }
    if (ring.length < 3) continue;
    const area = polygonAreaXZ(ring);
    if (area < MIN_LANDSCAPE_AREA) continue;
    if (a.kind === "water") {
      const subKind: "small" | "large" =
        area < SMALL_WATER_AREA_M2 ? "small" : "large";
      out.push({ kind: "water", subKind, ring });
    } else {
      out.push({ kind: a.kind, ring });
    }
  }
  return out;
}
