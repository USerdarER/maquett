import { describe, it, expect } from "vitest";
import {
  resampleRasterToGrid,
  sampleRaster,
  sanitizeElevation,
  type DecodedRaster,
} from "./cog";

// 2×2 raster over the unit square. Pixel (0,0) = top-left = (west=0, north=1).
//   (0,0)=0  (1,0)=10        NW=0   NE=10
//   (0,1)=20 (1,1)=30   →    SW=20  SE=30
const R: DecodedRaster = {
  raster: new Float32Array([0, 10, 20, 30]),
  width: 2,
  height: 2,
  bbox: [0, 0, 1, 1],
};

describe("sanitizeElevation", () => {
  it("passes valid elevations through unchanged (incl. real below-sea land)", () => {
    expect(sanitizeElevation(123.45, null)).toBe(123.45);
    expect(sanitizeElevation(0, null)).toBe(0);
    expect(sanitizeElevation(-430, null)).toBe(-430); // Dead Sea shore — valid
  });

  it("maps the file's declared GDAL_NODATA to 0", () => {
    expect(sanitizeElevation(-32767, -32767)).toBe(0);
    expect(sanitizeElevation(3.4028235e38, 3.4028235e38)).toBe(0); // float max sentinel
    expect(sanitizeElevation(50, -32767)).toBe(50); // non-nodata value survives
  });

  it("maps the universal -9999 / -32768 sentinels to 0 even with no declared nodata", () => {
    expect(sanitizeElevation(-9999, null)).toBe(0);
    expect(sanitizeElevation(-32768, null)).toBe(0);
    expect(sanitizeElevation(-12345, null)).toBe(0);
  });

  it("coerces non-finite samples to 0", () => {
    expect(sanitizeElevation(NaN, null)).toBe(0);
    expect(sanitizeElevation(Infinity, null)).toBe(0);
    expect(sanitizeElevation(-Infinity, null)).toBe(0);
  });
});

describe("sampleRaster", () => {
  it("returns the exact corner values", () => {
    expect(sampleRaster(R, 0, 1)).toBe(0); // NW
    expect(sampleRaster(R, 1, 1)).toBe(10); // NE
    expect(sampleRaster(R, 0, 0)).toBe(20); // SW
    expect(sampleRaster(R, 1, 0)).toBe(30); // SE
  });

  it("bilinearly interpolates the centre", () => {
    expect(sampleRaster(R, 0.5, 0.5)).toBeCloseTo(15, 6);
  });

  it("clamps out-of-range samples to the nearest edge", () => {
    expect(sampleRaster(R, -5, 1)).toBe(0); // west of NW
    expect(sampleRaster(R, 9, 0)).toBe(30); // east of SE
  });

  it("coerces a non-finite interpolation to 0", () => {
    const bad: DecodedRaster = {
      raster: new Float32Array([NaN, NaN, NaN, NaN]),
      width: 2,
      height: 2,
      bbox: [0, 0, 1, 1],
    };
    expect(sampleRaster(bad, 0.5, 0.5)).toBe(0);
  });
});

describe("resampleRasterToGrid", () => {
  it("samples row 0 at the NORTH edge (north-row-0 convention)", () => {
    const g = resampleRasterToGrid(
      R,
      { south: 0, north: 1, west: 0, east: 1 },
      2,
      2,
    );
    // row 0 = north (lat=1): [NW, NE] = [0, 10]
    // row 1 = south (lat=0): [SW, SE] = [20, 30]
    expect(Array.from(g)).toEqual([0, 10, 20, 30]);
  });

  it("produces a cols*rows grid", () => {
    const g = resampleRasterToGrid(
      R,
      { south: 0, north: 1, west: 0, east: 1 },
      5,
      3,
    );
    expect(g.length).toBe(15);
  });
});
