import { API_BASE } from "./apiBase";
import { fetchOsmData } from "./osmImport";
import { fetchElevationGrid } from "./elevationImport";
import { fetchAwsTerrainElevationGrid } from "./awsTerrainImport";
import { reverseGeocodeName } from "./reverseGeocode";
import { fetchWithTimeout, isTimeoutError } from "./httpClient";
import type {
  OvertureBuildingFeature,
  OvertureBuildingPartFeature,
} from "./overtureImport";
import type { OvertureRoadFeature } from "./overtureRoadsImport";
import type { OvertureAreaFeature } from "./overtureLandscapeImport";
import type { OvertureWallFeature } from "./overtureWallsImport";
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

// Backend Phase 2: OpenTopography is server-side + keyed. The server decodes +
// resamples and returns a compact { width, height, data } grid. On 503 (no
// key) / 502 (upstream/decode) / network / parse failure, fall back to the
// Phase-1 keyless AWS via-api fetcher — so "no key" silently behaves exactly
// like today (ADR-051 default). Timeouts re-thrown (same rule as the others).
export async function fetchOpenTopographyElevationGridViaApi(
  bbox: BBox,
  cols?: number,
  rows?: number,
): Promise<ElevationGrid> {
  const c = cols ?? 10;
  const r = rows ?? 10;
  // `demtype` is intentionally NOT sent: it stays a server-side/API capability
  // defaulting to COP30 (BACKEND_PHASE_3 SPEC decision — no UI selector, no
  // user need). Omission is deliberate, not an oversight.
  const qs =
    `?south=${bbox.south}&north=${bbox.north}&west=${bbox.west}` +
    `&east=${bbox.east}&cols=${c}&rows=${r}`;
  try {
    const res = await fetchWithTimeout(
      `${API_BASE}/elevation/opentopography${qs}`,
    );
    if (res.ok) {
      const json = (await res.json()) as {
        width: number;
        height: number;
        data: number[];
      };
      return {
        width: json.width,
        height: json.height,
        data: new Float32Array(json.data),
        bbox,
      };
    }
    // non-2xx (503 no-key / 502 upstream/decode) → fall through to keyless AWS.
    // Without this line the degrade is silent: you'd get AWS terrain with no
    // signal that the keyed higher-accuracy provider didn't run.
    console.warn(
      `[elevation] OpenTopography unavailable (HTTP ${res.status}) — using keyless AWS Terrain Tiles fallback`,
    );
  } catch (err) {
    if (isTimeoutError(err)) throw err;
    // network / parse → fall through to keyless AWS (same visibility note).
    console.warn(
      "[elevation] OpenTopography request failed — using keyless AWS Terrain Tiles fallback",
      err,
    );
  }
  return fetchAwsTerrainElevationGridViaApi(bbox, cols, rows);
}

// Backend Phase 4 (ADR-052): keyless server-side Overture buildings. Unlike the
// elevation fetchers this does NOT re-throw timeouts: the orchestrator catches
// EVERY failure (incl. timeout) and falls back to the OSM building stream,
// which it has already fetched in parallel — so the fallback is zero-cost and
// blocking the whole import on a slow Overture read would be strictly worse.
export async function fetchOvertureBuildingsViaApi(bbox: BBox): Promise<{
  features: OvertureBuildingFeature[];
  parts: OvertureBuildingPartFeature[];
}> {
  const qs =
    `?south=${bbox.south}&north=${bbox.north}` +
    `&west=${bbox.west}&east=${bbox.east}`;
  const res = await fetchWithTimeout(`${API_BASE}/buildings/overture${qs}`);
  if (!res.ok) throw new Error(`overture buildings HTTP ${res.status}`);
  // `parts` is the Phase 6 additive field; default to [] so a response from a
  // pre-Phase-6 server (or a part-less bbox) still yields the Phase 4 result.
  const json = (await res.json()) as {
    features: OvertureBuildingFeature[];
    parts?: OvertureBuildingPartFeature[];
  };
  return { features: json.features, parts: json.parts ?? [] };
}

// Backend Phase 5 (ADR-052): keyless server-side Overture roads. Same contract
// as the buildings fetcher — does NOT re-throw timeouts; the orchestrator
// catches EVERY failure and falls back to the OSM road stream it fetched in
// parallel (zero-cost; blocking the import on a slow Overture read is worse).
export async function fetchOvertureRoadsViaApi(
  bbox: BBox,
): Promise<OvertureRoadFeature[]> {
  const qs =
    `?south=${bbox.south}&north=${bbox.north}` +
    `&west=${bbox.west}&east=${bbox.east}`;
  const res = await fetchWithTimeout(`${API_BASE}/roads/overture${qs}`);
  if (!res.ok) throw new Error(`overture roads HTTP ${res.status}`);
  const json = (await res.json()) as { features: OvertureRoadFeature[] };
  return json.features;
}

// Backend Phase 5: ONE call to the archive-aligned `base` route yields both
// landscape (water + parks/plazas) and walls (barriers). Same no-re-throw
// contract; the orchestrator falls back to the OSM landscape + wall streams on
// any failure.
export async function fetchOvertureBaseViaApi(bbox: BBox): Promise<{
  landscape: OvertureAreaFeature[];
  walls: OvertureWallFeature[];
}> {
  const qs =
    `?south=${bbox.south}&north=${bbox.north}` +
    `&west=${bbox.west}&east=${bbox.east}`;
  const res = await fetchWithTimeout(`${API_BASE}/base/overture${qs}`);
  if (!res.ok) throw new Error(`overture base HTTP ${res.status}`);
  const json = (await res.json()) as {
    landscape: OvertureAreaFeature[];
    walls: OvertureWallFeature[];
  };
  return { landscape: json.landscape, walls: json.walls };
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
