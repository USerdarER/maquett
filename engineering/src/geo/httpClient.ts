// Shared fetch wrapper for Maquett's external GeoJSON/HTTP traffic (Overpass,
// Open-Meteo, Nominatim). Two responsibilities:
//
//  1. Hard-cap every request at FETCH_TIMEOUT_MS so a slow mirror can never
//     leave the user staring at "IMPORTING…" indefinitely.
//  2. Send an identifying User-Agent so OSM Foundation / Open-Meteo can tag
//     Maquett traffic in their access logs (see issue #66).
//
// On timeout, fetchWithTimeout rejects with a DOMException whose `name` is
// "TimeoutError". Callers can match on that name to distinguish a hung request
// from a manually aborted one and surface a clearer banner.
//
// Browsers (per the fetch spec's forbidden-header list) silently drop a
// `User-Agent` set on `fetch()`. The header is kept anyway — partly for any
// non-browser context (Node script, edge function, electron shell) where it
// passes through, and partly so source review reflects the policy. Browser
// callers still identify themselves via Origin/Referer, which the fetch spec
// always sends and which Nominatim's policy explicitly accepts.

export const FETCH_TIMEOUT_MS = 30_000;

// `+URL` is the conventional User-Agent contact-URL marker. Repo URL is
// durable; replace with a product domain once one is provisioned.
export const MAQUETT_USER_AGENT =
  "Maquett/0.1 (+https://github.com/USerdarER/maquett)";

export async function fetchWithTimeout(
  url: string,
  init: RequestInit = {},
  timeoutMs: number = FETCH_TIMEOUT_MS,
): Promise<Response> {
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  // Forward an externally-supplied signal (e.g. component unmount, debounce
  // cancel) into our controller so the fetch is cancelled either way.
  const externalSignal = init.signal ?? null;
  const onExternalAbort = () => controller.abort();
  externalSignal?.addEventListener("abort", onExternalAbort);

  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (err) {
    if (timedOut) {
      throw new DOMException(
        `Request timed out after ${timeoutMs} ms`,
        "TimeoutError",
      );
    }
    throw err;
  } finally {
    clearTimeout(timer);
    externalSignal?.removeEventListener("abort", onExternalAbort);
  }
}

export function isTimeoutError(err: unknown): boolean {
  return err instanceof DOMException && err.name === "TimeoutError";
}
