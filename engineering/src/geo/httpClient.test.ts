import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  FETCH_TIMEOUT_MS,
  MAQUETT_USER_AGENT,
  fetchWithTimeout,
  isTimeoutError,
} from "./httpClient";

// A fetch mock that mirrors the real fetch contract: it respects `init.signal`
// by rejecting with an AbortError when aborted. This lets us exercise both the
// timeout path (the wrapper aborts its own internal controller) and the
// external-signal path without ever needing real wall-clock time.
function abortAwareFetchMock(): ReturnType<typeof vi.fn> {
  return vi.fn((_url: string, init: RequestInit = {}) => {
    return new Promise<Response>((_resolve, reject) => {
      const signal = init.signal;
      if (signal?.aborted) {
        reject(new DOMException("Aborted", "AbortError"));
        return;
      }
      signal?.addEventListener("abort", () => {
        reject(new DOMException("Aborted", "AbortError"));
      });
    });
  });
}

describe("fetchWithTimeout", () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("resolves with the Response when fetch completes before the timeout", async () => {
    const response = new Response("ok", { status: 200 });
    fetchMock = vi.fn().mockResolvedValueOnce(response);
    vi.stubGlobal("fetch", fetchMock);

    await expect(fetchWithTimeout("https://example.com/api")).resolves.toBe(response);
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("forwards init (method, headers, body) and attaches its own signal", async () => {
    fetchMock = vi.fn().mockResolvedValueOnce(new Response("ok"));
    vi.stubGlobal("fetch", fetchMock);

    await fetchWithTimeout("https://example.com/api", {
      method: "POST",
      headers: { "Content-Type": "text/plain" },
      body: "hello",
    });

    expect(fetchMock).toHaveBeenCalledOnce();
    const [calledUrl, calledInit] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(calledUrl).toBe("https://example.com/api");
    expect(calledInit.method).toBe("POST");
    expect(calledInit.headers).toEqual({ "Content-Type": "text/plain" });
    expect(calledInit.body).toBe("hello");
    // Wrapper always passes its own signal so the timeout can abort the fetch.
    expect(calledInit.signal).toBeInstanceOf(AbortSignal);
  });

  it("rejects with a TimeoutError DOMException after timeoutMs", async () => {
    fetchMock = abortAwareFetchMock();
    vi.stubGlobal("fetch", fetchMock);

    const promise = fetchWithTimeout("https://example.com/api", {}, 100);
    // Hand the expectation to vitest before advancing time, so the rejected
    // promise is awaited as part of the assertion (no unhandled rejection).
    const expectation = expect(promise).rejects.toMatchObject({
      name: "TimeoutError",
      message: expect.stringContaining("100"),
    });
    await vi.advanceTimersByTimeAsync(100);
    await expectation;
  });

  it("uses FETCH_TIMEOUT_MS as the default timeout", async () => {
    fetchMock = abortAwareFetchMock();
    vi.stubGlobal("fetch", fetchMock);

    const promise = fetchWithTimeout("https://example.com/api");
    const expectation = expect(promise).rejects.toMatchObject({ name: "TimeoutError" });
    // One ms before the default → still pending.
    await vi.advanceTimersByTimeAsync(FETCH_TIMEOUT_MS - 1);
    // The final ms fires the timeout.
    await vi.advanceTimersByTimeAsync(1);
    await expectation;
  });

  it("re-throws the original abort error (not a TimeoutError) when an external signal aborts", async () => {
    fetchMock = abortAwareFetchMock();
    vi.stubGlobal("fetch", fetchMock);

    const controller = new AbortController();
    const promise = fetchWithTimeout("https://example.com/api", { signal: controller.signal });
    controller.abort();
    await expect(promise).rejects.toMatchObject({ name: "AbortError" });
    // Confirm the type guard agrees: this is NOT a timeout.
    await promise.catch((err) => {
      expect(isTimeoutError(err)).toBe(false);
    });
  });

  it("clears the internal timeout on success (no stray abort after resolve)", async () => {
    const clearSpy = vi.spyOn(globalThis, "clearTimeout");
    fetchMock = vi.fn().mockResolvedValueOnce(new Response("ok"));
    vi.stubGlobal("fetch", fetchMock);

    await fetchWithTimeout("https://example.com/api", {}, 100);
    expect(clearSpy).toHaveBeenCalledTimes(1);

    // Advancing past the would-be timeout must not surface anything: the
    // timer was cleared and a stray fire would either throw or trigger an
    // unhandled rejection vitest fails on.
    await vi.advanceTimersByTimeAsync(1_000);
  });

  it("removes the external abort listener on success (no leaked listener)", async () => {
    fetchMock = vi.fn().mockResolvedValueOnce(new Response("ok"));
    vi.stubGlobal("fetch", fetchMock);

    const controller = new AbortController();
    const removeSpy = vi.spyOn(controller.signal, "removeEventListener");

    await fetchWithTimeout("https://example.com/api", { signal: controller.signal });
    expect(removeSpy).toHaveBeenCalledWith("abort", expect.any(Function));
  });

  it("clears the internal timeout on failure too", async () => {
    const clearSpy = vi.spyOn(globalThis, "clearTimeout");
    fetchMock = abortAwareFetchMock();
    vi.stubGlobal("fetch", fetchMock);

    const promise = fetchWithTimeout("https://example.com/api", {}, 50);
    const expectation = expect(promise).rejects.toMatchObject({ name: "TimeoutError" });
    await vi.advanceTimersByTimeAsync(50);
    await expectation;

    expect(clearSpy).toHaveBeenCalledTimes(1);
  });
});

describe("isTimeoutError", () => {
  it("returns true for a DOMException named 'TimeoutError'", () => {
    expect(isTimeoutError(new DOMException("hung", "TimeoutError"))).toBe(true);
  });

  it("returns false for a DOMException with a different name", () => {
    expect(isTimeoutError(new DOMException("aborted", "AbortError"))).toBe(false);
  });

  it("returns false for an Error whose .name happens to be 'TimeoutError'", () => {
    // The guard checks `instanceof DOMException`, not just the name string.
    const err = new Error("hung");
    err.name = "TimeoutError";
    expect(isTimeoutError(err)).toBe(false);
  });

  it("returns false for non-Error values (null, undefined, primitives, plain objects)", () => {
    expect(isTimeoutError(null)).toBe(false);
    expect(isTimeoutError(undefined)).toBe(false);
    expect(isTimeoutError("TimeoutError")).toBe(false);
    expect(isTimeoutError({ name: "TimeoutError" })).toBe(false);
  });
});

describe("MAQUETT_USER_AGENT", () => {
  it("includes a versioned product token and a contact URL", () => {
    expect(MAQUETT_USER_AGENT).toMatch(/^Maquett\/[\d.]+ \(\+https:\/\/.+\)$/);
  });
});
