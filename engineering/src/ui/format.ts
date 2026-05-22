// String-formatting helpers shared across the UI layer.

import type { BBox } from "../geo/types";

/**
 * Render the centre of a bbox as a compact lat/lon string with cardinal
 * suffix, e.g. "41.0082°N 28.9784°E".
 */
export function formatBboxCenter(b: BBox): string {
  const lat = (b.north + b.south) / 2;
  const lng = (b.east + b.west) / 2;
  const latStr = `${Math.abs(lat).toFixed(4)}°${lat >= 0 ? "N" : "S"}`;
  const lngStr = `${Math.abs(lng).toFixed(4)}°${lng >= 0 ? "E" : "W"}`;
  return `${latStr} ${lngStr}`;
}

/**
 * Render a metric distance for a compact on-screen readout: kilometres with two
 * decimals at ≥ 1 km (e.g. "1.18 km"), whole metres below that (e.g. "450 m").
 */
export function formatDistance(metres: number): string {
  return metres >= 1000
    ? `${(metres / 1000).toFixed(2)} km`
    : `${Math.round(metres)} m`;
}

/**
 * Render a lat/lon pair as a 6-decimal "lat, lng" string for corner readouts,
 * e.g. "41.013419, 28.979737".
 */
export function formatLatLng(lat: number, lng: number): string {
  return `${lat.toFixed(6)}, ${lng.toFixed(6)}`;
}
