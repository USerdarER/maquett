import type { Bbox } from "./geoTransform";
import { TERRAIN_RES } from "../scene/terrain";

// Mapbox Terrain-RGB tile coordinate helpers
function lngToTileX(lng: number, zoom: number): number {
  return Math.floor(((lng + 180) / 360) * Math.pow(2, zoom));
}

function latToTileY(lat: number, zoom: number): number {
  const rad = (lat * Math.PI) / 180;
  return Math.floor(
    ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) *
      Math.pow(2, zoom)
  );
}

// Tile origin in lng/lat
function tileToLng(x: number, zoom: number): number {
  return (x / Math.pow(2, zoom)) * 360 - 180;
}

function tileToLat(y: number, zoom: number): number {
  const n = Math.PI - (2 * Math.PI * y) / Math.pow(2, zoom);
  return (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
}

function decodeTerrainRGB(r: number, g: number, b: number): number {
  return -10000 + (r * 65536 + g * 256 + b) * 0.1;
}

// Fetch a single Terrain-RGB tile and return a pixel reader
async function fetchTile(
  z: number,
  x: number,
  y: number,
  token: string
): Promise<{ data: Uint8ClampedArray; width: number; height: number }> {
  const url = `https://api.mapbox.com/v4/mapbox.terrain-rgb/${z}/${x}/${y}@2x.png?access_token=${token}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Mapbox tile fetch failed: ${res.status}`);
  const blob = await res.blob();
  const bitmap = await createImageBitmap(blob);
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(bitmap, 0, 0);
  const imageData = ctx.getImageData(0, 0, bitmap.width, bitmap.height);
  return { data: imageData.data, width: bitmap.width, height: bitmap.height };
}

// Bilinear sample from a pixel grid
function sampleGrid(
  data: Uint8ClampedArray,
  tileW: number,
  tileH: number,
  // pixel coordinates, may be fractional
  px: number,
  py: number
): number {
  const x0 = Math.max(0, Math.min(tileW - 1, Math.floor(px)));
  const y0 = Math.max(0, Math.min(tileH - 1, Math.floor(py)));
  const x1 = Math.min(tileW - 1, x0 + 1);
  const y1 = Math.min(tileH - 1, y0 + 1);
  const fx = px - x0;
  const fy = py - y0;

  const read = (xi: number, yi: number) => {
    const i = (yi * tileW + xi) * 4;
    return decodeTerrainRGB(data[i], data[i + 1], data[i + 2]);
  };

  const v00 = read(x0, y0);
  const v10 = read(x1, y0);
  const v01 = read(x0, y1);
  const v11 = read(x1, y1);
  return v00 * (1 - fx) * (1 - fy) + v10 * fx * (1 - fy) + v01 * (1 - fx) * fy + v11 * fx * fy;
}

export type HeightGrid = {
  data: Float32Array; // TERRAIN_RES × TERRAIN_RES row-major (z-major)
  res: number;
};

export async function fetchTerrainGrid(
  bbox: Bbox,
  token: string
): Promise<HeightGrid> {
  const ZOOM = 15;
  const tileX = lngToTileX(bbox.west, ZOOM);
  const tileY = latToTileY(bbox.north, ZOOM); // north = smaller tile y

  const tile = await fetchTile(ZOOM, tileX, tileY, token);

  // Tile bounds in lng/lat
  const tileLngW = tileToLng(tileX, ZOOM);
  const tileLngE = tileToLng(tileX + 1, ZOOM);
  const tileLatN = tileToLat(tileY, ZOOM);
  const tileLatS = tileToLat(tileY + 1, ZOOM);

  const grid = new Float32Array(TERRAIN_RES * TERRAIN_RES);
  let minH = Infinity;

  for (let row = 0; row < TERRAIN_RES; row++) {
    for (let col = 0; col < TERRAIN_RES; col++) {
      // World coords: col=x (west→east), row=z (south→north)
      const t = col / (TERRAIN_RES - 1);
      const s = row / (TERRAIN_RES - 1);
      const lng = bbox.west + t * (bbox.east - bbox.west);
      const lat = bbox.south + s * (bbox.north - bbox.south);

      // Pixel within tile
      const px = ((lng - tileLngW) / (tileLngE - tileLngW)) * tile.width;
      // Lat decreases as tile y increases
      const py = ((tileLatN - lat) / (tileLatN - tileLatS)) * tile.height;

      const h = sampleGrid(tile.data, tile.width, tile.height, px, py);
      grid[row * TERRAIN_RES + col] = h;
      if (h < minH) minH = h;
    }
  }

  // Normalise: subtract min so terrain sits near y=0
  for (let i = 0; i < grid.length; i++) grid[i] -= minH;

  return { data: grid, res: TERRAIN_RES };
}

// Convert a HeightGrid to a sampler function usable in terrain.ts
export function makeHeightSampler(
  grid: HeightGrid,
  scale = 1
): (x: number, z: number) => number {
  const { data, res } = grid;
  return (wx: number, wz: number) => {
    // wx, wz in [0, TERRAIN_SIZE]; map to [0, res-1]
    const px = (wx / 100) * (res - 1); // TERRAIN_SIZE = 100
    const py = (wz / 100) * (res - 1);
    const x0 = Math.max(0, Math.min(res - 1, Math.floor(px)));
    const y0 = Math.max(0, Math.min(res - 1, Math.floor(py)));
    const x1 = Math.min(res - 1, x0 + 1);
    const y1 = Math.min(res - 1, y0 + 1);
    const fx = px - x0;
    const fy = py - y0;
    const v00 = data[y0 * res + x0];
    const v10 = data[y0 * res + x1];
    const v01 = data[y1 * res + x0];
    const v11 = data[y1 * res + x1];
    return (
      (v00 * (1 - fx) * (1 - fy) +
        v10 * fx * (1 - fy) +
        v01 * (1 - fx) * fy +
        v11 * fx * fy) *
      scale
    );
  };
}
