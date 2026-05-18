// R2 + KV bbox cache for the OpenTopography path (Backend Phase 2). The cache
// is a pure optimisation: a missing binding or any error is treated as a miss /
// no-op so the request still succeeds. `@cloudflare/workers-types` is global via
// tsconfig.functions.json, so R2Bucket / KVNamespace are referenced unimported.

export type ElevationGridPayload = {
  width: number;
  height: number;
  data: number[];
};

export type ElevationCacheMeta = {
  ts: number;
  provider: string;
  demtype: string;
  attribution: string;
};

// KV is the freshness gate (BACKEND_PHASE_3 SPEC). 30 days bounds staleness if
// OpenTopography revises a DEM tile, and bounds KV growth via auto-expiry. R2
// has no per-object TTL; an R2 object orphaned after its KV meta expires is
// harmless (never served — see readCachedGrid) and rare.
export const CACHE_TTL_SECONDS = 60 * 60 * 24 * 30;

/**
 * Quantise an elevation grid to centimetre precision for the cache + wire
 * payload. A massing model has no use for sub-cm height; rounding here makes the
 * on-disk JSON far smaller AND byte-stable (deterministic cache objects). This
 * is the locked Phase 3 cache format. Idempotent. Pure.
 */
export function quantiseGrid(grid: Float32Array | number[]): number[] {
  return Array.from(grid, (v) => Math.round(v * 100) / 100);
}

/**
 * Rounded-bbox cache key. 4 dp ≈ 11 m: coarse enough that an exact re-import
 * and tiny pans hit, fine enough never to return a meaningfully different
 * area's terrain (SPEC risk note). provider/demtype/grid-dims are part of the
 * key because they change the payload. Pure + unit-tested.
 */
export function bboxCacheKey(
  provider: string,
  demtype: string,
  bbox: { south: number; north: number; west: number; east: number },
  cols: number,
  rows: number,
): string {
  const q = (n: number) => n.toFixed(4);
  return `elev/${provider}/${demtype}/${q(bbox.south)}_${q(bbox.north)}_${q(bbox.west)}_${q(bbox.east)}/${cols}x${rows}`;
}

/**
 * Best-effort read. Missing bucket / miss / any error → null (= cache miss).
 *
 * KV gates freshness: when the KV binding is present, an absent KV meta entry
 * (TTL-expired, or never written) is treated as a MISS even if the R2 object
 * still exists — so a stale entry re-fetches + overwrites instead of serving
 * old terrain. When KV is absent the cache degrades to "R2 only, no TTL gate"
 * (still best-effort — a missing binding never disables the cache or throws).
 */
export async function readCachedGrid(
  bucket: R2Bucket | undefined,
  kv: KVNamespace | undefined,
  key: string,
): Promise<ElevationGridPayload | null> {
  if (!bucket) return null;
  try {
    if (kv) {
      const metaRaw = await kv.get(key);
      if (!metaRaw) return null; // expired / never written → stale R2 = miss
    }
    const obj = await bucket.get(key);
    if (!obj) return null;
    const parsed = JSON.parse(await obj.text()) as ElevationGridPayload;
    if (
      typeof parsed?.width === "number" &&
      typeof parsed?.height === "number" &&
      Array.isArray(parsed?.data)
    ) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Best-effort write-through. Never throws — a cache write must not fail the
 * request. KV meta is written with a TTL (CACHE_TTL_SECONDS) so it is the
 * freshness authority read back by readCachedGrid.
 */
export async function writeCachedGrid(
  bucket: R2Bucket | undefined,
  kv: KVNamespace | undefined,
  key: string,
  payload: ElevationGridPayload,
  meta: ElevationCacheMeta,
): Promise<void> {
  try {
    await bucket?.put(key, JSON.stringify(payload));
    await kv?.put(key, JSON.stringify(meta), {
      expirationTtl: CACHE_TTL_SECONDS,
    });
  } catch {
    // swallow — cache is best-effort
  }
}
