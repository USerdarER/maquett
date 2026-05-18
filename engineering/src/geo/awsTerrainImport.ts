import { fetchWithTimeout, MAQUETT_USER_AGENT } from "./httpClient";
import type { BBox, ElevationGrid } from "./types";

// AWS Terrain Tiles — Joerd / Mapzen DEM mosaic hosted on AWS Open Data.
// Terrarium PNG encoding: height_metres = (R*256 + G + B/256) - 32768. No API
// key, no quota, commercial use OK forever; attribution required (see
// MapPicker's attribution paragraph for the swap-in line).
//
// Spec: https://github.com/tilezen/joerd/blob/master/docs/formats.md#terrarium
// Bucket: https://registry.opendata.aws/terrain-tiles/
const AWS_TERRAIN_TILES_URL = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium";

// Slippy tile pixel size — fixed for terrarium tiles. Exported through helpers
// only; callers go through bilinearSampleMosaic / lonLatToFractionalPixel and
// never index pixels themselves.
const TILE_SIZE = 256;

// z=12 hits ~30 m ground resolution at mid-latitudes per Joerd's ground-res
// table — i.e. the DEM's true source resolution. The adaptive grid
// (`adaptiveGridSize`, ~30 m target) samples at that density, so the full-res
// mosaic is preserved rather than downsampled to a token 10×10. At the 2 km ×
// 2 km bbox hard cap, the worst case is ≤ ~6×6 tiles even at high latitudes —
// bounded memory (~9 MB transient).
const ZOOM = 12;

// ---------------------------------------------------------------------------
// Pure helpers — exported for unit testing
// ---------------------------------------------------------------------------

/**
 * Standard slippy-map tile coordinates for a lon/lat at zoom `z`. y increases
 * southward (row 0 at the top of the world). Pure function — no I/O.
 */
export function lonLatToTile(
  lon: number,
  lat: number,
  z: number,
): { x: number; y: number } {
  const n = Math.pow(2, z);
  const x = Math.floor(((lon + 180) / 360) * n);
  const latRad = (lat * Math.PI) / 180;
  const y = Math.floor(
    ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n,
  );
  return { x, y };
}

/**
 * Minimal inclusive tile rectangle covering `bbox` at zoom `z`. Slippy y
 * increases southward, so the northern edge produces the smaller y and the
 * southern edge the larger one.
 */
export function bboxToTileRange(
  bbox: BBox,
  z: number,
): { xMin: number; xMax: number; yMin: number; yMax: number } {
  const nw = lonLatToTile(bbox.west, bbox.north, z);
  const se = lonLatToTile(bbox.east, bbox.south, z);
  return { xMin: nw.x, xMax: se.x, yMin: nw.y, yMax: se.y };
}

/** Decode one terrarium-encoded RGB pixel to metres above sea level. */
export function decodeTerrariumPixel(r: number, g: number, b: number): number {
  return r * 256 + g + b / 256 - 32768;
}

/**
 * Map (lon, lat) at zoom `z` to its fractional pixel position inside a mosaic
 * anchored at tile (xMin, yMin) — i.e. the mosaic's (0, 0) pixel is the
 * top-left of tile (xMin, yMin). The floor of each component is the integer
 * pixel; the fraction drives bilinear interpolation downstream.
 */
export function lonLatToFractionalPixel(
  lon: number,
  lat: number,
  z: number,
  xMin: number,
  yMin: number,
  tileSize: number = TILE_SIZE,
): { px: number; py: number } {
  const n = Math.pow(2, z);
  const xTile = ((lon + 180) / 360) * n;
  const latRad = (lat * Math.PI) / 180;
  const yTile =
    ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n;
  return {
    px: (xTile - xMin) * tileSize,
    py: (yTile - yMin) * tileSize,
  };
}

/**
 * Bilinear-sample a row-major Float32Array mosaic of decoded elevations at
 * fractional pixel coordinates. Out-of-bounds samples clamp to the nearest
 * edge — callers already sit inside the tile range, so clamping only ever
 * fires on the exclusive far edge of the south/east tile.
 */
export function bilinearSampleMosaic(
  mosaic: Float32Array,
  width: number,
  height: number,
  px: number,
  py: number,
): number {
  const x = Math.max(0, Math.min(width - 1, px));
  const y = Math.max(0, Math.min(height - 1, py));
  const x0 = Math.floor(x);
  const x1 = Math.min(width - 1, x0 + 1);
  const y0 = Math.floor(y);
  const y1 = Math.min(height - 1, y0 + 1);
  const tx = x - x0;
  const ty = y - y0;
  const h00 = mosaic[y0 * width + x0];
  const h10 = mosaic[y0 * width + x1];
  const h01 = mosaic[y1 * width + x0];
  const h11 = mosaic[y1 * width + x1];
  const h0 = h00 + (h10 - h00) * tx;
  const h1 = h01 + (h11 - h01) * tx;
  return h0 + (h1 - h0) * ty;
}

// ---------------------------------------------------------------------------
// Tile fetch + PNG decode
// ---------------------------------------------------------------------------

async function fetchTilePng(
  z: number,
  x: number,
  y: number,
  tilesBaseUrl: string = AWS_TERRAIN_TILES_URL,
): Promise<Blob> {
  const url = `${tilesBaseUrl}/${z}/${x}/${y}.png`;
  const res = await fetchWithTimeout(url, {
    headers: { "User-Agent": MAQUETT_USER_AGENT },
  });
  if (!res.ok) {
    throw new Error(
      `AWS Terrain Tiles returned HTTP ${res.status} for tile ${z}/${x}/${y}`,
    );
  }
  return res.blob();
}

