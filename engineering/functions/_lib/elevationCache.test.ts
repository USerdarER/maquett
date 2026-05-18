import { describe, it, expect } from "vitest";
import { bboxCacheKey, quantiseGrid } from "./elevationCache";

const BBOX = { south: 41.0, north: 41.018, west: 28.9, east: 28.9238 };

describe("quantiseGrid", () => {
  it("rounds to centimetre precision", () => {
    expect(quantiseGrid([123.456789, 0.004, -50.005])).toEqual([
      123.46, 0, -50.0,
    ]);
  });

  it("accepts a Float32Array and returns a plain number[]", () => {
    const out = quantiseGrid(new Float32Array([1.111, 2.229]));
    expect(Array.isArray(out)).toBe(true);
    expect(out).toEqual([1.11, 2.23]);
  });

  it("is idempotent (cache objects stay byte-stable)", () => {
    const once = quantiseGrid([12.3456, 7.891, 0]);
    expect(quantiseGrid(once)).toEqual(once);
  });
});

describe("bboxCacheKey", () => {
  it("is deterministic for the same inputs", () => {
    expect(bboxCacheKey("opentopography", "COP30", BBOX, 25, 25)).toBe(
      bboxCacheKey("opentopography", "COP30", BBOX, 25, 25),
    );
  });

  it("ignores sub-4-dp jitter (≈ <11 m → same cache key)", () => {
    const jittered = {
      south: 41.000004,
      north: 41.017996,
      west: 28.900003,
      east: 28.923797,
    };
    expect(bboxCacheKey("opentopography", "COP30", jittered, 25, 25)).toBe(
      bboxCacheKey("opentopography", "COP30", BBOX, 25, 25),
    );
  });

  it("differs when the area moves past the rounding step", () => {
    const moved = { ...BBOX, west: 28.91, east: 28.9338 };
    expect(bboxCacheKey("opentopography", "COP30", moved, 25, 25)).not.toBe(
      bboxCacheKey("opentopography", "COP30", BBOX, 25, 25),
    );
  });

  it("differs by grid dimensions, provider, and demtype", () => {
    const base = bboxCacheKey("opentopography", "COP30", BBOX, 25, 25);
    expect(bboxCacheKey("opentopography", "COP30", BBOX, 25, 26)).not.toBe(base);
    expect(bboxCacheKey("opentopography", "SRTMGL1", BBOX, 25, 25)).not.toBe(
      base,
    );
    expect(bboxCacheKey("other", "COP30", BBOX, 25, 25)).not.toBe(base);
  });
});
