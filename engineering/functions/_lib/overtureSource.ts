// Thin runtime adapter: HTTP-range-read the public Overture PMTiles archives,
// decode the covering MVT tiles, hand features to the pure mappers. This is the
// Backend Phase 4/5 runtime-verify spike (PMTiles + MVT decode inside the
// Workers runtime) — the analogue of cog.ts's geotiff decode. The pure parts
// (tileCover, extractOverture*, *IntersectsBbox) are unit-tested; this glue is
// verified under `wrangler pages dev`.
//
// Phase 5 factored the per-tile loop into one generic helper (`readOvertureTiles`)
// so buildings / transportation / base share the open-archive cache + tile
// cover + getZxy + MVT-decode path. Each theme differs only in which MVT
// layer(s) it reads and which pure extractor it runs.

import { PMTiles } from "pmtiles";
import { VectorTile } from "@mapbox/vector-tile";
import Pbf from "pbf";
import {
  OVERTURE_BUILDINGS_PMTILES_URL,
  OVERTURE_TRANSPORTATION_PMTILES_URL,
  OVERTURE_BASE_PMTILES_URL,
} from "./upstreams";
import { bboxTileCover, type TileBBox } from "./tileCover";
import {
  extractOvertureFeatures,
  extractOvertureParts,
  ringIntersectsBbox,
  type MinimalGeometry,
  type OvertureBuildingFeature,
  type OvertureBuildingPartFeature,
} from "./overtureBuildings";
import {
  extractOvertureRoads,
  lineIntersectsBbox as roadLineInBbox,
  type OvertureRoadFeature,
} from "./overtureRoads";
import {
  extractOvertureWater,
  extractOvertureLandUse,
  ringIntersectsBbox as areaRingInBbox,
  type OvertureAreaFeature,
} from "./overtureLandscape";
import {
  extractOvertureBarriers,
  lineIntersectsBbox as wallLineInBbox,
  type OvertureWallFeature,
} from "./overtureWalls";

// Overture's tiled PMTiles carry full feature attributes (height, min_height,
// roof_shape, num_floors, names, …) ONLY at the archive's OWN maxzoom. Every
// level below maxzoom is a generalization tile: geometry + `@*_source`
// provenance tags, with EVERY real attribute stripped. Verified empirically
// against the 2026-01-21 buildings archive (maxzoom 14): at z13 `building` =
// 0/1193 with height and `building_part` = 0/32 with height/min_height; at z14
// `building_part` = 126/146 with `height`, 77/146 with `min_height`, plus
// `roof_shape`/`roof_height`. Reading z13 (the old hardcoded constant) is what
// made Phase 4 look "height-sparse" and Phase 6 landmarks render as flat
// 6 m slabs (no dome cap, no drum lift). So we read each archive at its OWN
// header maxzoom (buildings/transportation/base may differ). A ≤2 km Maquett
// bbox at z14–16 is still a small bounded tile count (bboxTileCover's cap).
// BACKEND_PHASE_6 SPEC — investigation 2026-05-18.
const OVERTURE_FALLBACK_ZOOM = 14; // only if an archive header lacks a maxzoom

// Reused across requests in the same isolate, keyed by archive URL: each
// PMTiles header + root directory is read-only remote data, so caching the
// instance saves the header/directory round-trips on warm invocations. Lazily
// created. (Phase 4 cached a single buildings instance; Phase 5 has three
// archives — buildings / transportation / base.)
const archives = new Map<string, PMTiles>();

function archive(url: string): PMTiles {
  let pm = archives.get(url);
  if (!pm) {
    pm = new PMTiles(url);
    archives.set(url, pm);
  }
  return pm;
}

/** Visit one decoded MVT feature's GeoJSON geometry + properties. */
type LayerVisitor = (
  geometry: MinimalGeometry,
  props: Record<string, unknown>,
) => void;

/**
 * Generic Overture tile reader: range-read the covering tiles of `url`'s
 * archive, and for each tile let `resolve` pick which MVT layers to read
 * (by the tile's actual layer names) and how to handle each layer's features.
 * Throws on any fetch/decode failure — the caller's route catches and the
 * client falls back to OSM (the orchestrator fetches OSM in parallel, so the
 * fallback is zero-cost; an Overture timeout must not block the import).
 */
async function readOvertureTiles(
  url: string,
  bbox: TileBBox,
  resolve: (layerNames: string[]) => Record<string, LayerVisitor>,
): Promise<void> {
  const pm = archive(url);
  // Read at THIS archive's maxzoom — the only level with full attributes (see
  // the OVERTURE_FALLBACK_ZOOM note above). getHeader() is memoised on the
  // reused PMTiles instance, so after the first call this is a cheap cached
  // read (and getZxy fetches the header anyway).
  const header = await pm.getHeader();
  const z =
    Number.isFinite(header.maxZoom) && header.maxZoom > 0
      ? header.maxZoom
      : OVERTURE_FALLBACK_ZOOM;
  const tiles = bboxTileCover(bbox, z);
  for (const t of tiles) {
    const resp = await pm.getZxy(t.z, t.x, t.y);
    if (!resp) continue; // empty tile (nothing here) — not an error
    const vt = new VectorTile(new Pbf(new Uint8Array(resp.data)));
    const visitors = resolve(Object.keys(vt.layers));
    for (const name of Object.keys(visitors)) {
      const layer = vt.layers[name];
      if (!layer) continue;
      const visit = visitors[name];
      for (let i = 0; i < layer.length; i++) {
        const gj = layer.feature(i).toGeoJSON(t.x, t.y, t.z);
        visit(
          gj.geometry as unknown as MinimalGeometry,
          (gj.properties ?? {}) as Record<string, unknown>,
        );
      }
    }
  }
}

