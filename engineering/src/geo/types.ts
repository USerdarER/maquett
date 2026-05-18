import type { Building } from "../scene/buildings";

export type BBox = {
  north: number;
  south: number;
  east: number;
  west: number;
};

export type GenerationModeMeta = {
  // Typed as `string` (not `GenerationMode`) to avoid a circular dependency:
  // GenerationMode is derived from this registry's `id` literals below.
  // `as const satisfies` on the array keeps the literal types intact.
  id: string;
  label: string;       // shown on the segmented control
  description: string; // tooltip / accessible hint
};

/**
 * Single source of truth for available modes. The MapPicker control iterates
 * this, so adding a future mode = one entry here + one branch in TopoModel.
 * `GenerationMode` derives from this list (see below) — there is no separate
 * union to keep in sync.
 */
export const GENERATION_MODES = [
  { id: "3d",   label: "3D",   description: "Real elevation, terrain mesh, water basins." },
  { id: "flat", label: "Flat", description: "Single ground plane at sea level — no terrain." },
] as const satisfies readonly GenerationModeMeta[];

/**
 * How the imported scene is rendered. Stamped onto every ImportedScene so
 * TopoModel.tsx branches on scene.mode in its rebuild effect (ADR-034).
 * Re-import to switch modes — flat mode skips CDT terrain + contours +
 * water carving and routes large-water through a flat-Y=0 helper.
 *
 * Derived from GENERATION_MODES so adding a registry entry automatically
 * widens the union; a typo'd literal in MapPicker / TopoModel surfaces as
 * a TypeScript error rather than a silent UX hole.
 */
export type GenerationMode = typeof GENERATION_MODES[number]["id"];

export const DEFAULT_GENERATION_MODE: GenerationMode = "3d";

export type DetailFlagMeta = {
  // Typed as `string` (not `DetailFlagId`) to avoid a circular dependency:
  // DetailFlagId is derived from this registry's `id` literals below.
  // `as const satisfies` on the array keeps the literal types intact.
  id: string;
  label: string;       // shown on the per-flag row in MapPicker
  description: string; // tooltip / accessible hint
  defaultValue: boolean;
};

/**
 * Single source of truth for the per-feature detail toggles shown in the
 * MapPicker `DETAIL` section, directly below `GENERATION MODE`. MapPicker
 * iterates this list, so adding a future flag = one entry here + one branch
 * in the orchestrator / converters / renderers (per phase).
 *
 * Phase A (this commit): the registry + UI render; toggles flip state but do
 * not change the imported scene. Phase B will gate Overpass query segments
 * and converters on these flags; Phase C extends building geometry. See
 * ADR-036 and `docs/PHASE_3/detailFlagsSpec.md`.
 *
 * `DetailFlagId` derives from this list (see below) — there is no separate
 * union to keep in sync.
 */
export const DETAIL_FLAGS = [
  { id: "walls",          label: "Walls",         description: "City walls, fortifications, fences, retaining walls.",                      defaultValue: false },
  { id: "plazas",         label: "Plazas",        description: "Public squares, pedestrian areas, marketplaces.",                           defaultValue: false },
  { id: "terrainHugging", label: "Terrain hug",   description: "Building bases slope to follow ground instead of snapping to centroid.",  defaultValue: false },
] as const satisfies readonly DetailFlagMeta[];

/**
 * Stable identifier for a single detail flag. Derived from `DETAIL_FLAGS` so
 * a typo'd literal in MapPicker / orchestrator surfaces as a TypeScript error
 * rather than a silent UX hole.
 */
export type DetailFlagId = typeof DETAIL_FLAGS[number]["id"];

/**
 * Map of every detail flag to its current on/off state. Plumbed from
 * MapPicker → App → `importFromBbox` so the scene rebuild can branch on
 * individual flags without growing a parallel positional argument list.
 */
export type DetailFlags = Record<DetailFlagId, boolean>;