/**
 * Decode a terrarium PNG blob to a 256×256 Float32Array of metres (row-major).
 * Uses browser-native createImageBitmap + OffscreenCanvas → ImageData — both
 * widely available in evergreen browsers, neither present in jsdom (so the
 * end-to-end decode is only exercised in the browser; unit tests cover the
 * pure decode/sample math separately).
 */
async function decodeTilePng(blob: Blob): Promise<Float32Array> {
  const bitmap = await createImageBitmap(blob);
  try {
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("OffscreenCanvas 2D context unavailable");
    }
    ctx.drawImage(bitmap, 0, 0);
    const img = ctx.getImageData(0, 0, bitmap.width, bitmap.height);
    const heights = new Float32Array(bitmap.width * bitmap.height);
    for (let i = 0; i < heights.length; i++) {
      const r = img.data[i * 4];
      const g = img.data[i * 4 + 1];
      const b = img.data[i * 4 + 2];
      const h = decodeTerrariumPixel(r, g, b);
      // Match Open-Meteo's null-coercion convention: any non-finite value
      // becomes 0 so the downstream min/max range isn't poisoned.
      heights[i] = Number.isFinite(h) ? h : 0;
    }
    return heights;
  } finally {
    bitmap.close();
  }
}

// ---------------------------------------------------------------------------
// Mosaic assembly
// ---------------------------------------------------------------------------

async function fetchMosaic(
  bbox: BBox,
  z: number,
  tilesBaseUrl: string = AWS_TERRAIN_TILES_URL,
): Promise<{
  mosaic: Float32Array;
  width: number;
  height: number;
  xMin: number;
  yMin: number;
}> {
  const { xMin, xMax, yMin, yMax } = bboxToTileRange(bbox, z);
  const tilesX = xMax - xMin + 1;
  const tilesY = yMax - yMin + 1;
  const width = tilesX * TILE_SIZE;
  const height = tilesY * TILE_SIZE;

  // Parallel tile fetches. Worst case at the 2 km bbox cap is ~9 tiles; AWS
  // Open Data has no rate-cap to throttle around, so all-at-once is fine.
  const jobs: Array<Promise<{ tx: number; ty: number; heights: Float32Array }>> = [];
  for (let ty = yMin; ty <= yMax; ty++) {
    for (let tx = xMin; tx <= xMax; tx++) {
      jobs.push(
        fetchTilePng(z, tx, ty, tilesBaseUrl)
          .then(decodeTilePng)
          .then((heights) => ({ tx, ty, heights })),
      );
    }
  }
  const decoded = await Promise.all(jobs);

  const mosaic = new Float32Array(width * height);
  for (const { tx, ty, heights } of decoded) {
    const offsetX = (tx - xMin) * TILE_SIZE;
    const offsetY = (ty - yMin) * TILE_SIZE;
    for (let row = 0; row < TILE_SIZE; row++) {
      const srcStart = row * TILE_SIZE;
      const dstStart = (offsetY + row) * width + offsetX;
      mosaic.set(heights.subarray(srcStart, srcStart + TILE_SIZE), dstStart);
    }
  }

  return { mosaic, width, height, xMin, yMin };
}

// ---------------------------------------------------------------------------
// Public entry — same shape as fetchElevationGrid (Open-Meteo path)
// ---------------------------------------------------------------------------

/**
 * Fetch an AWS Terrain Tiles mosaic for `bbox` and resample to a regular
 * cols × rows `ElevationGrid` matching the Open-Meteo path's output shape.
 *
 * Row 0 sits at bbox.north so the layout matches the `getHeightFromGrid`
 * north-first convention (see elevationImport.ts). The `cols`/`rows` defaults
 * (10 × 10) only apply to direct/unit-test callers — the orchestrator passes
 * adaptive dimensions from `adaptiveGridSize` so spacing tracks the ~30 m
 * source resolution. The full-res mosaic is already in memory, so a larger
 * grid is free here (unlike the Open-Meteo serial-GET path). Output shape
 * still matches the Open-Meteo path's `ElevationGrid` exactly.
 */
export async function fetchAwsTerrainElevationGrid(
  bbox: BBox,
  cols = 10,
  rows = 10,
  tilesBaseUrl: string = AWS_TERRAIN_TILES_URL,
): Promise<ElevationGrid> {
  const t0 = performance.now();

  const tMosaic = performance.now();
  const { mosaic, width, height, xMin, yMin } = await fetchMosaic(
    bbox,
    ZOOM,
    tilesBaseUrl,
  );
  const tileCount = (width * height) / (TILE_SIZE * TILE_SIZE);
  console.log(
    `[perf elevation] aws mosaic ${width}×${height}px (${tileCount.toFixed(0)} tiles): ${(performance.now() - tMosaic).toFixed(0)}ms`,
  );

  const data = new Float32Array(cols * rows);
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const lon = bbox.west + (col / (cols - 1)) * (bbox.east - bbox.west);
      const lat = bbox.north - (row / (rows - 1)) * (bbox.north - bbox.south);
      const { px, py } = lonLatToFractionalPixel(lon, lat, ZOOM, xMin, yMin);
      const h = bilinearSampleMosaic(mosaic, width, height, px, py);
      data[row * cols + col] = Number.isFinite(h) ? h : 0;
    }
  }

  console.log(
    `[perf elevation] aws grid total ${cols * rows} pts: ${(performance.now() - t0).toFixed(0)}ms`,
  );

  return { width: cols, height: rows, data, bbox };
}
