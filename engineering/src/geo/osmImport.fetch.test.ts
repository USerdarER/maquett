import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fetchOsmData } from "./osmImport";
import { DEFAULT_DETAIL_FLAGS } from "./types";
import type { BBox } from "./types";

// Hard-coded copies of `OVERPASS_ENDPOINTS` from osmImport.ts. Module-private
// there; declared here so the call-order assertions read at a glance. If the
// real list changes, these will fail and prompt a sync.
const PRIMARY = "https://overpass-api.de/api/interpreter";
const MIRROR = "https://overpass.kumi.systems/api/interpreter";

const BBOX: BBox = { north: 41.0009, south: 41.0, west: 28.9, east: 28.9009 };

function osmResponse(elements: unknown[] = [], status = 200): Response {
  return new Response(JSON.stringify({ elements }), { status });
}

function statusResponse(status: number): Response {
  return new Response(`status ${status}`, { status });
}

describe("fetchOsmData — retry + mirror failover", () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    // Fake timers so the 3 s `sleep(3000)` between retries doesn't hit the
    // wall clock. Tests advance timers explicitly.
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("first-attempt success: one POST to the primary, no mirror visit", async () => {
    fetchMock.mockResolvedValueOnce(osmResponse([{ type: "node", id: 1, lat: 0, lon: 0 }]));

    const result = await fetchOsmData(BBOX, DEFAULT_DETAIL_FLAGS);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe(PRIMARY);
    expect(result.elements).toHaveLength(1);
  });

  it("429 → retry → success on the same mirror (sleeps once)", async () => {
    fetchMock
      .mockResolvedValueOnce(statusResponse(429))
      .mockResolvedValueOnce(osmResponse([]));

    const promise = fetchOsmData(BBOX, DEFAULT_DETAIL_FLAGS);
    await vi.runAllTimersAsync();
    const result = await promise;

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0][0]).toBe(PRIMARY);
    expect(fetchMock.mock.calls[1][0]).toBe(PRIMARY);
    expect(result.elements).toEqual([]);
  });

  it("504 → retry → success: same pattern as 429 (verifies the 504 branch)", async () => {
    fetchMock
      .mockResolvedValueOnce(statusResponse(504))
      .mockResolvedValueOnce(osmResponse([]));

    const promise = fetchOsmData(BBOX, DEFAULT_DETAIL_FLAGS);
    await vi.runAllTimersAsync();
    await promise;

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls.every((c) => c[0] === PRIMARY)).toBe(true);
  });

  it("two 429s on primary → fall over to mirror → success", async () => {
    fetchMock
      .mockResolvedValueOnce(statusResponse(429))
      .mockResolvedValueOnce(statusResponse(429))
      .mockResolvedValueOnce(osmResponse([]));

    const promise = fetchOsmData(BBOX, DEFAULT_DETAIL_FLAGS);
    await vi.runAllTimersAsync();
    const result = await promise;

    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fetchMock.mock.calls[0][0]).toBe(PRIMARY);
    expect(fetchMock.mock.calls[1][0]).toBe(PRIMARY);
    expect(fetchMock.mock.calls[2][0]).toBe(MIRROR);
    expect(result.elements).toEqual([]);
  });

  it("non-retryable HTTP (400) → skip primary's second attempt, mirror succeeds", async () => {
    fetchMock
      .mockResolvedValueOnce(statusResponse(400))
      .mockResolvedValueOnce(osmResponse([]));

    const promise = fetchOsmData(BBOX, DEFAULT_DETAIL_FLAGS);
    await vi.runAllTimersAsync();
    const result = await promise;

    // Primary hit once (no retry), then mirror.
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0][0]).toBe(PRIMARY);
    expect(fetchMock.mock.calls[1][0]).toBe(MIRROR);
    expect(result.elements).toEqual([]);
  });

  it("timeout DOMException → retry on same mirror → success", async () => {
    const timeout = new DOMException("Request timed out after 30000 ms", "TimeoutError");
    fetchMock
      .mockRejectedValueOnce(timeout)
      .mockResolvedValueOnce(osmResponse([]));

    const promise = fetchOsmData(BBOX, DEFAULT_DETAIL_FLAGS);
    await vi.runAllTimersAsync();
    const result = await promise;

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls.every((c) => c[0] === PRIMARY)).toBe(true);
    expect(result.elements).toEqual([]);
  });

  it("network error (TypeError) → break to next mirror → success", async () => {
    fetchMock
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce(osmResponse([]));

    const promise = fetchOsmData(BBOX, DEFAULT_DETAIL_FLAGS);
    await vi.runAllTimersAsync();
    const result = await promise;

    // No retry on the primary — network error breaks straight to the mirror.
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0][0]).toBe(PRIMARY);
    expect(fetchMock.mock.calls[1][0]).toBe(MIRROR);
    expect(result.elements).toEqual([]);
  });

  it("both mirrors fail with network errors → 'Overpass API unavailable after retries'", async () => {
    fetchMock
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockRejectedValueOnce(new TypeError("Failed to fetch"));

    // Attach catch synchronously — the rejection lands during runAllTimersAsync.
    const errPromise = fetchOsmData(BBOX, DEFAULT_DETAIL_FLAGS).catch((e: unknown) => e);
    await vi.runAllTimersAsync();
    const err = await errPromise;

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(err).toBeInstanceOf(Error);
    expect((err as Error).message).toMatch(/Overpass API unavailable after retries/);
    expect((err as Error).message).toMatch(/Failed to fetch/);
  });

  it("every mirror exhausted with non-retryable HTTP → 'Overpass API unavailable after retries: HTTP 403'", async () => {
    fetchMock
      .mockResolvedValueOnce(statusResponse(403))
      .mockResolvedValueOnce(statusResponse(403));

    const errPromise = fetchOsmData(BBOX, DEFAULT_DETAIL_FLAGS).catch((e: unknown) => e);
    await vi.runAllTimersAsync();
    const err = await errPromise;

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect((err as Error).message).toMatch(/Overpass API unavailable after retries/);
    expect((err as Error).message).toMatch(/HTTP 403/);
  });

  it("every mirror times out (4 attempts) → re-throws the original TimeoutError DOMException", async () => {
    const timeout = new DOMException("Request timed out after 30000 ms", "TimeoutError");
    fetchMock.mockRejectedValue(timeout);

    const errPromise = fetchOsmData(BBOX, DEFAULT_DETAIL_FLAGS).catch((e: unknown) => e);
    await vi.runAllTimersAsync();
    const err = await errPromise;

    // 2 endpoints × 2 attempts each = 4 fetch calls.
    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(fetchMock.mock.calls.slice(0, 2).every((c) => c[0] === PRIMARY)).toBe(true);
    expect(fetchMock.mock.calls.slice(2, 4).every((c) => c[0] === MIRROR)).toBe(true);
    // The orchestrator relies on `isTimeoutError` recognising this exact
    // DOMException — re-thrown as-is rather than wrapped in a generic Error.
    expect(err).toBeInstanceOf(DOMException);
    expect((err as DOMException).name).toBe("TimeoutError");
    expect(err).toBe(timeout);
  });

  it("primary malformed response → break to mirror; both malformed → unavailable error mentions the shape", async () => {
    // `validateOsmResponse` throws when `elements` is missing — caught by the
    // outer try, treated as a non-timeout error (break to next mirror).
    fetchMock
      .mockResolvedValueOnce(new Response(JSON.stringify({ wrong: true }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ wrong: true }), { status: 200 }));

    const errPromise = fetchOsmData(BBOX, DEFAULT_DETAIL_FLAGS).catch((e: unknown) => e);
    await vi.runAllTimersAsync();
    const err = await errPromise;

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect((err as Error).message).toMatch(/Overpass API unavailable after retries/);
    expect((err as Error).message).toMatch(/Unexpected Overpass response shape/);
  });

  it("posts an x-www-form-urlencoded body with the User-Agent header", async () => {
    fetchMock.mockResolvedValueOnce(osmResponse([]));

    await fetchOsmData(BBOX, DEFAULT_DETAIL_FLAGS);

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(init.method).toBe("POST");
    expect(init.headers).toMatchObject({
      "Content-Type": "application/x-www-form-urlencoded",
      "User-Agent": expect.stringMatching(/^Maquett\//),
    });
    expect(init.body).toMatch(/^data=/);
  });
});
