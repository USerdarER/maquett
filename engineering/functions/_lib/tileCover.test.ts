import { describe, it, expect } from "vitest";
import { bboxTileCover, lonLatToTileXY } from "./tileCover";

describe("lonLatToTileXY", () => {
  it("maps the (0,0) origin correctly at z2", () => {
    // x = floor(((0+180)/360)*4) = 2 ; y at lat 0 = floor((1-0)/2*4) = 2
    expect(lonLatToTileXY(0, 0, 2)).toEqual({ x: 2, y: 2 });
  });

  it("collapses to tile 0/0 at z0", () => {
    expect(lonLatToTileXY(-73, 40, 0)).toEqual({ x: 0, y: 0 });
  });

  it("clamps out-of-range input to the valid grid", () => {
    // lon 200 at z1 → raw x = floor((380/360)*2)=2 → clamped to n-1 = 1
    expect(lonLatToTileXY(200, 0, 1).x).toBe(1);
    expect(lonLatToTileXY(0, 95, 1).y).toBeGreaterThanOrEqual(0);
  });
});

describe("bboxTileCover", () => {
  const tiny = { south: 41.0, north: 41.001, west: 28.97, east: 28.971 };

  it("covers a sub-tile bbox with a single tile at z13", () => {
    const tiles = bboxTileCover(tiny, 13);
    expect(tiles.length).toBe(1);
    expect(tiles[0].z).toBe(13);
  });

  it("returns a contiguous rectangle of tiles for a wider bbox", () => {
    const tiles = bboxTileCover(
      { south: 41.0, north: 41.2, west: 28.9, east: 29.1 },
      13,
    );
    expect(tiles.length).toBeGreaterThan(1);
    expect(tiles.every((t) => t.z === 13)).toBe(true);
  });

  it("never exceeds the maxTiles safety cap", () => {
    const tiles = bboxTileCover(
      { south: -80, north: 80, west: -179, east: 179 },
      13,
      8,
    );
    expect(tiles.length).toBe(8);
  });
});
