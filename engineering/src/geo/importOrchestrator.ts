import { bboxToProjection } from "./coordinateConvert";
import {
  adaptiveGridSize,
  flatElevationGrid,
  MAX_GRID,
  OPEN_METEO_MAX_GRID,
} from "./elevationImport";
import {
  fetchAwsTerrainElevationGridViaApi,
  fetchElevationGridViaApi,
  fetchOpenTopographyElevationGridViaApi,
  fetchOsmDataViaApi,
  fetchOvertureBuildingsViaApi,
  fetchOvertureRoadsViaApi,
  fetchOvertureBaseViaApi,
} from "./apiClient";
import {
  overtureFeaturesToBuildings,
  type OvertureBuildingFeature,
  type OvertureBuildingPartFeature,
} from "./overtureImport";
import {
  overtureFeaturesToRoadPaths,
  type OvertureRoadFeature,
} from "./overtureRoadsImport";
import {
  overtureFeaturesToLandscape,
  type OvertureAreaFeature,
} from "./overtureLandscapeImport";
import {
  overtureFeaturesToWalls,
  type OvertureWallFeature,
} from "./overtureWallsImport";
import { isTimeoutError } from "./httpClient";
import {
  osmFeaturesToBuildings,
  osmFeaturesToRoadPaths,
  osmFeaturesToLandscape,
  osmFeaturesToTrees,
  osmFeaturesToWalls,
  osmFeaturesToMonumentMarkers,
} from "./osmImport";
import {
  DEFAULT_MAP_SOURCE,
  DEFAULT_DETAIL_FLAGS,
  DEFAULT_ELEVATION_PROVIDER,
  DEFAULT_GENERATION_MODE,
  ImportError,
} from "./types";
import type {
  BBox,
  MapSource,
  DetailFlags,
  ElevationGrid,
  ElevationProvider,
  GenerationMode,
  ImportedScene,
} from "./types";

/**
 * Dispatcher table — `elevationProvider` → fetcher. Adding a future provider
 * is a one-line entry here plus one new module under `./geo/` returning the
 * same `ElevationGrid` shape. The `Record<ElevationProvider, …>` constraint
 * forces TypeScript to flag a missing branch the moment a new id lands in
 * `ELEVATION_PROVIDERS` (see types.ts).
 */
const ELEVATION_FETCHERS: Record<
  ElevationProvider,
  (bbox: BBox, cols: number, rows: number) => Promise<ElevationGrid>
> = {
  "open-meteo": fetchElevationGridViaApi,
  "aws-terrain-tiles": fetchAwsTerrainElevationGridViaApi,
  opentopography: fetchOpenTopographyElevationGridViaApi,
};

/**
 * Coarse progress phase reported back to the UI while an import is running.
 *
 *   "elevation" — both fetches kicked off; elevation typically pending.
 *   "osm"       — elevation has resolved; OSM may still be in flight.
 *   "building"  — both fetches resolved; converting features → scene.
 *
 * Banner labels and step counters live in the consumer (App.tsx).
 */
export type ImportStep = "elevation" | "osm" | "building";

/**
 * Optional knobs for `importFromBbox`. An options bag (rather than positional
 * defaults) keeps the call site self-documenting and avoids the silent
 * "forgot to pass mode → got 3D" trap that a third positional default invites.
 */