/**
 * The defaults rendered when MapPicker first mounts. Phase A: re-mounting
 * the picker resets to these values (no persistence). Persistence — if we
 * want it — is a follow-on once the toggles actually change scenes.
 *
 * `Object.fromEntries` returns `Record<string, V>` so we cast back to
 * `DetailFlags`; the cast is sound because we map directly over the readonly
 * registry.
 */
export const DEFAULT_DETAIL_FLAGS: DetailFlags = Object.fromEntries(
  DETAIL_FLAGS.map((f) => [f.id, f.defaultValue]),
) as DetailFlags;

export type ElevationProviderMeta = {
  // Typed as `string` (not `ElevationProvider`) to avoid a circular dependency:
  // ElevationProvider is derived from this registry's `id` literals below.
  // `as const satisfies` on the array keeps the literal types intact.
  id: string;
  label: string;       // shown on the segmented control
  description: string; // tooltip / accessible hint
};

/**
 * Single source of truth for the elevation data sources MapPicker exposes.
 * Each entry pairs an id with a fetcher branch in `importOrchestrator.ts` —
 * adding a future provider = one entry here + one fetcher module + one entry
 * in the orchestrator's dispatcher table.
 *
 *   - "aws-terrain-tiles" — Mapzen / Joerd mosaic hosted on AWS Open Data
 *                           (terrarium PNG tiles, ~30 m). The default: it
 *                           downloads the full-res mosaic anyway, so the
 *                           adaptive grid scales to the source resolution for
 *                           free with no quota, no API key, commercial-OK.
 *   - "open-meteo"        — Copernicus DEM GLO-30 via Open-Meteo's point API.
 *                           ~30 m. Free tier capped at 10k requests/day per IP
 *                           and ToS-restricted to non-commercial use; its
 *                           serial GET API also caps grid density on large
 *                           areas (see OPEN_METEO_MAX_GRID).
 *   - "opentopography"    — Keyed COP30/SRTM via OpenTopography, decoded +
 *                           resampled + cached server-side (Backend Phase 2,
 *                           ADR-052). Needs a Pages secret key; with no key /
 *                           any failure the client silently falls back to
 *                           aws-terrain-tiles, so behaviour degrades to today.
 *
 * `ElevationProvider` derives from this list (see below) — there is no
 * separate union to keep in sync.
 */
export const ELEVATION_PROVIDERS = [
  { id: "open-meteo",        label: "Open-Meteo", description: "Copernicus DEM GLO-30 (~30 m). Non-commercial; 10k req/day per IP; coarser on large areas." },
  { id: "aws-terrain-tiles", label: "AWS Tiles",  description: "Mapzen / Joerd mosaic on AWS Open Data (~30 m). Full resolution; no quota; commercial-OK." },
  { id: "opentopography",    label: "OpenTopography", description: "Keyed COP30/SRTM via OpenTopography, decoded + cached server-side. Needs an API key; auto-falls back to AWS Tiles if unavailable." },
] as const satisfies readonly ElevationProviderMeta[];

/**
 * Which DEM the import pipeline pulls elevation from. Plumbed from MapPicker
 * → App → `importFromBbox` → `importOrchestrator`'s dispatcher. The choice is
 * per-import (no persistence) — re-mounting MapPicker resets to the default,
 * mirroring `GenerationMode` behaviour.
 */
export type ElevationProvider = typeof ELEVATION_PROVIDERS[number]["id"];

// AWS Terrain Tiles is the default: it downloads the full-res mosaic anyway,
// so the adaptive grid (see importOrchestrator) scales to the ~30 m source
// resolution for free — no quota, no key. Open-Meteo stays selectable but is
// grid-capped on large areas because its serial point API can't scale cheaply.
export const DEFAULT_ELEVATION_PROVIDER: ElevationProvider = "aws-terrain-tiles";

export type MapSourceMeta = {
  // Typed `string` (not MapSource) for the same circular-dependency reason as
  // ElevationProviderMeta; `as const satisfies` keeps the literal `id` types
  // intact for the derived union below.
  id: string;
  label: string;       // shown on the segmented control
  description: string; // tooltip / accessible hint
};

