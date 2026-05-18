// Thin runtime adapter: HTTP-range-read the public Overture buildings PMTiles,
// decode the covering MVT tiles, hand features to the pure mappers. This is the
// Backend Phase 4 runtime-verify spike (PMTiles + MVT decode inside the Workers
// runtime) — the analogue of cog.ts's geotiff decode. The pure parts
// (tileCover, extractOvertureFeatures, ringIntersectsBbox) are unit-tested;
// this glue is verified under `wrangler pages dev`.

import { PMTiles } from "pmtiles";
import { VectorTile } from "@mapbox/vector-tile";
import Pbf from "pbf";
import { OVERTURE_BUILDINGS_PMTILES_URL } from "./upstreams";
import { bboxTileCover, type TileBBox } from "./tileCover";
import {
  extractOvertureFeatures,
  ringIntersectsBbox,
  type MinimalGeometry,
  type OvertureBuildingFeature,
} from "./overtureBuildings";

// Overture tiles carry all building properties at zoom 13 (Overture docs). A
// ≤2 km bbox at z13 is a small, bounded tile count (see bboxTileCover's cap).
const BUILDINGS_ZOOM = 13;

// Reused across requests in the same isolate: the PMTiles header + root
// directory are read-only remote data, so caching the instance saves the
// header/directory round-trips on warm invocations. Lazily created.
let pmtiles: PMTiles | undefined;

/**
 * Fetch Overture building features intersecting `bbox`. Throws on any
 * fetch/decode failure — the orchestrator catches and falls back to OSM
 * (BACKEND_PHASE_4 SPEC: the OSM data is already fetched in parallel, so the
 * fallback is zero-cost; an Overture timeout must not block the import).
 */
export async function fetchOvertureBuildings(
  bbox: TileBBox,
): Promise<OvertureBuildingFeature[]> {
  pmtiles ??= new PMTiles(OVERTURE_BUILDINGS_PMTILES_URL);
  const tiles = bboxTileCover(bbox, BUILDINGS_ZOOM);
  const out: OvertureBuildingFeature[] = [];

  for (const t of tiles) {
    const resp = await pmtiles.getZxy(t.z, t.x, t.y);
    if (!resp) continue; // empty tile (no buildings here) — not an error
    const vt = new VectorTile(new Pbf(new Uint8Array(resp.data)));
    const layer =
      vt.layers["building"] ??
      vt.layers["buildings"] ??
      vt.layers[Object.keys(vt.layers)[0]];
    if (!layer) continue;
    for (let i = 0; i < layer.length; i++) {
      const gj = layer.feature(i).toGeoJSON(t.x, t.y, t.z);
      const feats = extractOvertureFeatures(
        gj.geometry as unknown as MinimalGeometry,
        (gj.properties ?? {}) as Record<string, unknown>,
      );
      for (const f of feats) {
        if (ringIntersectsBbox(f.ring, bbox)) out.push(f);
      }
    }
  }
  return out;
}
