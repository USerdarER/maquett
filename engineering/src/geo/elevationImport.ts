import { fetchWithTimeout, MAQUETT_USER_AGENT } from "./httpClient";
import type { BBox, ElevationGrid } from "./types";

// Open-Meteo elevation API — Copernicus DEM GLO-30, CORS-enabled, no API key required.
// https://open-meteo.com/en/docs/elevation-api
// GET only; URL length limits request size to ~25 coords per call (~980 chars per request).
const OPEN_METEO_ELEVATION_URL = "https://api.open-meteo.com/v1/elevation";
const BATCH_SIZE = 25;

// ---------------------------------------------------------------------------
// Adaptive grid sizing
// ---------------------------------------------------------------------------
//
// The source DEM is ~30 m globally (Copernicus GLO-30 via Open-Meteo; the Joerd
// mosaic at zoom 12 via AWS Terrain Tiles). Sampling finer than that is pure
// interpolation, not real terrain. So instead of a fixed 10×10 grid — which
// under-samples large imports badly (~220 m spacing at the 2 km bbox cap) — the
// orchestrator sizes the grid so spacing stays ~TARGET_SPACING_M regardless of
// area, clamped to keep small sites unchanged and large sites within the
// downstream-safe vertex budget.

/** Source DEM native ground resolution, metres. Finer is interpolation only. */
export const TARGET_SPACING_M = 30;
/** Floor — preserves the historical small-site grid (≤ ~300 m bboxes). */
export const MIN_GRID = 10;
/** Ceiling — 2 km / 30 ≈ 67 → 70 (≈4900 pts, within the safe downstream budget). */
export const MAX_GRID = 70;
/**
 * Open-Meteo is a serial GET API capped at BATCH_SIZE coords/request, so its
 * grid is clamped lower: 25×25 = 625 pts → ⌈625/25⌉ = 25 serial GETs (a few
 * seconds worst case) instead of ~180 at the full MAX_GRID. Still ~3× finer
 * than the old fixed 10×10 on a 2 km site.
 */
export const OPEN_METEO_MAX_GRID = 25;

// ---------------------------------------------------------------------------
// Grid sampling
// ---------------------------------------------------------------------------

type LatLon = { lat: number; lon: number };

/**
 * Build a regular cols × rows lat/lon sample grid covering the bbox.
 *
 * Row 0 sits at the NORTH edge (high lat) so that the grid layout matches the
 * world XZ convention used by `getHeightFromGrid`: world z=0 corresponds to
 * the north edge (per coordinateConvert's `+Z = south` rule), so row 0 must
 * also sit at the north edge for the bilinear lookup `fr = (z/H)*(rows-1)` to
 * map into the right elevation sample.
 */
function buildSampleGrid(bbox: BBox, cols: number, rows: number): LatLon[] {
  const points: LatLon[] = [];
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const lon = bbox.west + (col / (cols - 1)) * (bbox.east - bbox.west);
      const lat = bbox.north - (row / (rows - 1)) * (bbox.north - bbox.south);
      points.push({ lat, lon });
    }
  }
  return points;
}

/**
 * Number of grid points along one bbox axis so sample spacing stays
 * ~TARGET_SPACING_M, clamped to [MIN_GRID, maxGrid].
 *
 * `n` points span `n - 1` intervals — `buildSampleGrid` above and the AWS
 * resample loop both divide by `cols - 1` — so `+1` makes the realised spacing
 * `sideMetres / (n - 1) ≈ TARGET_SPACING_M`. Pure + exported for unit tests and
 * for the orchestrator (which passes a lower `maxGrid` for Open-Meteo).
 */
export function adaptiveGridSize(
  sideMetres: number,
  maxGrid: number = MAX_GRID,
): number {
  const n = Math.ceil(sideMetres / TARGET_SPACING_M) + 1;
  return Math.max(MIN_GRID, Math.min(maxGrid, n));
}

// ---------------------------------------------------------------------------
// Open-Meteo Elevation API
// ---------------------------------------------------------------------------

type OpenMeteoResponse = { elevation: Array<number | null> };

async function fetchBatch(
  points: LatLon[],
  elevationUrl: string = OPEN_METEO_ELEVATION_URL,
): Promise<number[]> {
  // GET with coords rounded to 5 dp (~1 m precision) to keep URLs short.
  const lats = points.map((p) => p.lat.toFixed(5)).join(",");
  const lons = points.map((p) => p.lon.toFixed(5)).join(",");
  const url = `${elevationUrl}?latitude=${lats}&longitude=${lons}`;
  const res = await fetchWithTimeout(url, {
    headers: { "User-Agent": MAQUETT_USER_AGENT },
  });
  if (!res.ok) {
    throw new Error(`Open-Meteo elevation returned HTTP ${res.status}`);
  }
  const json: unknown = await res.json();
  const data = json as OpenMeteoResponse;
  if (!Array.isArray(data.elevation)) {
    throw new Error("Unexpected Open-Meteo elevation response shape");
  }
  // Open-Meteo returns null for points outside the dataset coverage (e.g. open
  // ocean for some sources). Coerce null/undefined/NaN to 0 so they don't
  // poison the min/max range later in makeGetHeightFromGrid.
  return data.elevation.map((v) => (typeof v === "number" && Number.isFinite(v) ? v : 0));
}