/**
 * Single source of truth for the map-data source MapPicker exposes (Backend
 * Phase 4 introduced it for buildings; Phase 5 broadened it to the whole
 * import — ADR-052). Mirrors ELEVATION_PROVIDERS exactly: one entry here +
 * the per-layer dispatch in `importOrchestrator.ts`.
 *
 *   - "osm"      — OpenStreetMap via Overpass (today's path; the default).
 *                  Coverage is patchy in under-mapped areas.
 *   - "overture" — Overture Maps via keyless server-side PMTiles range-reads
 *                  (ADR-052). Supplies buildings + roads + water + parks +
 *                  walls from Overture; trees + monuments stay OSM (Overture
 *                  has no tree theme and only point monuments — user-locked,
 *                  BACKEND_PHASE_5 SPEC). Each layer independently falls back
 *                  to its OSM equivalent on any failure, so opting in is safe
 *                  and degrades to today.
 *
 * `MapSource` derives from this list — no separate union to keep in sync.
 * (Renamed from BUILDING_PROVIDERS in Phase 5: the selector governs every
 * Overture-supplyable layer now, not just buildings. Ids are stable.)
 */
export const MAP_SOURCES = [
  { id: "osm",      label: "OpenStreetMap", description: "All layers from OSM via Overpass (default)." },
  { id: "overture", label: "Overture",      description: "Buildings, roads, water, parks & walls from Overture Maps (keyless, server-side); trees & monuments still from OSM. Auto-falls back to OSM per layer if unavailable." },
] as const satisfies readonly MapSourceMeta[];

/**
 * Which source the import pipeline pulls map data from. Plumbed from
 * MapPicker → App → `importFromBbox` → `importOrchestrator`'s per-layer
 * dispatch. Per-import (no persistence), mirroring `ElevationProvider` /
 * `GenerationMode`.
 */
export type MapSource = typeof MAP_SOURCES[number]["id"];

// OSM stays the default — today's behaviour is byte-identical unless the user
// opts into Overture (ADR-052 / Backend Phase 4–5).
export const DEFAULT_MAP_SOURCE: MapSource = "osm";

/**
 * Pre-computed linear projection from WGS84 bbox → world XZ in metres,
 * with the origin at the bbox NW corner. World units == metres.
 *
 * Convention: +X is east, +Z is south (lat increasing → Z decreasing). The
 * camera in this codebase leans toward +Z, which puts +Z at the bottom of
 * the screen — so south sits at the bottom and north at the top, matching
 * the on-screen "N ↑" compass and the standard map orientation.
 *
 * Uses the standard equirectangular approximation
 *   metres_per_degree_lat = 110_540
 *   metres_per_degree_lon = 111_320 * cos(lat)
 * evaluated at the bbox centre latitude. Accurate to <0.5% across a
 * city-block-scale bbox (<2 km) at any latitude away from the poles.
 */
export type Projection = {
  west: number;
  north: number;
  scaleX: number; // multiply (lon - west) by this to get world X (metres)
  scaleZ: number; // multiply (north - lat) by this to get world Z (metres)
  /** Total world width covered by the projection's bbox, in metres. */
  worldWidth: number;
  /** Total world height covered by the projection's bbox, in metres. */
  worldHeight: number;
};

/** Regular grid of elevation samples covering a bbox. */
export type ElevationGrid = {
  width: number;       // number of columns
  height: number;      // number of rows
  data: Float32Array;  // row-major, [row * width + col], metres above sea level
  bbox: BBox;
};

/**
 * Road centreline — already-projected [worldX, worldZ] tuples plus the OSM
 * `highway=*` tag for downstream width selection. `class` is optional so the
 * procedural road generator (which produces unclassified centrelines) keeps
 * working without modification.
 */
export type RoadPath = {
  coords: Array<[number, number]>;
  class?: string;
};

