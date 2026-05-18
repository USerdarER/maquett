// OpenTopography returns a server-side-clipped GeoTIFF for the requested bbox
// (see BACKEND_PHASE_2/SPEC.md Step-0). We parse that in-memory buffer and
// resample it to the same adaptive cols×rows grid the keyless paths produce, so
// the ElevationGrid shape is provider-independent (ADR-051 contract).
//
// The resample math is pure + unit-tested (mirrors awsTerrainImport's
// bilinearSampleMosaic + elevationImport's north-row-0 grid). The geotiff
// decode is a thin adapter, flagged as the runtime-verify item: geotiff.js in
// the Workers runtime is the Step-0 spike and can only be confirmed under
// `wrangler pages dev`, not by the node-env vitest suite.

import { fromArrayBuffer } from "geotiff";

export type DecodedRaster = {
  /** Row-major elevations, length = width * height. */
  raster: Float32Array;
  width: number;
  height: number;
  /** Geo bounds of the raster, [west, south, east, north] (EPSG:4326). */
  bbox: [number, number, number, number];
};

export type GridBBox = {
  south: number;
  north: number;
  west: number;
  east: number;
};

/**
 * Map one raw DEM sample to a usable elevation. Raw DEMs encode voids / ocean
 * as a sentinel — the file's declared GDAL_NODATA, or the universal -9999 /
 * -32768 — which must NOT survive as a -9999 m cliff in the scene. Maquett is a
 * massing tool: a void is flat sea level (0 m), the predictable choice that
 * matches what the keyless paths already produce. Void *interpolation* is
 * deliberately out of scope (BACKEND_PHASE_3 SPEC). Pure.
 */
export function sanitizeElevation(v: number, nodata: number | null): number {
  if (typeof v !== "number" || !Number.isFinite(v)) return 0;
  if (nodata !== null && v === nodata) return 0;
  // -9999 / -32768 are the universal void sentinels; no surface DEM Maquett
  // imports goes near -9999 m (deepest land ≈ -430 m), so this is a safe floor.
  if (v <= -9999) return 0;
  return v;
}

/**
 * Bilinear-sample the source raster at a lon/lat. Pixel (0,0) is the raster's
 * top-left = (west, north); rows increase southward. Out-of-range clamps to the
 * nearest edge. Pure.
 */
export function sampleRaster(
  r: DecodedRaster,
  lon: number,
  lat: number,
): number {
  const [w, s, e, n] = r.bbox;
  const fx = e === w ? 0 : ((lon - w) / (e - w)) * (r.width - 1);
  const fy = n === s ? 0 : ((n - lat) / (n - s)) * (r.height - 1);
  const x = Math.max(0, Math.min(r.width - 1, fx));
  const y = Math.max(0, Math.min(r.height - 1, fy));
  const x0 = Math.floor(x);
  const x1 = Math.min(r.width - 1, x0 + 1);
  const y0 = Math.floor(y);
  const y1 = Math.min(r.height - 1, y0 + 1);
  const tx = x - x0;
  const ty = y - y0;
  const h00 = r.raster[y0 * r.width + x0];
  const h10 = r.raster[y0 * r.width + x1];
  const h01 = r.raster[y1 * r.width + x0];
  const h11 = r.raster[y1 * r.width + x1];
  const h0 = h00 + (h10 - h00) * tx;
  const h1 = h01 + (h11 - h01) * tx;
  const v = h0 + (h1 - h0) * ty;
  return Number.isFinite(v) ? v : 0;
}

/**
 * Resample a decoded raster to a regular cols×rows grid over `bbox`. Row 0 sits
 * at the NORTH edge (matches elevationImport/awsTerrain's `getHeightFromGrid`
 * convention). Returns row-major Float32Array length cols*rows. Pure.
 */
export function resampleRasterToGrid(
  r: DecodedRaster,
  bbox: GridBBox,
  cols: number,
  rows: number,
): Float32Array {
  const data = new Float32Array(cols * rows);
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const lon =
        bbox.west + (col / (cols - 1)) * (bbox.east - bbox.west);
      const lat =
        bbox.north - (row / (rows - 1)) * (bbox.north - bbox.south);
      data[row * cols + col] = sampleRaster(r, lon, lat);
    }
  }
  return data;
}

/**
 * Decode an OpenTopography GeoTIFF buffer. Thin geotiff.js adapter — Workers
 * runtime behaviour is the Step-0 spike (verify via `wrangler pages dev`).
 */
export async function decodeGeoTiff(buf: ArrayBuffer): Promise<DecodedRaster> {
  const tiff = await fromArrayBuffer(buf);
  const image = await tiff.getImage();
  const width = image.getWidth();
  const height = image.getHeight();
  const [w, s, e, n] = image.getBoundingBox() as [
    number,
    number,
    number,
    number,
  ];
  const nodata = image.getGDALNoData();
  const bands = await image.readRasters({ interleave: true });
  const src = bands as unknown as ArrayLike<number>;
  const raster = new Float32Array(width * height);
  for (let i = 0; i < raster.length; i++) {
    raster[i] = sanitizeElevation(src[i], nodata);
  }
  return { raster, width, height, bbox: [w, s, e, n] };
}
