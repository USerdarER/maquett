import {
  FETCH_TIMEOUT_MS,
  MAQUETT_USER_AGENT,
  OVERPASS_ENDPOINTS,
} from "./upstreams";

// Timeout-bounded fetch toward an upstream, always sending the identifying UA.
// Server-side analogue of src/geo/httpClient.ts `fetchWithTimeout`.
export async function fetchUpstream(
  url: string,
  init: RequestInit = {},
  timeoutMs: number = FETCH_TIMEOUT_MS,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...init,
      signal: controller.signal,
      headers: { ...(init.headers ?? {}), "User-Agent": MAQUETT_USER_AGENT },
    });
  } finally {
    clearTimeout(timer);
  }
}

// Forward an upstream Response to the client unchanged (status + content-type +
// body). Phase 1 is a transparent proxy: the bytes the client parses today are
// the bytes it parses through /api. Works for JSON and binary (terrarium PNG).
export function relay(res: Response): Response {
  const headers = new Headers();
  const ct = res.headers.get("content-type");
  if (ct) headers.set("content-type", ct);
  return new Response(res.body, { status: res.status, headers });
}

// Overpass POST with primary -> mirror failover + one transient retry, ported
// from src/geo/osmImport.ts so the client sees a single endpoint. No artificial
// inter-attempt sleep (Functions are CPU/wall-time bounded; the client fallback
// wrapper is the ultimate safety net if every mirror fails).
export async function proxyOverpass(body: string): Promise<Response> {
  let lastStatus = 502;
  for (const endpoint of OVERPASS_ENDPOINTS) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await fetchUpstream(endpoint, {
          method: "POST",
          headers: { "content-type": "application/x-www-form-urlencoded" },
          body,
        });
        if (res.ok) return relay(res);
        lastStatus = res.status;
        // Transient: retry once on this endpoint, then fall to the mirror.
        if (res.status === 429 || res.status === 504) continue;
        break; // Non-retryable HTTP: skip to the next mirror.
      } catch {
        break; // Network error / timeout: skip to the next mirror.
      }
    }
  }
  return new Response(
    JSON.stringify({ error: "Overpass unavailable", upstreamStatus: lastStatus }),
    { status: 502, headers: { "content-type": "application/json" } },
  );
}
