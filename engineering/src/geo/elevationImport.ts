import type { BBox, ElevationGrid, Projection } from "./types";

// Open-Meteo elevation API — Copernicus DEM GLO-30, CORS-enabled, no API key required.
// https://open-meteo.com/en/docs/elevation-api
// GET only; URL length limits request size to ~25 coords per call (~980 chars per request).
const OPEN_METEO_ELEVATION_URL = "https://api.open-meteo.com/v1/elevation";
const BATCH_SIZE = 25;

// ---------------------------------------------------------------------------
// Grid sampling
// ---------------------------------------------------------------------------

type LatLon = { lat: number; lon: number };

/** Build a regular cols × rows lat/lon sample grid covering the bbox. */
function buildSampleGrid(bbox: BBox, cols: number, rows: number): LatLon[] {
  const points: LatLon[] = [];
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const lon = bbox.west + (col / (cols - 1)) * (bbox.east - bbox.west);
      const lat = bbox.south + (row / (rows - 1)) * (bbox.north - bbox.south);
      points.push({ lat, lon });
    }
  }
  return points;
}

// ---------------------------------------------------------------------------
// Open-Meteo Elevation API
// ---------------------------------------------------------------------------

type OpenMeteoResponse = { elevation: Array<number | null> };

async function fetchBatch(points: LatLon[]): Promise<number[]> {
  // GET with coords rounded to 5 dp (~1 m precision) to keep URLs short.
  const lats = points.map((p) => p.lat.toFixed(5)).join(",");
  const lons = points.map((p) => p.lon.toFixed(5)).join(",");
  const url = `${OPEN_METEO_ELEVATION_URL}?latitude=${lats}&longitude=${lons}`;
  const res = await fetch(url);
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
 * Fetch a cols × rows elevation grid for the given bbox.
 * Uses Open-Meteo backed by Copernicus DEM GLO-30 (~2 m vertical accuracy).
 * Default 10 × 10 = 100 points → 4 GET requests at 25 points each (~980 chars/URL).
 * Resolution is ~20 m sample spacing at 200 m scale — adequate for massing studies.
 */
export async function fetchElevationGrid(
  bbox: BBox,
  cols = 10,
  rows = 10,
): Promise<ElevationGrid> {
  const points = buildSampleGrid(bbox, cols, rows);
  const elevations: number[] = [];

  for (let i = 0; i < points.length; i += BATCH_SIZE) {
    const batch = points.slice(i, i + BATCH_SIZE);
    const results = await fetchBatch(batch);
    elevations.push(...results);
  }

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
 * Elevation is normalised: the minimum elevation in the grid becomes 0, and
 * the range is scaled so the terrain feels similar in vertical proportion to
 * the procedural noise (whose typical range is ~12 world units over 100 m).
 *
 * Edge values are clamped to avoid NaN at x=0 / x=100 / z=0 / z=100.
 */
export function makeGetHeightFromGrid(
  grid: ElevationGrid,
  _proj: Projection,
): (x: number, z: number) => number {
  const { width, height, data } = grid;

  // Find elevation range for normalisation. Defensive: skip non-finite values
  // and fall back to a flat surface if the entire grid is unusable.
  let minElev = Infinity;
  let maxElev = -Infinity;
  for (let i = 0; i < data.length; i++) {
    const v = data[i];
    if (!Number.isFinite(v)) continue;
    if (v < minElev) minElev = v;
    if (v > maxElev) maxElev = v;
  }
  if (!Number.isFinite(minElev) || !Number.isFinite(maxElev)) {
    minElev = 0;
    maxElev = 0;
  }
  const elevRange = maxElev - minElev;
  // Target ~8 world units of vertical range (matches noise terrain feel)
  const targetRange = 8;
  const scale = elevRange > 0 ? targetRange / elevRange : 0;

  function sample(col: number, row: number): number {
    // Clamp to grid boundaries
    const c = Math.max(0, Math.min(width - 1, col));
    const r = Math.max(0, Math.min(height - 1, row));
    return data[r * width + c];
  }

  return function getHeightFromGrid(x: number, z: number): number {
    // x and z are in 0–100 world space; map to fractional grid indices
    const fc = (x / 100) * (width - 1);
    const fr = (z / 100) * (height - 1);

    const c0 = Math.floor(fc);
    const c1 = c0 + 1;
    const r0 = Math.floor(fr);
    const r1 = r0 + 1;

    const tc = fc - c0; // fractional part for column interpolation
    const tr = fr - r0; // fractional part for row interpolation

    // Bilinear interpolation
    const h00 = sample(c0, r0);
    const h10 = sample(c1, r0);
    const h01 = sample(c0, r1);
    const h11 = sample(c1, r1);

    const h0 = h00 + (h10 - h00) * tc;
    const h1 = h01 + (h11 - h01) * tc;
    const elevMetres = h0 + (h1 - h0) * tr;

    return (elevMetres - minElev) * scale;
  };
}
