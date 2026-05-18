import { describe, it, expect } from "vitest";
import {
  resampleRasterToGrid,
  sampleRaster,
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
