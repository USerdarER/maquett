import { describe, it, expect } from "vitest";
import { computeSunPosition } from "./sunPosition";

// London, just for a familiar Northern-Hemisphere reference. The exact
// expected numbers come from suncalc + the (suncalcAz + 180) convention
// flip — see sunPosition.ts for why both systems rotate clockwise on
// the compass and differ by 180° starting cardinal. A sign flip in
// that line would fail "noon = south" first, which is the load-bearing
// assertion below.
const LONDON_LAT = 51.5;
const LONDON_LNG = -0.12;

// Season bar is December-anchored (PR #235): doy=0 → 1 Dec, doy=21 →
// 22 Dec, doy=31 → 1 Jan, doy=203 → 22 Jun. Re-derive when reasoning
// about expected positions.
const DOY_22_JUN = 203;
const DOY_21_DEC = 20;

// ±3° tolerance: shadow study, not navigation. LMT vs civil time can
// add ~1° of azimuth drift at this longitude (LMT offset ≈ 8 s), and
// the suncalc altitude model is good to a fraction of a degree.
const TOLERANCE_DEG = 3;

function nearAngleDeg(actual: number, expected: number, tol = TOLERANCE_DEG) {
  // Wrap into the shortest arc distance so e.g. 359° vs 1° reads as 2°.
  const diff = Math.abs(((actual - expected + 540) % 360) - 180);
  expect(diff).toBeLessThanOrEqual(tol);
}

describe("computeSunPosition", () => {
  it("London noon on 22 Jun puts the sun roughly south and high", () => {
    // Bar values: timeOfDay=720 (noon LMT), dayOfYear=203 (22 Jun under
    // the December anchor). This is the convention anchor — if the
    // azimuth conversion ever flips sign, the south-ness check below
    // fails immediately.
    const { az, el } = computeSunPosition(
      { timeOfDay: 720, dayOfYear: DOY_22_JUN },
      LONDON_LAT,
      LONDON_LNG,
    );
    nearAngleDeg(az, 180);
    expect(el).toBeGreaterThan(59);
    expect(el).toBeLessThan(65);
  });

  it("London noon on 21 Dec drops the sun to ~15° elevation", () => {
    // Same time + place, six months later: winter solstice. The
    // seasonal swing in elevation is the load-bearing assertion here.
    const { el } = computeSunPosition(
      { timeOfDay: 720, dayOfYear: DOY_21_DEC },
      LONDON_LAT,
      LONDON_LNG,
    );
    expect(el).toBeGreaterThan(12);
    expect(el).toBeLessThan(18);
  });

  it("London 06:00 on 22 Jun shows the sun from the east (az < 90°)", () => {
    // Morning sun: az should be in the east half of the compass under
    // our north=0, east=90 convention. If the wrap is off by 180° the
    // result lands in the west half and this fails.
    const { az } = computeSunPosition(
      { timeOfDay: 360, dayOfYear: DOY_22_JUN },
      LONDON_LAT,
      LONDON_LNG,
    );
    expect(az).toBeGreaterThan(40);
    expect(az).toBeLessThan(90);
  });
});