// Resolve the single layer in a single-theme archive: prefer the named
// candidates, else fall back to the first layer (the Phase 4 buildings
// behaviour, preserved exactly + generalised).
function pickSingleLayer(
  layerNames: string[],
  candidates: string[],
): string | undefined {
  for (const c of candidates) {
    if (layerNames.includes(c)) return c;
  }
  return layerNames[0];
}

/**
 * Buildings (Phase 4 footprints — behaviour preserved) AND building parts
 * (Phase 6 — Simple-3D stacked massing). `buildings.pmtiles` carries TWO
 * feature types as separate MVT layers: `building` and `building_part`. ONE
 * tile pass reads both (the Phase 5 base-archive "one pass yields
 * {landscape,walls}" pattern — same tiles range-read once, zero extra
 * wall-clock). The part layer name is matched defensively (exact value
 * confirmed in the runtime spike); when absent, `parts` is empty and the
 * client behaves exactly like Phase 4 (graceful, not a regression).
 */
export async function fetchOvertureBuildings(bbox: TileBBox): Promise<{
  buildings: OvertureBuildingFeature[];
  parts: OvertureBuildingPartFeature[];
}> {
  const buildings: OvertureBuildingFeature[] = [];
  const parts: OvertureBuildingPartFeature[] = [];
  await readOvertureTiles(OVERTURE_BUILDINGS_PMTILES_URL, bbox, (names) => {
    const visitors: Record<string, LayerVisitor> = {};
    // `building` keeps the Phase 4 defensive pick (incl. its first-layer
    // fallback). `building_part` is matched by exact name only (no fallback) —
    // an absent part layer must degrade to zero parts, never hijack the
    // footprint layer.
    const buildingLayer = pickSingleLayer(names, ["building", "buildings"]);
    const partLayer = names.find(
      (x) => x === "building_part" || x === "part" || x === "parts",
    );
    if (buildingLayer) {
      visitors[buildingLayer] = (geometry, props) => {
        for (const f of extractOvertureFeatures(geometry, props)) {
          if (ringIntersectsBbox(f.ring, bbox)) buildings.push(f);
        }
      };
    }
    if (partLayer && partLayer !== buildingLayer) {
      visitors[partLayer] = (geometry, props) => {
        for (const f of extractOvertureParts(geometry, props)) {
          if (ringIntersectsBbox(f.ring, bbox)) parts.push(f);
        }
      };
    }
    return visitors;
  });
  return { buildings, parts };
}

/** Roads — the `transportation` archive's segment layer. */
export async function fetchOvertureRoads(
  bbox: TileBBox,
): Promise<OvertureRoadFeature[]> {
  const out: OvertureRoadFeature[] = [];
  await readOvertureTiles(OVERTURE_TRANSPORTATION_PMTILES_URL, bbox, (names) => {
    const n = pickSingleLayer(names, [
      "transportation",
      "segment",
      "segments",
      "road",
    ]);
    if (!n) return {};
    return {
      [n]: (geometry, props) => {
        for (const f of extractOvertureRoads(geometry, props)) {
          if (roadLineInBbox(f.coords, bbox)) out.push(f);
        }
      },
    };
  });
  return out;
}

/**
 * Base — one tile pass over the `base` archive yields BOTH landscape (water +
 * land_use) and walls (infrastructure barriers), so the same tiles are
 * range-read once (archive-aligned endpoint, BACKEND_PHASE_5 SPEC).
 */
export async function fetchOvertureBase(bbox: TileBBox): Promise<{
  landscape: OvertureAreaFeature[];
  walls: OvertureWallFeature[];
}> {
  const landscape: OvertureAreaFeature[] = [];
  const walls: OvertureWallFeature[] = [];
  await readOvertureTiles(OVERTURE_BASE_PMTILES_URL, bbox, (names) => {
    const visitors: Record<string, LayerVisitor> = {};
    // base layer names are matched defensively (exact value confirmed in the
    // runtime spike); land_cover / land are deliberately NOT read — they would
    // carpet a block-scale site (see overtureLandscape.ts).
    const water = names.find((x) => x === "water" || x === "waters");
    const landUse = names.find((x) => x === "land_use" || x === "landuse");
    const infra = names.find(
      (x) => x === "infrastructure" || x === "infra",
    );
    if (water) {
      visitors[water] = (geometry) => {
        for (const f of extractOvertureWater(geometry)) {
          if (areaRingInBbox(f.ring, bbox)) landscape.push(f);
        }
      };
    }
    if (landUse) {
      visitors[landUse] = (geometry, props) => {
        for (const f of extractOvertureLandUse(geometry, props)) {
          if (areaRingInBbox(f.ring, bbox)) landscape.push(f);
        }
      };
    }
    if (infra) {
      visitors[infra] = (geometry, props) => {
        for (const f of extractOvertureBarriers(geometry, props)) {
          if (wallLineInBbox(f.path, bbox)) walls.push(f);
        }
      };
    }
    return visitors;
  });
  return { landscape, walls };
}
