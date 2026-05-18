// Server-side mirror of the client's network discipline (src/geo/httpClient.ts):
// an identifying User-Agent + a hard request timeout. Backend Phase 1 is a
// transparent proxy, so MAQUETT_USER_AGENT / FETCH_TIMEOUT_MS MUST stay in sync
// with src/geo/httpClient.ts by hand (they are intentionally NOT imported — that
// module is browser-oriented and we keep the Functions bundle cross-runtime).

export const MAQUETT_USER_AGENT =
  "Maquett/0.1 (+https://github.com/USerdarER/maquett)";

export const FETCH_TIMEOUT_MS = 30_000;

// Overpass primary + mirror, matching the client fallback order in
// src/geo/osmImport.ts. The mirror/retry moves server-side in Phase 1 so the
// client sees a single endpoint.
export const OVERPASS_ENDPOINTS = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
] as const;

export const OPEN_METEO_ELEVATION_URL =
  "https://api.open-meteo.com/v1/elevation";
export const AWS_TERRAIN_TILES_URL =
  "https://s3.amazonaws.com/elevation-tiles-prod/terrarium";
export const NOMINATIM_SEARCH_URL =
  "https://nominatim.openstreetmap.org/search";
export const NOMINATIM_REVERSE_URL =
  "https://nominatim.openstreetmap.org/reverse";

// OpenTopography globaldem API (Backend Phase 2). Returns a server-side-clipped
// GeoTIFF for the requested bbox + `demtype`. Requires `API_Key` (a Pages
// environment secret, never committed). See BACKEND_PHASE_2/SPEC.md Step-0.
export const OPENTOPOGRAPHY_GLOBALDEM_URL =
  "https://portal.opentopography.org/API/globaldem";
// Copernicus GLO-30 — clean, global, ~30 m. Overridable per request via the
// `demtype` query param (e.g. SRTMGL1, NASADEM, or regional finer sets).
export const OPENTOPOGRAPHY_DEFAULT_DEMTYPE = "COP30";

// Overture buildings PMTiles (Backend Phase 4). Public S3, no credentials —
// HTTP-range-read by the Worker (the geotiff.js-range-read analogue). The
// release tag is a PINNED constant (mirrors OPENTOPOGRAPHY_DEFAULT_DEMTYPE):
// `2026-01-21` is the newest release in the overturemaps-tiles-us-west-2-beta
// bucket as of 2026-05-18, with `buildings.pmtiles` confirmed present. Tiles
// releases lag data releases and use a date-only tag (the data minor version
// trimmed) — to bump, check the live S3 listing for the newest release that
// has `buildings.pmtiles`, then re-confirm the range-read via the Phase 4
// `wrangler pages dev` + curl runbook. URL pattern:
//   https://overturemaps-tiles-us-west-2-beta.s3.amazonaws.com/<RELEASE>/<theme>.pmtiles
export const OVERTURE_TILES_RELEASE = "2026-01-21";
const OVERTURE_TILES_BASE_URL =
  `https://overturemaps-tiles-us-west-2-beta.s3.amazonaws.com/${OVERTURE_TILES_RELEASE}`;
export const OVERTURE_BUILDINGS_PMTILES_URL =
  `${OVERTURE_TILES_BASE_URL}/buildings.pmtiles`;
// Backend Phase 5 (ADR-052): Overture as a full import source. Same keyless
// public S3 + shared pinned release — `transportation` supplies roads;
// `base` supplies water + land_use (parks/plazas) + infrastructure barriers
// (walls). Single version point: bump OVERTURE_TILES_RELEASE above and all
// themes move together.
export const OVERTURE_TRANSPORTATION_PMTILES_URL =
  `${OVERTURE_TILES_BASE_URL}/transportation.pmtiles`;
export const OVERTURE_BASE_PMTILES_URL =
  `${OVERTURE_TILES_BASE_URL}/base.pmtiles`;