/**
 * Synthesize a trivial all-zeros elevation grid for Flat generation mode.
 * Two cells per axis is the minimum the bilinear sampler in
 * `makeGetHeightFromGrid` accepts — enough to make `getHeight(x, z)` return
 * 0 everywhere without dragging an Open-Meteo round-trip into a path the
 * renderer would throw away anyway.
 */
export function flatElevationGrid(bbox: BBox): ElevationGrid {
  return {
    width: 2,
    height: 2,
    data: new Float32Array(4),
    bbox,
  };
}

/**
 * Fetch a cols × rows elevation grid for the given bbox.
 * Uses Open-Meteo backed by Copernicus DEM GLO-30 (~2 m vertical accuracy).
 * Default 10 × 10 = 100 points → 4 GET requests at 25 points each (~980 chars/URL).
 * Resolution is ~20 m sample spacing at 200 m scale — adequate for massing studies.
 */
export async function fetchElevationGrid(
  bbox: BBox,
  cols = 10,
  rows = 10,
  elevationUrl: string = OPEN_METEO_ELEVATION_URL,
): Promise<ElevationGrid> {
  const t0 = performance.now();
  const points = buildSampleGrid(bbox, cols, rows);
  const elevations: number[] = [];

  let batchIdx = 0;
  for (let i = 0; i < points.length; i += BATCH_SIZE) {
    const batch = points.slice(i, i + BATCH_SIZE);
    const tBatch = performance.now();
    const results = await fetchBatch(batch, elevationUrl);
    console.log(
      `[perf elevation] batch ${++batchIdx} (${batch.length} pts): ${(performance.now() - tBatch).toFixed(0)}ms`,
    );
    elevations.push(...results);
  }

  console.log(
    `[perf elevation] grid total ${points.length} pts in ${batchIdx} serial batches: ${(performance.now() - t0).toFixed(0)}ms`,
  );

  return {
    width: cols,
    height: rows,
    data: new Float32Array(elevations),
    bbox,
  };
}

// ---------------------------------------------------------------------------
// Grid → getHeight function
// ---------------------------------------------------------------------------

/**
 * Return a function with the same signature as terrain.ts's `getHeight(x, z)`
 * backed by bilinear interpolation over the fetched elevation grid.
 *
 * `x` and `z` are world metres in [0, worldWidth] × [0, worldHeight].
 * Returned height is also in metres above the lowest sampled point in the
 * grid (so the terrain "rests" on Y=0 at its lowest point), unscaled — 1
 * world unit == 1 metre throughout. A flat city block reads as flat; an
 * alpine valley reads as an alpine valley.
 *
 * Edge values are clamped so out-of-bounds samples return the nearest edge.
 */
export function makeGetHeightFromGrid(
  grid: ElevationGrid,
  worldWidth: number,
  worldHeight: number,
): (x: number, z: number) => number {
  const { width, height, data } = grid;

  // Find elevation range. Defensive: skip non-finite values and fall back to
  // a flat surface if the entire grid is unusable.
  let minElev = Infinity;
  for (let i = 0; i < data.length; i++) {
    const v = data[i];
    if (!Number.isFinite(v)) continue;
    if (v < minElev) minElev = v;
  }
  if (!Number.isFinite(minElev)) minElev = 0;

  const safeW = Math.max(1, worldWidth);
  const safeH = Math.max(1, worldHeight);

  function sample(col: number, row: number): number {
    const c = Math.max(0, Math.min(width - 1, col));
    const r = Math.max(0, Math.min(height - 1, row));
    return data[r * width + c];
  }

  return function getHeightFromGrid(x: number, z: number): number {
    // Map world metres → fractional grid indices.
    const fc = (x / safeW) * (width - 1);
    const fr = (z / safeH) * (height - 1);

    const c0 = Math.floor(fc);
    const c1 = c0 + 1;
    const r0 = Math.floor(fr);
    const r1 = r0 + 1;

    const tc = fc - c0;
    const tr = fr - r0;

    const h00 = sample(c0, r0);
    const h10 = sample(c1, r0);
    const h01 = sample(c0, r1);
    const h11 = sample(c1, r1);

    const h0 = h00 + (h10 - h00) * tc;
    const h1 = h01 + (h11 - h01) * tc;
    const elevMetres = h0 + (h1 - h0) * tr;

    return elevMetres - minElev;
  };
}
