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
