// Time-of-day + day-of-year → directional-light (azimuth, elevation).
// SunControls (issues #233 + #235) lets the user drag a Time and a
// Season bar; this module turns those two numbers plus the imported
// site's centre lat/lng into the (azDeg, elDeg) pair that
// `lighting.ts::updateSun` already consumes. Lighting math is
// untouched — only the input shape changes.
//
// Time is interpreted as Local Mean Time at the site's longitude
// (offset = lng / 15 hours from UTC), not civil clock time. So "12:00"
// on the bar means "solar noon at this longitude" — the sun is roughly
// south at noon in the Northern Hemisphere. This avoids shipping
// IANA timezone data + DST tables, which would be a much heavier
// dependency for no extra correctness in a shadow-study UI.
//
// Season is December-anchored (PR #235): dayOfYear = 0 ⇒ 1 Dec,
// dayOfYear = 364 ⇒ 30 Nov. Each visual quarter on the Season bar maps
// to a meteorological season. The reference winter is 2024 (so the
// bar spans Dec 1 2024 → Nov 30 2025). Year is fixed so the same bar
// values produce the same sun position every time — shadow studies
// should be reproducible.
//
// Azimuth convention: SunCalc's README defines azimuth as radians from
// south, measured westward (south=0, west=π/2, north=π, east=3π/2).
// The downstream `lighting.ts::updateSun` uses degrees from north,
// measured eastward (north=0, east=90, south=180, west=270). Both
// sweep clockwise on a standard top-down compass — they just start
// from opposite cardinal points (S vs. N) — so the conversion is a
// constant +180° rotation: `(suncalcAzDeg + 180) mod 360`. The unit
// test pins this with two compass anchors: London noon on 22 Jun
// (sun roughly south ⇒ az ≈ 180°) and London 06:00 on 22 Jun (sun
// roughly east ⇒ az ≈ 75°). If a sign flip ever sneaks in, the
// morning case fails first and the result lands in the west half.

import SunCalc from "suncalc";

export type SunInput = { timeOfDay: number; dayOfYear: number };

// Matches the values the SunControls placeholder hardcoded after the
// PR #235 refactor: noon LMT, dayOfYear = 0 (the bar's left edge =
// 1 December). Keeping them as defaults means the panel looks the
// same on first paint as the inert placeholder did.
export const DEFAULT_SUN_INPUT: SunInput = { timeOfDay: 720, dayOfYear: 0 };

// `Date.UTC(2024, 11, 1)` = 1 Dec 2024 — the anchor for `dayOfYear = 0`.
// JS month index is 0-based (11 = December). setUTCDate handles
// arbitrary positive day offsets by rolling forward into 2025, so we
// just pass `1 + dayOfYear` and let the Date math walk the calendar.
const REFERENCE_YEAR = 2024;

export function computeSunPosition(
  input: SunInput,
  lat: number,
  lng: number,
): { az: number; el: number } {
  // Anchor at Dec 1 of the reference winter. setUTCDate(1 + doy) rolls
  // forward into 2025 for any doy >= 31. This matches the SunControls
  // formatDayOfYear convention (doy=0 → "1 DEC", doy=30 → "31 DEC",
  // doy=31 → "1 JAN", ...).
  const date = new Date(Date.UTC(REFERENCE_YEAR, 11, 1));
  date.setUTCDate(1 + input.dayOfYear);
  // LMT → UTC: shift the minutes by the longitude offset. setUTCMinutes
  // handles negative values + roll-over into the prior day automatically.
  const lmtOffsetMin = (lng / 15) * 60;
  date.setUTCMinutes(input.timeOfDay - lmtOffsetMin);

  const pos = SunCalc.getPosition(date, lat, lng);
  const sunCalcAzDeg = (pos.azimuth * 180) / Math.PI;
  const azDeg = (((sunCalcAzDeg + 180) % 360) + 360) % 360;
  // TODO: handle sub-horizon (night) properly. For now we clamp at the
  // horizon so the directional light stays valid and shadows just go
  // very long. The old slider enforced min=5° elevation, so this is
  // strictly more permissive than what shipped.
  const elDeg = Math.max(0, (pos.altitude * 180) / Math.PI);
  return { az: azDeg, el: elDeg };
}
