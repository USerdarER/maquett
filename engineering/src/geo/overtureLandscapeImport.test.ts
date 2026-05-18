import { describe, it, expect } from "vitest";
import { bboxToProjection } from "./coordinateConvert";
import { overtureFeaturesToLandscape } from "./overtureLandscapeImport";
import type { DetailFlags } from "./types";

const proj = bboxToProjection({
  north: 0.01,
  south: 0,
  west: 0,
  east: 0.01,
});

const detail = (plazas: boolean): DetailFlags => ({
  walls: false,
  plazas,
  terrainHugging: false,
});

// ~111 m × ~110 m ≈ 12,300 m² — well above SMALL_WATER_AREA_M2 (500).
const bigSquare: [number, number][] = [
  [0.001, 0.001],
  [0.002, 0.001],
  [0.002, 0.002],
  [0.001, 0.002],
];
// ~11 m × ~11 m ≈ 123 m² — above MIN_LANDSCAPE_AREA (25), below 500.
const tinySquare: [number, number][] = [
  [0.001, 0.001],
  [0.0011, 0.001],
  [0.0011, 0.0011],
  [0.001, 0.0011],
];
// ~4.4 m square ≈ 20 m² — below MIN_LANDSCAPE_AREA (25).
const sliver: [number, number][] = [
  [0.001, 0.001],
  [0.00104, 0.001],
  [0.00104, 0.00104],
  [0.001, 0.00104],
];

describe("overtureFeaturesToLandscape", () => {
  it("classifies a large water polygon as subKind=large", () => {
    const [a] = overtureFeaturesToLandscape(
      [{ ring: bigSquare, kind: "water" }],
      proj,
      detail(false),
    );
    expect(a.kind).toBe("water");
    expect(a.subKind).toBe("large");
  });

  it("classifies a small water polygon as subKind=small", () => {
    const [a] = overtureFeaturesToLandscape(
      [{ ring: tinySquare, kind: "water" }],
      proj,
      detail(false),
    );
    expect(a.subKind).toBe("small");
  });

  it("drops sub-MIN_LANDSCAPE_AREA slivers", () => {
    expect(
      overtureFeaturesToLandscape(
        [{ ring: sliver, kind: "park" }],
        proj,
        detail(false),
      ),
    ).toEqual([]);
  });

  it("maps a park (no subKind) and strips a closing duplicate", () => {
    const closed: [number, number][] = [...bigSquare, bigSquare[0]];
    const [a] = overtureFeaturesToLandscape(
      [{ ring: closed, kind: "park" }],
      proj,
      detail(false),
    );
    expect(a.kind).toBe("park");
    expect(a.subKind).toBeUndefined();
    expect(a.ring.length).toBe(4); // closing dup popped
  });

  it("gates plazas on the plazas detail flag (mirrors the OSM path)", () => {
    expect(
      overtureFeaturesToLandscape(
        [{ ring: bigSquare, kind: "plaza" }],
        proj,
        detail(false),
      ),
    ).toEqual([]);
    const [a] = overtureFeaturesToLandscape(
      [{ ring: bigSquare, kind: "plaza" }],
      proj,
      detail(true),
    );
    expect(a.kind).toBe("plaza");
  });
});