export type ImportFromBboxOptions = {
  /** Coarse progress callback — see `ImportStep`. */
  onProgress?: (step: ImportStep) => void;
  /** Generation mode (3D / Flat). Defaults to `DEFAULT_GENERATION_MODE`. */
  mode?: GenerationMode;
  /**
   * Per-feature detail toggles chosen in MapPicker. The remaining toggles
   * (`walls` / `plazas` / `terrainHugging`) gate extra Overpass query
   * segments and renderer branches. Landmarks + monuments were dropped in
   * ADR-040 — both are now always-on, mirroring the always-on courtyards
   * pattern from ADR-039. Roof shapes were dropped in ADR-041.
   *
   * Optional with `DEFAULT_DETAIL_FLAGS` fallback so headless / programmatic
   * callers (tests, future scripted imports) get the documented defaults
   * without having to construct a record by hand.
   */
  detail?: DetailFlags;
  /**
   * Which DEM the elevation grid is fetched from. Routes through the
   * `ELEVATION_FETCHERS` dispatcher above. Defaults to
   * `DEFAULT_ELEVATION_PROVIDER` (AWS Terrain Tiles) — it already downloads the
   * full-resolution mosaic, so the adaptive grid (below) scales for free with
   * no quota or key. Open-Meteo is the opt-in fallback; its serial GET API
   * caps the grid at `OPEN_METEO_MAX_GRID` so a large area stays responsive.
   *
   * Flat-mode imports skip elevation entirely; this option is ignored when
   * `mode === "flat"`.
   */
  elevationProvider?: ElevationProvider;
  /**
   * Which source the import pulls map data from (Backend Phase 4 introduced it
   * for buildings; Phase 5 broadened it to roads / water / parks / walls —
   * ADR-052). Defaults to `DEFAULT_MAP_SOURCE` ("osm") — today's behaviour
   * byte-identical. `"overture"` fetches the Overture buildings / roads / base
   * endpoints in parallel with the always-needed OSM fetch (OSM still supplies
   * trees + monuments, which Overture has no theme for); on ANY Overture
   * failure each layer independently falls back to the OSM equivalent already
   * fetched — zero extra wall-clock, never blocks the import.
   */
  mapSource?: MapSource;
};

/**
 * Orchestrate all geo fetches for a bounding box and assemble an
 * ImportedScene ready to dispatch into the editor state.
 *
 * Fetch plan:
 *   - elevationGrid → routed through ELEVATION_FETCHERS by `elevationProvider`.
 *                      Grid dimensions are adaptive: `adaptiveGridSize` keeps
 *                      sample spacing ~TARGET_SPACING_M (~30 m) regardless of
 *                      bbox size, clamped to [MIN_GRID, MAX_GRID] for AWS and
 *                      the lower OPEN_METEO_MAX_GRID for Open-Meteo's serial API.
 *   - osmData       → one POST to Overpass API
 *   The elevation and OSM fetches are independent and run in parallel via
 *   Promise.all, cutting wall-clock by ~30-50% versus sequential awaits.
 *
 * A single Projection is derived from the bbox and shared with all converters
 * so coordinate mapping is consistent throughout.
 *
 * `onProgress` is optional — when provided it fires at coarse phase
 * boundaries (see `ImportStep`). The callback may run multiple times for
 * the same step in pathological cases (e.g. retry); the consumer should
 * treat it as last-write-wins.
 *
 * Throws ImportError with a human-readable message on any failure.
 */
