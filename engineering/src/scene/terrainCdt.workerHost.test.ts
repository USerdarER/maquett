import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WorkerOutMessage } from "./terrainCdt.workerProtocol";

// FakeWorker spies on construction, postMessage, terminate, and the
// add/removeEventListener pair. Tests can `emitMessage` / `emitError` to
// drive the host's listeners, and assert on listenerCount to verify cleanup.
//
// `vi.hoisted` is required because `vi.mock` is hoisted above any module
// scope; the worker module factory needs access to this class.
const { FakeWorker } = vi.hoisted(() => {
  class FakeWorker {
    static instances: FakeWorker[] = [];
    listeners = new Map<string, Set<EventListener>>();
    posted: unknown[] = [];
    terminated = false;
    terminateCalls = 0;

    constructor() {
      FakeWorker.instances.push(this);
    }

    addEventListener(type: string, fn: EventListener): void {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type)!.add(fn);
    }

    removeEventListener(type: string, fn: EventListener): void {
      this.listeners.get(type)?.delete(fn);
    }

    postMessage(msg: unknown): void {
      this.posted.push(msg);
    }

    terminate(): void {
      this.terminated = true;
      this.terminateCalls++;
    }

    emitMessage(data: WorkerOutMessage): void {
      const set = this.listeners.get("message");
      if (set) for (const fn of [...set]) fn({ data } as MessageEvent);
    }

    emitError(message: string): void {
      const set = this.listeners.get("error");
      if (set) for (const fn of [...set]) fn({ message } as ErrorEvent);
    }

    listenerCount(type: string): number {
      return this.listeners.get(type)?.size ?? 0;
    }

    static reset(): void {
      FakeWorker.instances.length = 0;
    }
  }
  return { FakeWorker };
});

// Replace the Vite `?worker` default export with our FakeWorker class. Same
// import path the host module uses so `new TerrainCdtWorker()` constructs a
// FakeWorker instance.
vi.mock("./terrainCdt.worker?worker", () => ({ default: FakeWorker }));

