// Best-effort reverse geocoding: turn a bbox into a human-readable place
// name for the Site panel header. Mirrors the Nominatim usage already in
// MapPicker's forward search, and reuses geo/httpClient's timeout wrapper +
// User-Agent like the OSM/elevation fetchers.
//
// This is purely cosmetic — the import must never depend on it. Every failure
// path (non-OK response, Nominatim "unable to geocode", parse error, timeout,
// abort) resolves to `undefined`; the caller falls back to a neutral label.
//
// Granularity scales with the imported area (imports cap at 2 km × 2 km): a
// 200 m sliver is meaningfully "a neighbourhood", but a ~2 km import spans
// many neighbourhoods, so a street/neighbourhood label there is misleading —
// it should read as a district or city instead. We keep the full Nominatim
// `address` breadcrumb (default reverse zoom returns the whole hierarchy up
// to country) and pick the level that matches the bbox's larger side.

import { fetchWithTimeout, MAQUETT_USER_AGENT } from "./httpClient";
import type { BBox } from "./types";

const NOMINATIM_REVERSE_URL = "https://nominatim.openstreetmap.org/reverse";

// Nominatim `address` locality keys, narrowest → broadest. Index into this
// list is the "granularity"; the size buckets below choose the *minimum*
// index (anything finer than the bbox warrants is skipped).
const LOCALITY_BY_GRANULARITY = [
  "neighbourhood", // 0  most local
  "quarter", // 1
  "suburb", // 2
  "city_district", // 3
  "borough", // 4
  "village", // 5
  "hamlet", // 6
  "town", // 7
  "city", // 8
  "municipality", // 9
  "county", // 10 broadest
] as const;

type NominatimReverse = {
  display_name?: string;
  error?: string;
  address?: Record<string, string>;
};

// Rough metric span of a bbox's larger side. Precision is irrelevant — this
// only buckets into size tiers, so the flat 111.32 km/° latitude constant
// plus a cos(lat) longitude correction is more than enough (no geodesic).
export function estimateMaxSideMeters(bbox: BBox): number {
  const M_PER_DEG = 111_320;
  const midLat = ((bbox.north + bbox.south) / 2) * (Math.PI / 180);
  const latM = Math.abs(bbox.north - bbox.south) * M_PER_DEG;
  const lngM = Math.abs(bbox.east - bbox.west) * M_PER_DEG * Math.cos(midLat);
  return Math.max(latM, lngM);
}

// Coarsest acceptable granularity index for an import of this size. Tuned to
// the 2 km import cap: small sites keep local names; large ones jump to
// district/city so the label describes the whole area, not one corner.
function minGranularityForSize(maxSideMeters: number): number {
  if (maxSideMeters <= 500) return 0; // neighbourhood ok
  if (maxSideMeters <= 1000) return 2; // start at suburb
  return 3; // ≥1 km → district / city
}

/**
 * Choose a place label from a Nominatim reverse response, abstracting away
 * detail finer than the imported area justifies. Pure + exported for tests.
 */
export function pickPlaceName(
  data: NominatimReverse,
  maxSideMeters: number,
): string | undefined {
  const addr = data.address;
  if (addr) {
    const minIdx = minGranularityForSize(maxSideMeters);
    // First locality at-or-broader than the size tier. If none exist that
    // broad, fall back to the finest available (a tiny village may only
    // carry "village") — a slightly-too-local name beats no name.
    const atOrBroader = LOCALITY_BY_GRANULARITY.slice(minIdx);
    const finer = LOCALITY_BY_GRANULARITY.slice(0, minIdx);
    const locality =
      atOrBroader.map((k) => addr[k]).find(Boolean) ??
      finer
        .map((k) => addr[k])
        .reverse() // prefer the broadest of the too-fine keys
        .find(Boolean);
    const region = addr.state ?? addr.country;
    if (locality && region && locality !== region) {
      return `${locality}, ${region}`;
    }
    if (locality) return locality;
    if (region) return region;
  }
  const dn = data.display_name?.trim();
  return dn ? dn : undefined;
}

/**
 * Reverse-geocode the centre of `bbox` to a concise place name whose
 * granularity matches the imported area (e.g. "Fatih, Türkiye" for a large
 * import, "Cankurtaran, Türkiye" for a small one). Never throws — returns
 * `undefined` on any failure.
 */
export async function reverseGeocodeName(
  bbox: BBox,
  reverseUrl: string = NOMINATIM_REVERSE_URL,
): Promise<string | undefined> {
  const lat = (bbox.north + bbox.south) / 2;
  const lng = (bbox.east + bbox.west) / 2;
  try {
    const res = await fetchWithTimeout(
      `${reverseUrl}?format=jsonv2&lat=${lat}&lon=${lng}`,
      { headers: { "User-Agent": MAQUETT_USER_AGENT, Accept: "application/json" } },
    );
    if (!res.ok) return undefined;
    const data = (await res.json()) as NominatimReverse;
    if (data.error) return undefined;
    return pickPlaceName(data, estimateMaxSideMeters(bbox));
  } catch {
    return undefined;
  }
}