export async function importFromBbox(
  bbox: BBox,
  options: ImportFromBboxOptions = {},
): Promise<ImportedScene> {
  const {
    onProgress,
    mode = DEFAULT_GENERATION_MODE,
    detail = DEFAULT_DETAIL_FLAGS,
    elevationProvider = DEFAULT_ELEVATION_PROVIDER,
    mapSource = DEFAULT_MAP_SOURCE,
  } = options;
  const tTotal = performance.now();
  const proj = bboxToProjection(bbox);

  // Size the elevation grid from the bbox's real-world metres so sample
  // spacing stays ~TARGET_SPACING_M regardless of area (vs. the old fixed
  // 10×10 that under-sampled large imports). Open-Meteo's serial GET API gets
  // a lower cap so a big area doesn't fan out into ~180 sequential requests;
  // AWS already has the full-res mosaic in memory so the full grid is free.
  const maxGrid =
    elevationProvider === "open-meteo" ? OPEN_METEO_MAX_GRID : MAX_GRID;
  const elevCols = adaptiveGridSize(proj.worldWidth, maxGrid);
  const elevRows = adaptiveGridSize(proj.worldHeight, maxGrid);

  onProgress?.("elevation");

  // Each fetch carries its own catch → ImportError transform so whichever
  // promise loses the Promise.all race surfaces a user-readable message.
  // Attaching .catch up-front also means a late rejection on the loser
  // never bubbles up as an unhandled promise rejection.
  //
  // Flat mode skips the elevation fetch entirely — the renderer ignores
  // `elevationGrid` on flat scenes, so the 4 Open-Meteo GETs would be
  // discarded work *and* a single point of failure (a 429 / outage would
  // block a Flat import that doesn't need elevation data at all).
  const tElevation = performance.now();
  const elevationPromise: Promise<ElevationGrid> =
    mode === "flat"
      ? Promise.resolve(flatElevationGrid(bbox))
      : ELEVATION_FETCHERS[elevationProvider](bbox, elevCols, elevRows).catch((err) => {
          throw new ImportError(
            isTimeoutError(err)
              ? "Elevation request timed out. Try a smaller area or try again later."
              : "Could not fetch elevation data. Check your connection and try again.",
            err,
          );
        });
  const tOsm = performance.now();
  const osmPromise = fetchOsmDataViaApi(bbox, detail).catch((err) => {
    throw new ImportError(
      isTimeoutError(err)
        ? "OpenStreetMap request timed out. Try a smaller area or try again later."
        : "Could not fetch map data from OpenStreetMap. Check your connection and try again.",
      err,
    );
  });

  // Backend Phase 4/5: when Overture is the chosen source, fetch its layers in
  // parallel with the always-needed OSM fetch (OSM still supplies trees +
  // monuments, which Overture has no theme for, and is the per-layer fallback).
  // ANY failure (incl. timeout) resolves to null so THAT layer alone falls
  // back to its OSM equivalent already in hand — zero extra wall-clock, never
  // blocks the import. An empty array is a valid Overture result (nothing in
  // this bbox) and is respected — no fallback (same rule as Phase 4 buildings).
  const overtureOn = mapSource === "overture";
  const overtureLayer = <T,>(
    label: string,
    fetcher: (b: BBox) => Promise<T>,
  ): Promise<T | null> =>
    overtureOn
      ? fetcher(bbox).catch((err) => {
          console.warn(`[import] Overture ${label} unavailable — using OSM`, err);
          return null;
        })
      : Promise.resolve(null);

  const overtureBuildingsPromise: Promise<{
    features: OvertureBuildingFeature[];
    parts: OvertureBuildingPartFeature[];
  } | null> = overtureLayer("buildings", fetchOvertureBuildingsViaApi);
  const overtureRoadsPromise: Promise<OvertureRoadFeature[] | null> =
    overtureLayer("roads", fetchOvertureRoadsViaApi);
  const overtureBasePromise: Promise<{
    landscape: OvertureAreaFeature[];
    walls: OvertureWallFeature[];
  } | null> = overtureLayer("base (landscape + walls)", fetchOvertureBaseViaApi);

  // Side effect: advance the banner to "osm" the moment elevation resolves
  // (OSM may still be in flight — that's fine; the step is a phase marker,
  // not a per-request counter). The inner .catch is a no-op so this side
  // effect never triggers an unhandled rejection — Promise.all below owns
  // the error path.
  elevationPromise.then(
    () => {
      console.log(`[perf import] elevation: ${(performance.now() - tElevation).toFixed(0)}ms`);
      onProgress?.("osm");
    },
    () => {},
  );
  osmPromise.then(
    () => console.log(`[perf import] osm: ${(performance.now() - tOsm).toFixed(0)}ms`),
    () => {},
  );

  const [
    elevationGrid,
    osmData,
    overtureBuildings,
    overtureRoads,
    overtureBase,
  ] = await Promise.all([
    elevationPromise,
    osmPromise,
    overtureBuildingsPromise,
    overtureRoadsPromise,
    overtureBasePromise,
  ]);

  onProgress?.("building");

  const tConvert = performance.now();

  // Per layer: a non-null Overture result is used (an EMPTY array is a valid
  // result — nothing in this bbox — and is respected, NOT a fallback trigger);
  // null means not-requested or the layer's fetch failed → the OSM equivalent
  // already in hand. Trees + monuments are always OSM (Overture has no tree
  // theme and only differently-typed point monuments — BACKEND_PHASE_5 SPEC,
  // user-locked hybrid; OSM is fetched every import anyway, so zero-cost).
  // Phase 6: Overture now also carries `parts` (Simple-3D stacked massing);
  // `overtureFeaturesToBuildings` runs the same cover-test the OSM path uses.
  // An empty `{features:[],parts:[]}` is still a valid Overture result (no
  // fallback); null means the layer's fetch failed → OSM (which does its own
  // Simple-3D assembly).
  const tBuildings = performance.now();
  const buildings = overtureBuildings
    ? overtureFeaturesToBuildings(
        overtureBuildings.features,
        overtureBuildings.parts,
        proj,
      )
    : osmFeaturesToBuildings(osmData, proj, detail);
  console.log(`[perf import] ${overtureBuildings ? "overture" : "osm"}→buildings: ${(performance.now() - tBuildings).toFixed(0)}ms (${buildings.length} buildings)`);

  const tRoads = performance.now();
  const roadPaths = overtureRoads
    ? overtureFeaturesToRoadPaths(overtureRoads, proj)
    : osmFeaturesToRoadPaths(osmData, proj);
  console.log(`[perf import] ${overtureRoads ? "overture" : "osm"}→roads: ${(performance.now() - tRoads).toFixed(0)}ms (${roadPaths.length} paths)`);

  const tLandscape = performance.now();
  const landscape = overtureBase
    ? overtureFeaturesToLandscape(overtureBase.landscape, proj, detail)
    : osmFeaturesToLandscape(osmData, proj, detail);
  console.log(`[perf import] ${overtureBase ? "overture" : "osm"}→landscape: ${(performance.now() - tLandscape).toFixed(0)}ms (${landscape.length} areas)`);

  const tTrees = performance.now();
  const trees = osmFeaturesToTrees(osmData, proj);
  console.log(`[perf import] osm→trees: ${(performance.now() - tTrees).toFixed(0)}ms (${trees.length} trees)`);

  // ADR-038: walls keep their import-time toggle. When on, the source follows
  // the map-data source (Overture base barriers, else OSM). ADR-040: monument
  // markers are unconditional — and always OSM (Overture-gap, see above).
  const tWalls = performance.now();
  const walls = detail.walls
    ? overtureBase
      ? overtureFeaturesToWalls(overtureBase.walls, proj)
      : osmFeaturesToWalls(osmData, proj)
    : [];
  console.log(`[perf import] ${detail.walls ? (overtureBase ? "overture" : "osm") : "skip"}→walls: ${(performance.now() - tWalls).toFixed(0)}ms (${walls.length} segments)`);

  const tMonuments = performance.now();
  const monuments = osmFeaturesToMonumentMarkers(osmData, proj);
  console.log(`[perf import] osm→monuments: ${(performance.now() - tMonuments).toFixed(0)}ms (${monuments.length} markers)`);

  console.log(`[perf import] convert (6 passes serial): ${(performance.now() - tConvert).toFixed(0)}ms`);
  console.log(`[perf import] orchestrator total: ${(performance.now() - tTotal).toFixed(0)}ms`);

  return {
    buildings,
    roadPaths,
    elevationGrid,
    worldWidth: proj.worldWidth,
    worldHeight: proj.worldHeight,
    landscape,
    trees,
    walls,
    monuments,
    bbox,
    mode,
  };
}
