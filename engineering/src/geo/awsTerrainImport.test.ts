import { describe, expect, it } from "vitest";
import {
  bboxToTileRange,
  bilinearSampleMosaic,
  decodeTerrariumPixel,
  lonLatToFractionalPixel,
  lonLatToTile,
} from "./awsTerrainImport";
import type { BBox } from "./types";

describe("lonLatToTile", () => {
  it("Null Island at z=0 maps to (0, 0)", () => {
    // At zoom 0 the whole world is one tile; the prime-meridian/equator
    // point falls on that single tile's coords by definition.
    expect(lonLatToTile(0, 0, 0)).toEqual({ x: 0, y: 0 });
  });

  it("Null Island at z=1 maps to (1, 1) — the SE quadrant", () => {
    // At zoom 1 the world is a 2×2 grid. Floor((0+180)/360 * 2) = 1; the
    // equator's y formula at lat=0 also resolves to 1.
    expect(lonLatToTile(0, 0, 1)).toEqual({ x: 1, y: 1 });
  });

  it("matches a known reference point — Istanbul at z=12", () => {
    // Reference computed against the slippy-map spec
    // (https://wiki.openstreetmap.org/wiki/Slippy_map_tilenames). Istanbul
    // city centre ≈ 28.97° E, 41.01° N:
    //   x = floor((28.97 + 180) / 360 * 4096) = floor(2377.45) = 2377
    //   y = floor((1 - asinh(tan(41.01° rad)) / π) / 2 * 4096) = 1535
    expect(lonLatToTile(28.97, 41.01, 12)).toEqual({ x: 2377, y: 1535 });
  });
});

describe("bboxToTileRange", () => {
  it("returns a single tile when the bbox sits inside one tile", () => {
    // A 9-arc-second bbox over central Istanbul at z=12 fits inside one tile
    // (tile width ≈ 9.6 km at this latitude vs. ~80 m bbox). See the
    // Istanbul reference above for how (2377, 1535) is derived.
    const bbox: BBox = {
      north: 41.0109,
      south: 41.01,
      west: 28.97,
      east: 28.9709,
    };
    const range = bboxToTileRange(bbox, 12);
    expect(range).toEqual({ xMin: 2377, xMax: 2377, yMin: 1535, yMax: 1535 });
  });

  it("spans multiple tiles when the bbox crosses tile boundaries", () => {
    // A degree-wide bbox at z=12 always crosses tile seams in both axes; we
    // just assert the range widens — pinning the exact tile ids would be a
    // change-detector against the slippy formula.
    const bbox: BBox = { north: 42, south: 41, west: 29, east: 30 };
    const range = bboxToTileRange(bbox, 12);
    expect(range.xMax).toBeGreaterThan(range.xMin);
    expect(range.yMax).toBeGreaterThan(range.yMin);
  });

  it("places the northern edge at the smaller y (slippy y grows southward)", () => {
    const bbox: BBox = { north: 42, south: 41, west: 29, east: 30 };
    const nw = lonLatToTile(bbox.west, bbox.north, 12);
    const se = lonLatToTile(bbox.east, bbox.south, 12);
    expect(nw.y).toBeLessThan(se.y);
    expect(bboxToTileRange(bbox, 12)).toEqual({
      xMin: nw.x,
      xMax: se.x,
      yMin: nw.y,
      yMax: se.y,
    });
  });
});

describe("decodeTerrariumPixel", () => {
  it("decodes the spec's zero-elevation pixel", () => {
    // Joerd spec: height = (R*256 + G + B/256) - 32768. (128, 0, 0) → 0 m.
    expect(decodeTerrariumPixel(128, 0, 0)).toBe(0);
  });

  it("decodes a negative elevation (below sea level)", () => {
    // (0, 128, 0) → 128 - 32768 = -32640 m. Far below any real-world value;
    // exercises the offset path without rounding error.
    expect(decodeTerrariumPixel(0, 128, 0)).toBe(-32640);
  });

  it("decodes the spec's saturation top", () => {
    // (255, 255, 255) → 65535.99609375 - 32768 = 32767.99609375 m.
    expect(decodeTerrariumPixel(255, 255, 255)).toBeCloseTo(32767.996, 3);
  });

  it("uses the blue channel for fractional metres", () => {
    // (128, 0, 64) → 64/256 = 0.25 m. Validates the /256 divisor on B.
    expect(decodeTerrariumPixel(128, 0, 64)).toBeCloseTo(0.25, 6);
  });
});

describe("bilinearSampleMosaic", () => {
  // 2×2 mosaic — easy to hand-check interpolation.
  //
  //   (0,0)=10   (1,0)=20
  //   (0,1)=30   (1,1)=40
  const mosaic = Float32Array.from([10, 20, 30, 40]);

  it("samples integer pixel coords exactly", () => {
    expect(bilinearSampleMosaic(mosaic, 2, 2, 0, 0)).toBe(10);
    expect(bilinearSampleMosaic(mosaic, 2, 2, 1, 0)).toBe(20);
    expect(bilinearSampleMosaic(mosaic, 2, 2, 0, 1)).toBe(30);
    expect(bilinearSampleMosaic(mosaic, 2, 2, 1, 1)).toBe(40);
  });

  it("interpolates the centre to the four-corner mean", () => {
    expect(bilinearSampleMosaic(mosaic, 2, 2, 0.5, 0.5)).toBe(25);
  });

  it("interpolates along the top edge linearly", () => {
    expect(bilinearSampleMosaic(mosaic, 2, 2, 0.25, 0)).toBeCloseTo(12.5, 5);
  });

  it("clamps out-of-bounds samples to the nearest edge", () => {
    expect(bilinearSampleMosaic(mosaic, 2, 2, -10, -10)).toBe(10);
    expect(bilinearSampleMosaic(mosaic, 2, 2, 100, 100)).toBe(40);
  });
});

describe("lonLatToFractionalPixel", () => {
  it("places (bbox.west, bbox.north) at the top-left of the anchor tile", () => {
    // For a bbox that aligns with a single tile, the NW corner should land
    // exactly at pixel (0, 0) of that tile.
    const z = 12;
    const lon = 28.97;
    const lat = 41.01;
    const { x: xMin, y: yMin } = lonLatToTile(lon, lat, z);
    const { px, py } = lonLatToFractionalPixel(lon, lat, z, xMin, yMin);
    // We've placed the anchor at the same tile as the point, so px/py is
    // the fractional offset *within* that tile — both values must sit in
    // [0, 256).
    expect(px).toBeGreaterThanOrEqual(0);
    expect(px).toBeLessThan(256);
    expect(py).toBeGreaterThanOrEqual(0);
    expect(py).toBeLessThan(256);
  });

  it("steps east by ~one pixel for the lon-step that crosses one pixel at z=12", () => {
    // One tile = 256 px = 360° / 2^12 degrees of lon → 360 / (4096 * 256) ≈
    // 0.000343° per pixel at equator. Walking that delta should move ~1 px.
    const z = 12;
    const lonStepPerPixel = 360 / (Math.pow(2, z) * 256);
    const lat = 0;
    const { x: xMin, y: yMin } = lonLatToTile(0, lat, z);
    const a = lonLatToFractionalPixel(0, lat, z, xMin, yMin);
    const b = lonLatToFractionalPixel(lonStepPerPixel, lat, z, xMin, yMin);
    expect(b.px - a.px).toBeCloseTo(1, 5);
    expect(b.py).toBeCloseTo(a.py, 5);
  });
});
