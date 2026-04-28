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
 * Orchestrate all three geo fetches for a bounding box and assemble an
 * ImportedScene ready to dispatch into the editor state.
 *
 * Fetch order:
 *   1. elevationGrid  — 4 GET requests to Open-Meteo (10×10 grid, 25 pts/request)
 *   2. osmData        — one POST to Overpass API
 *
 * A single Projection is derived from the bbox and shared with all converters
 * so coordinate mapping is consistent throughout.
 *
 * Throws ImportError with a human-readable message on any failure.
 */
export async function importFromBbox(bbox: BBox): Promise<ImportedScene> {
  const proj = bboxToProjection(bbox);

  let elevationGrid;
  try {
    elevationGrid = await fetchElevationGrid(bbox);
  } catch (err) {
    throw new ImportError(
      isTimeoutError(err)
        ? "Elevation request timed out. Try a smaller area or try again later."
        : "Could not fetch elevation data. Check your connection and try again.",
      err,
    );
  }

  let osmData;
  try {
    osmData = await fetchOsmData(bbox);
  } catch (err) {
    throw new ImportError(
      isTimeoutError(err)
        ? "OpenStreetMap request timed out. Try a smaller area or try again later."
        : "Could not fetch map data from OpenStreetMap. Check your connection and try again.",
      err,
    );
  }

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
