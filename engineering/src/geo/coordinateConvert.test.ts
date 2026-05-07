import { describe, it, expect } from "vitest";
import { bboxToProjection, lonLatToWorld } from "./coordinateConvert";

// Constants from coordinateConvert.ts — repeated here so the tests are
// self-checking against the documented model rather than the source file.
const METRES_PER_DEG_LAT = 110_540;
const METRES_PER_DEG_LON_AT_EQUATOR = 111_320;

describe("bboxToProjection / lonLatToWorld", () => {
  it("projects bbox NW to [0, 0] and bbox SE to [worldWidth, worldHeight]", () => {
    // After ADR-031 follow-up: +Z is south, so the world origin sits at the
    // NW corner (west lon, north lat) and z=worldHeight at the south edge.
    const proj = bboxToProjection({
      north: 0.001,
      south: 0,
      west: 0,
      east: 0.001,
    });

    const nw = lonLatToWorld(0, 0.001, proj);
    expect(nw[0]).toBeCloseTo(0, 9);
    expect(nw[1]).toBeCloseTo(0, 9);

    const se = lonLatToWorld(0.001, 0, proj);
    expect(se[0]).toBeCloseTo(0.001 * proj.scaleX, 9);
    expect(se[1]).toBeCloseTo(0.001 * proj.scaleZ, 9);
  });

  it("renders 0.001° of latitude as ~110.54 m at the equator", () => {
    // Pure analytic check: at the equator (cos ≈ 1) the latitude span is
    // independent of the longitude scale, so 0.001° lat → 0.001 × 110_540 m.
    const proj = bboxToProjection({
      north: 0.001,
      south: 0,
      west: 0,
      east: 0.001,
    });
    expect(proj.worldHeight).toBeCloseTo(0.001 * METRES_PER_DEG_LAT, 2);
    expect(proj.worldHeight).toBeCloseTo(110.54, 2);
  });

  it("scales longitude by cos(centreLat) at lat 51.5", () => {
    // London-ish bbox: 0.001° lon span at lat 51.5°.
    // worldWidth ≈ 0.001 × 111_320 × cos(51.5°) ≈ 69.30 m.
    const centreLat = 51.5;
    const proj = bboxToProjection({
      north: centreLat + 0.0005,
      south: centreLat - 0.0005,
      west: -0.0005,
      east: 0.0005,
    });
    const expected =
      0.001 * METRES_PER_DEG_LON_AT_EQUATOR * Math.cos((centreLat * Math.PI) / 180);
    expect(proj.worldWidth).toBeCloseTo(expected, 2);
    expect(proj.worldWidth).toBeCloseTo(69.3, 1);
  });
});
