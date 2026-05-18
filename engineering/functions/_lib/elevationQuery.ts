// Pure request logic for the keyed /api/elevation/opentopography route,
// extracted from app.ts (BACKEND_PHASE_3 SPEC, item 4). The route itself can
// only run under the Workers runtime (`wrangler pages dev`); pulling the param
// parsing + upstream-URL construction out here makes the parts worth testing
// node-vitest-testable, the same pattern as cog.ts / elevationCache.ts. Pure —
// no Hono, no env, no fetch.

export type ElevationBBox = {
  south: number;
  north: number;
  west: number;
  east: number;
};

export type ElevationQuery = {
  bbox: ElevationBBox;
  cols: number;
  rows: number;
  demtype: string;
};

/**
 * Parse + validate the query string. Returns the normalised query, or `null`
 * when invalid (the route turns `null` into a 400). Behaviour is intentionally
 * byte-identical to the inline logic it replaced (Number + Number.isFinite +
 * cols/rows ≥ 2) — Phase 3 is hardening, not a validation change.
 */
export function parseElevationQuery(
  params: URLSearchParams,
  defaultDemtype: string,
): ElevationQuery | null {
  const num = (k: string) => Number(params.get(k));
  const south = num("south");
  const north = num("north");
  const west = num("west");
  const east = num("east");
  const cols = num("cols");
  const rows = num("rows");
  const demtype = params.get("demtype") || defaultDemtype;
  if (
    ![south, north, west, east, cols, rows].every((v) => Number.isFinite(v)) ||
    cols < 2 ||
    rows < 2
  ) {
    return null;
  }
  return { bbox: { south, north, west, east }, cols, rows, demtype };
}

/**
 * Build the OpenTopography globaldem request URL. `demtype` and the secret
 * `key` are URL-encoded. This function returns a string containing the key, so
 * the route must never log its result (the route logs status only).
 */
export function buildGlobaldemUrl(
  base: string,
  demtype: string,
  bbox: ElevationBBox,
  key: string,
): string {
  return (
    `${base}?demtype=${encodeURIComponent(demtype)}` +
    `&south=${bbox.south}&north=${bbox.north}&west=${bbox.west}&east=${bbox.east}` +
    `&outputFormat=GTiff&API_Key=${encodeURIComponent(key)}`
  );
}
