import { API_BASE } from "./apiBase";
import { fetchOsmData } from "./osmImport";
import { fetchElevationGrid } from "./elevationImport";
import { fetchAwsTerrainElevationGrid } from "./awsTerrainImport";
import { reverseGeocodeName } from "./reverseGeocode";
import { isTimeoutError } from "./httpClient";
import type { BBox, DetailFlags, ElevationGrid } from "./types";

// Backend Phase 1 (ADR-052): try the same-origin /api proxy first, fall back to
// the original direct keyless call on failure — EXCEPT a timeout, which is
// re-thrown unchanged. Re-throwing preserves the orchestrator's timeout-specific
// error message and avoids stacking a second FETCH_TIMEOUT_MS wait on top of the
// first. These wrappers are the only place the client knows /api exists; the
// inner fetchers are reused verbatim (their strict unit tests pass them no extra
// arg, so they stay green) with the /api endpoint injected as their optional
// base-URL / endpoint parameter.

export async function fetchOsmDataViaApi(
  bbox: BBox,
  detail: DetailFlags,
): ReturnType<typeof fetchOsmData> {
  try {
    return await fetchOsmData(bbox, detail, [`${API_BASE}/osm`]);
  } catch (err) {
    if (isTimeoutError(err)) throw err;
    return fetchOsmData(bbox, detail);
  }
}

export async function fetchElevationGridViaApi(
  bbox: BBox,
  cols?: number,
  rows?: number,
): Promise<ElevationGrid> {
  try {
    return await fetchElevationGrid(
      bbox,
      cols,
      rows,
      `${API_BASE}/elevation/openmeteo`,
    );
  } catch (err) {
    if (isTimeoutError(err)) throw err;
    return fetchElevationGrid(bbox, cols, rows);
  }
}

export async function fetchAwsTerrainElevationGridViaApi(
  bbox: BBox,
  cols?: number,
  rows?: number,
): Promise<ElevationGrid> {
  try {
    return await fetchAwsTerrainElevationGrid(
      bbox,
      cols,
      rows,
      `${API_BASE}/elevation/aws`,
    );
  } catch (err) {
    if (isTimeoutError(err)) throw err;
    return fetchAwsTerrainElevationGrid(bbox, cols, rows);
  }
}

// reverseGeocodeName is best-effort (ADR-050) — it never throws and returns
// `undefined` on any failure, so a backend outage and a legitimately unnamed
// area are indistinguishable. Do one direct retry on `undefined`; cosmetic
// path, so the rare extra round-trip is acceptable.
export async function reverseGeocodeNameViaApi(
  bbox: BBox,
): Promise<string | undefined> {
  const viaApi = await reverseGeocodeName(bbox, `${API_BASE}/reverse`);
  return viaApi ?? reverseGeocodeName(bbox);
}
