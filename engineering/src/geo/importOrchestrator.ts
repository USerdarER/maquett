import { bboxToProjection } from "./coordinateConvert";
import { fetchElevationGrid } from "./elevationImport";
import { isTimeoutError } from "./httpClient";
import {
  fetchOsmData,
  osmFeaturesToBuildings,
  osmFeaturesToRoadPaths,
  osmFeaturesToLandscape,
  osmFeaturesToTrees,
  osmFeaturesToWalls,
  osmFeaturesToMonumentMarkers,
} from "./osmImport";
import {
  DEFAULT_DETAIL_FLAGS,
  DEFAULT_GENERATION_MODE,
  ImportError,
} from "./types";
import type { BBox, DetailFlags, GenerationMode, ImportedScene } from "./types";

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
   * Per-feature detail toggles chosen in MapPicker. Phase B (this commit):
   * `landmarks` / `monuments` / `walls` / `plazas` gate extra Overpass query
   * segments AND drive renderer branching (kind discriminator on buildings,
   * new `walls` + `monuments` arrays in the returned scene, plaza branch in
   * landscape). Phase C reads `roofShapes` / `terrainHugging`. (Courtyards
   * was promoted out of the flags in ADR-039 — always on now.)
   * See ADR-036.
   *
   * Optional with `DEFAULT_DETAIL_FLAGS` fallback so headless / programmatic
   * callers (tests, future scripted imports) get the documented defaults
   * without having to construct a record by hand.
   */
  detail?: DetailFlags;
};

/**
 * Orchestrate all geo fetches for a bounding box and assemble an
 * ImportedScene ready to dispatch into the editor state.
 *
 * Fetch plan:
 *   - elevationGrid → 4 GET requests to Open-Meteo (10×10 grid, 25 pts/request)
 *   - osmData       → one POST to Overpass API
 *   The two are independent and run in parallel via Promise.all, cutting
 *   wall-clock by ~30-50% versus the previous sequential awaits.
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
  } = options;
  const tTotal = performance.now();
  const proj = bboxToProjection(bbox);

  onProgress?.("elevation");

  // Each fetch carries its own catch → ImportError transform so whichever
  // promise loses the Promise.all race surfaces a user-readable message.
  // Attaching .catch up-front also means a late rejection on the loser
  // never bubbles up as an unhandled promise rejection.
  const tElevation = performance.now();
  const elevationPromise = fetchElevationGrid(bbox).catch((err) => {
    throw new ImportError(
      isTimeoutError(err)
        ? "Elevation request timed out. Try a smaller area or try again later."
        : "Could not fetch elevation data. Check your connection and try again.",
      err,
    );
  });
  const tOsm = performance.now();
  const osmPromise = fetchOsmData(bbox, detail).catch((err) => {
    throw new ImportError(
      isTimeoutError(err)
        ? "OpenStreetMap request timed out. Try a smaller area or try again later."
        : "Could not fetch map data from OpenStreetMap. Check your connection and try again.",
      err,
    );
  });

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

  const [elevationGrid, osmData] = await Promise.all([elevationPromise, osmPromise]);

  onProgress?.("building");

  const tConvert = performance.now();
  const tBuildings = performance.now();
  const buildings = osmFeaturesToBuildings(osmData, proj, detail);
  console.log(`[perf import] osm→buildings: ${(performance.now() - tBuildings).toFixed(0)}ms (${buildings.length} buildings)`);

  const tRoads = performance.now();
  const roadPaths = osmFeaturesToRoadPaths(osmData, proj);
  console.log(`[perf import] osm→roads: ${(performance.now() - tRoads).toFixed(0)}ms (${roadPaths.length} paths)`);

  const tLandscape = performance.now();
  const landscape = osmFeaturesToLandscape(osmData, proj, detail);
  console.log(`[perf import] osm→landscape: ${(performance.now() - tLandscape).toFixed(0)}ms (${landscape.length} areas)`);

  const tTrees = performance.now();
  const trees = osmFeaturesToTrees(osmData, proj);
  console.log(`[perf import] osm→trees: ${(performance.now() - tTrees).toFixed(0)}ms (${trees.length} trees)`);

  // Phase B (ADR-036): walls / monument-marker converters are gated on the
  // matching toggle. OFF imports skip the linear scan entirely — though it's
  // cheap (single pass over `elements`), the empty array signals to TopoModel
  // that no group needs to be built.
  const tWalls = performance.now();
  const walls = detail.walls ? osmFeaturesToWalls(osmData, proj) : [];
  console.log(`[perf import] osm→walls: ${(performance.now() - tWalls).toFixed(0)}ms (${walls.length} segments)`);

  const tMonuments = performance.now();
  const monuments = detail.monuments
    ? osmFeaturesToMonumentMarkers(osmData, proj)
    : [];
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