// Stubbing the global `Worker` (any non-undefined value) makes the host's
// `typeof Worker === "undefined"` fallback skip and forces the Promise path.
beforeEach(() => {
  vi.stubGlobal("Worker", FakeWorker);
  FakeWorker.reset();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

// Minimal opts payload — `buildTerrainCdt` is never called in these tests
// (the worker is faked), so the values just need to satisfy the type.
import type { SerializableTerrainCdtOpts } from "./terrainCdt.workerProtocol";
const baseOpts: SerializableTerrainCdtOpts = {
  width: 100,
  height: 100,
  cellSize: 5,
  carvings: [],
  basinDepth: 0,
  heightSource: { kind: "flat" },
};

// Stand-in TerrainCdt — host returns it verbatim from the `done` message, so
// referential equality is enough to verify the round-trip.
const fakeResult = { vertices: [], cells: [], heights: [] } as unknown;

// Import after vi.mock so the host picks up the mocked worker module.
const { runTerrainCdtInWorker } = await import("./terrainCdt.workerHost");

describe("runTerrainCdtInWorker — happy path", () => {
  it("posts a 'run' message and resolves with the worker's done payload", async () => {
    const onProgress = vi.fn();
    const promise = runTerrainCdtInWorker(baseOpts, { onProgress });

    // Worker is constructed synchronously inside the Promise constructor.
    expect(FakeWorker.instances).toHaveLength(1);
    const worker = FakeWorker.instances[0];

    // Exactly one `run` message was posted, with the opts payload and a
    // generation number minted from the module counter.
    expect(worker.posted).toHaveLength(1);
    const posted = worker.posted[0] as { kind: string; generation: number; opts: unknown };
    expect(posted.kind).toBe("run");
    expect(posted.opts).toBe(baseOpts);
    expect(typeof posted.generation).toBe("number");

    // Drive a progress then a done.
    worker.emitMessage({ kind: "progress", generation: posted.generation, phase: "cdt2d" });
    expect(onProgress).toHaveBeenCalledWith("cdt2d");

    worker.emitMessage({
      kind: "done",
      generation: posted.generation,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      result: fakeResult as any,
    });

    await expect(promise).resolves.toBe(fakeResult);
    expect(worker.terminated).toBe(true);
    expect(worker.terminateCalls).toBe(1);
    expect(worker.listenerCount("message")).toBe(0);
    expect(worker.listenerCount("error")).toBe(0);
  });

  it("mints a fresh generation per call (counter increments)", async () => {
    const p1 = runTerrainCdtInWorker(baseOpts);
    const p2 = runTerrainCdtInWorker(baseOpts);

    const [w1, w2] = FakeWorker.instances;
    const gen1 = (w1.posted[0] as { generation: number }).generation;
    const gen2 = (w2.posted[0] as { generation: number }).generation;
    expect(gen2).toBeGreaterThan(gen1);

    // Resolve both so they don't leak as pending rejections.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    w1.emitMessage({ kind: "done", generation: gen1, result: fakeResult as any });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    w2.emitMessage({ kind: "done", generation: gen2, result: fakeResult as any });
    await Promise.all([p1, p2]);
  });
});

describe("runTerrainCdtInWorker — stale-generation guard", () => {
  it("ignores messages from a foreign generation", async () => {
    const promise = runTerrainCdtInWorker(baseOpts);
    const worker = FakeWorker.instances[0];
    const gen = (worker.posted[0] as { generation: number }).generation;

    // Wrong-generation done — must NOT resolve the promise.
    worker.emitMessage({
      kind: "done",
      generation: gen + 999,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      result: { wrong: true } as any,
    });
    expect(worker.terminated).toBe(false);

    // Correct generation resolves.
    worker.emitMessage({
      kind: "done",
      generation: gen,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      result: fakeResult as any,
    });
    await expect(promise).resolves.toBe(fakeResult);
  });
});

describe("runTerrainCdtInWorker — error paths", () => {
  it("'error' kind message → rejects with Error(message), terminates, cleans up", async () => {
    const promise = runTerrainCdtInWorker(baseOpts);
    const worker = FakeWorker.instances[0];
    const gen = (worker.posted[0] as { generation: number }).generation;

    worker.emitMessage({ kind: "error", generation: gen, message: "cdt boom" });

    await expect(promise).rejects.toThrow(/cdt boom/);
    expect(worker.terminated).toBe(true);
    expect(worker.terminateCalls).toBe(1);
    expect(worker.listenerCount("message")).toBe(0);
    expect(worker.listenerCount("error")).toBe(0);
  });

  it("worker 'error' event → rejects with the event's message, terminates", async () => {
    const promise = runTerrainCdtInWorker(baseOpts);
    const worker = FakeWorker.instances[0];

    worker.emitError("worker crashed");

    await expect(promise).rejects.toThrow(/worker crashed/);
    expect(worker.terminated).toBe(true);
  });

  it("worker 'error' event with empty message → rejects with a default reason", async () => {
    const promise = runTerrainCdtInWorker(baseOpts);
    const worker = FakeWorker.instances[0];

    // ErrorEvent.message can be empty; the host falls back to a generic.
    worker.emitError("");

    await expect(promise).rejects.toThrow(/Terrain CDT worker errored/);
  });
});

describe("runTerrainCdtInWorker — AbortSignal", () => {
  it("signal already aborted → rejects with AbortError, no Worker constructed", async () => {
    const controller = new AbortController();
    controller.abort();

    const promise = runTerrainCdtInWorker(baseOpts, { signal: controller.signal });

    await expect(promise).rejects.toMatchObject({ name: "AbortError" });
    // The early-return path executes before `new TerrainCdtWorker()`.
    expect(FakeWorker.instances).toHaveLength(0);
  });

  it("abort mid-flight → terminates the worker, rejects with AbortError, cleans up", async () => {
    const controller = new AbortController();
    const promise = runTerrainCdtInWorker(baseOpts, { signal: controller.signal });

    expect(FakeWorker.instances).toHaveLength(1);
    const worker = FakeWorker.instances[0];
    expect(worker.terminated).toBe(false);

    controller.abort();

    await expect(promise).rejects.toMatchObject({ name: "AbortError" });
    expect(worker.terminated).toBe(true);
    expect(worker.terminateCalls).toBe(1);
    expect(worker.listenerCount("message")).toBe(0);
    expect(worker.listenerCount("error")).toBe(0);
  });
});

describe("runTerrainCdtInWorker — fallback path (no Worker global)", () => {
  it("synchronously runs in-process when `typeof Worker === \"undefined\"`", async () => {
    // Already covered by terrainCdt.worker.test.ts via the same protocol
    // function, but exercising the host's fallback branch here keeps that
    // entry point in the coverage table even when `Worker` is stubbed out.
    vi.unstubAllGlobals();
    expect(typeof (globalThis as { Worker?: unknown }).Worker).toBe("undefined");

    const result = await runTerrainCdtInWorker(baseOpts);
    // Real `buildTerrainCdt` runs here — we just smoke that it resolves
    // without throwing and returns the expected shape.
    expect(result).toBeDefined();
    // No FakeWorker was constructed on the fallback path.
    expect(FakeWorker.instances).toHaveLength(0);
  });

  it("fallback path honours an already-aborted signal", async () => {
    vi.unstubAllGlobals();
    const controller = new AbortController();
    controller.abort();

    await expect(
      runTerrainCdtInWorker(baseOpts, { signal: controller.signal }),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(FakeWorker.instances).toHaveLength(0);
  });
});
