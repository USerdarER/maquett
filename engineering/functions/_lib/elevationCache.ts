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

/** Best-effort read. Missing bucket / miss / any error → null (= cache miss). */
export async function readCachedGrid(
  bucket: R2Bucket | undefined,
  key: string,
): Promise<ElevationGridPayload | null> {
  if (!bucket) return null;
  try {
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

/** Best-effort write-through. Never throws — a cache write must not fail the request. */
export async function writeCachedGrid(
  bucket: R2Bucket | undefined,
  kv: KVNamespace | undefined,
  key: string,
  payload: ElevationGridPayload,
  meta: ElevationCacheMeta,
): Promise<void> {
  try {
    await bucket?.put(key, JSON.stringify(payload));
    await kv?.put(key, JSON.stringify(meta));
  } catch {
    // swallow — cache is best-effort
  }
}
