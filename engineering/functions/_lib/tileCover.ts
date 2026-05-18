// Pure Web-Mercator (slippy-map) tile math for the Overture buildings PMTiles
// range-read (Backend Phase 4, ADR-052). No I/O — unit-tested node-vitest, the
// same pure-core discipline as cog.ts / elevationQuery.ts. The PMTiles fetch +
// MVT decode that consume these tiles live in the thin overtureSource adapter
// (runtime-verified, like cog.ts's geotiff decode).

export type Tile = { z: number; x: number; y: number };

export type TileBBox = {
  south: number;
  north: number;
  west: number;
  east: number;
};

/**
 * Slippy-map tile containing (lon, lat) at zoom z. Clamped to the valid tile
 * grid so an out-of-range/edge coordinate can never produce a negative or
 * overflowing index. Pure.
 */
export function lonLatToTileXY(
  lon: number,
  lat: number,
  z: number,
): { x: number; y: number } {
  const n = 2 ** z;
  const clamp = (v: number) => Math.max(0, Math.min(n - 1, v));
  const x = Math.floor(((lon + 180) / 360) * n);
  const latRad = (lat * Math.PI) / 180;
  const y = Math.floor(
    ((1 - Math.asinh(Math.tan(latRad)) / Math.PI) / 2) * n,
  );
  return { x: clamp(x), y: clamp(y) };
}

/**
 * Every tile at zoom z covering `bbox`. `maxTiles` is a hard safety cap: a
 * ≤2 km Maquett bbox at z13 is a handful of tiles, so the cap only ever trips
 * on pathological input (and then a partial cover degrades gracefully — the
 * route still returns the buildings it could read). Pure.
 */
export function bboxTileCover(
  bbox: TileBBox,
  z: number,
  maxTiles = 64,
): Tile[] {
  // North maps to the smaller tile-Y; west to the smaller tile-X.
  const nw = lonLatToTileXY(bbox.west, bbox.north, z);
  const se = lonLatToTileXY(bbox.east, bbox.south, z);
  const x0 = Math.min(nw.x, se.x);
  const x1 = Math.max(nw.x, se.x);
  const y0 = Math.min(nw.y, se.y);
  const y1 = Math.max(nw.y, se.y);
  const tiles: Tile[] = [];
  for (let x = x0; x <= x1; x++) {
    for (let y = y0; y <= y1; y++) {
      tiles.push({ z, x, y });
      if (tiles.length >= maxTiles) return tiles;
    }
  }
  return tiles;
}
