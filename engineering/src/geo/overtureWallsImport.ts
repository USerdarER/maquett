// Pure converter: Overture barrier features (from /api/base/overture) →
// Maquett `WallSegment[]`, reusing the SAME projection + default
// height/thickness the OSM wall path uses (`lonLatToWorld` + the
// additively-exported `defaultWallHeight` / `defaultWallThickness`) so
// Overture and OSM produce byte-identical `WallSegment` shapes. The Overture
// provider replaces the OSM wall stream for an import (BACKEND_PHASE_5 SPEC).
// Pure + unit-tested.

import { lonLatToWorld } from "./coordinateConvert";
import { defaultWallHeight, defaultWallThickness } from "./osmImport";
import type { Projection, WallSegment } from "./types";

/**
 * Compact wall feature returned by `/api/base/overture` — structurally the
 * server's `OvertureWallFeature` (functions/_lib/overtureWalls.ts). Declared
 * here too so the client has no cross-tsconfig import (the Phase 2/4 precedent).
 */
export type OvertureWallFeature = {
  path: [number, number][];
  class: WallSegment["kind"];
};

/**
 * Convert Overture barriers to `WallSegment[]`, mirroring `osmFeaturesToWalls`:
 * project to world XZ, strip a closing duplicate, drop degenerate paths, assign
 * a UUID. Overture's tiled barriers carry no height/thickness, so every segment
 * uses the SAME per-kind defaults the OSM path applies when those tags are
 * absent (`defaultWallHeight` / `defaultWallThickness`) — honest framing: the
 * win is a consistent source matching Overture buildings, not richer wall data.
 * Pure.
 */
export function overtureFeaturesToWalls(
  features: OvertureWallFeature[],
  proj: Projection,
): WallSegment[] {
  const out: WallSegment[] = [];
  for (const f of features) {
    if (f.path.length < 2) continue;
    const path: Array<[number, number]> = f.path.map(([lon, lat]) =>
      lonLatToWorld(lon, lat, proj),
    );
    if (path.length >= 2) {
      const first = path[0];
      const last = path[path.length - 1];
      if (first[0] === last[0] && first[1] === last[1]) path.pop();
    }
    if (path.length < 2) continue;
    const kind = f.class;
    out.push({
      id: crypto.randomUUID(),
      path,
      height: defaultWallHeight(kind),
      thickness: defaultWallThickness(kind),
      kind,
    });
  }
  return out;
}
