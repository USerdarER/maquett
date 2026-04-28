import { bboxToProjection } from "./coordinateConvert";
import { fetchElevationGrid } from "./elevationImport";
import { isTimeoutError } from "./httpClient";
import {
  fetchOsmData,
  osmFeaturesToBuildings,
  osmFeaturesToRoadPaths,
  osmFeaturesToLandscape,
  osmFeaturesToTrees,
} from "./osmImport";
import { ImportError } from "./types";
import type { BBox, ImportedScene } from "./types";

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
  onProgress?: (step: ImportStep) => void,
): Promise<ImportedScene> {
  const proj = bboxToProjection(bbox);

  onProgress?.("elevation");

  // Each fetch carries its own catch → ImportError transform so whichever
  // promise loses the Promise.all race surfaces a user-readable message.
  // Attaching .catch up-front also means a late rejection on the loser
  // never bubbles up as an unhandled promise rejection.
  const elevationPromise = fetchElevationGrid(bbox).catch((err) => {
    throw new ImportError(
      isTimeoutError(err)
        ? "Elevation request timed out. Try a smaller area or try again later."
        : "Could not fetch elevation data. Check your connection and try again.",
      err,
    );
  });
  const osmPromise = fetchOsmData(bbox).catch((err) => {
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
    () => onProgress?.("osm"),
    () => {},
  );

  const [elevationGrid, osmData] = await Promise.all([elevationPromise, osmPromise]);

  onProgress?.("building");

  const buildings = osmFeaturesToBuildings(osmData, proj);
  const roadPaths = osmFeaturesToRoadPaths(osmData, proj);
  const landscape = osmFeaturesToLandscape(osmData, proj);
  const trees = osmFeaturesToTrees(osmData, proj);

  return {
    buildings,
    roadPaths,
    elevationGrid,
    worldWidth: proj.worldWidth,
    worldHeight: proj.worldHeight,
    landscape,
    trees,
    bbox,
  };
}