/**
 * A polygonal landscape feature (park, forest, water body, plaza) projected
 * into world XZ. `kind` drives renderer material selection. `subKind` is only
 * meaningful for water: "large" water (seas, rivers, large ponds) carves
 * a basin into the terrain mesh; "small" water (pools, fountains) renders
 * as a flat slab at terrain height with no carving. Older scenes that
 * predate the field are treated as "large" by the carving filter.
 *
 * Plazas (Phase B, ADR-036) drape onto the terrain mesh as a flat slab with
 * a distinct stone-warm material. They never carry `subKind`.
 */
export type LandscapeArea = {
  kind: "park" | "water" | "plaza";
  subKind?: "small" | "large";
  /** Open ring (last vertex != first), CCW or CW — Three.Shape handles either. */
  ring: Array<[number, number]>;
};

/** A single tree, projected into world XZ. */
export type TreePoint = {
  x: number;
  z: number;
  /** Approximate canopy radius in metres. Falls back to a sensible default. */
  radius?: number;
};

/**
 * A wall segment projected into world XZ. Phase B (ADR-036) adds these for
 * the `barrier=wall|city_wall|fence|retaining_wall` toggle. Renderer in
 * `scene/walls.ts` extrudes one box per consecutive node pair along `path`.
 *
 * `height` falls back to 3 m when the OSM `height` tag is missing, mirroring
 * the OSM default-height convention used elsewhere in the converter chain.
 * `thickness` defaults to 0.4 m for solid walls and 0.15 m for fences.
 */
export type WallSegment = {
  id: string;
  /** Open polyline in world XZ (last vertex != first). */
  path: Array<[number, number]>;
  /** Wall height in metres. */
  height: number;
  /** Wall thickness in metres (cross-section width perpendicular to path). */
  thickness: number;
  kind: "wall" | "city_wall" | "fence" | "retaining_wall";
};

/**
 * A node-tagged monument projected into world XZ. Phase B (ADR-036) adds
 * these for the `historic=memorial|monument`, `man_made=obelisk` node tags.
 * Way-tagged towers (`man_made=tower`) flow through `osmFeaturesToBuildings`
 * with `Building.kind="tower"` instead — only true point features land here.
 *
 * Renderer in `scene/monuments.ts` draws a small obelisk (box plinth + 4-side
 * cone) at each marker, sampling terrain height for Y.
 */
export type MonumentMarker = {
  id: string;
  /** Projected world position. */
  x: number;
  z: number;
  kind: "memorial" | "monument" | "obelisk";
  /** OSM `name` tag if present — kept for future label rendering. */
  name?: string;
};

/** Everything fetched and converted for one import operation. */
export type ImportedScene = {
  buildings: Building[];
  roadPaths: RoadPath[];
  elevationGrid: ElevationGrid;
  /** Metric width of the imported area (also the terrain plane width). */
  worldWidth: number;
  /** Metric height of the imported area (also the terrain plane height). */
  worldHeight: number;
  /** Landscape polygons (parks, forests, water, plazas). Optional — older scenes lack it. */
  landscape?: LandscapeArea[];
  /** Standalone tree positions. Optional — older scenes lack it. */
  trees?: TreePoint[];
  /** Wall segments (Phase B, ADR-036). Optional — pre-Phase-B scenes lack it. */
  walls?: WallSegment[];
  /** Node-tagged monuments (Phase B, ADR-036). Optional — pre-Phase-B scenes lack it. */
  monuments?: MonumentMarker[];
  /** Source WGS84 bbox the scene was imported from. */
  bbox: BBox;
  /** Render mode chosen in MapPicker before import (ADR-034). */
  mode: GenerationMode;
  /** Human-readable place name, reverse-geocoded from the bbox centre on
   *  import. Optional — best-effort; absent when geocoding fails or for
   *  older scenes. */
  name?: string;
};

export class ImportError extends Error {
  readonly cause: unknown;
  constructor(message: string, cause?: unknown) {
    super(message);
    this.name = "ImportError";
    this.cause = cause;
  }
}
