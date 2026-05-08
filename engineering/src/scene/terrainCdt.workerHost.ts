// Main-thread driver for the terrain CDT Web Worker (ADR-035).
//
// `runTerrainCdtInWorker` spawns a fresh worker per call, posts the run
// message, and resolves with the `TerrainCdt`. Cancellation is wired through
// an `AbortSignal`: aborting `terminate()`s the worker and rejects with
// `AbortError` — the spec's terminate-on-restart pattern.
//
// One worker per call (rather than reusing) keeps the lifecycle simple: the
// only state the worker holds is its own `cdt2d` heap, and that goes away with
// the worker. A per-call generation counter is mostly defensive; with
// per-call workers, stale messages from a terminated worker can't reach the
// next call's listener.

import TerrainCdtWorker from "./terrainCdt.worker?worker";
import type { TerrainBuildPhase, TerrainCdt } from "./terrainMesh";
import {
  runTerrainCdtFromSerialized,
  type SerializableTerrainCdtOpts,
  type WorkerOutMessage,
} from "./terrainCdt.workerProtocol";

let nextGeneration = 0;

export interface RunTerrainCdtOptions {
  /** Aborts the in-flight worker. Resolved promise rejects with `AbortError`. */
  signal?: AbortSignal;
  /** Called when each `buildTerrainCdt` phase begins. */
  onProgress?: (phase: TerrainBuildPhase) => void;
}

export function runTerrainCdtInWorker(
  opts: SerializableTerrainCdtOpts,
  { signal, onProgress }: RunTerrainCdtOptions = {},
): Promise<TerrainCdt> {
  // Fallback for test / non-browser envs (vitest's `node` environment, SSR,
  // etc.) where the global `Worker` constructor isn't defined. Runs the same
  // logic in-process; abort/onProgress still work since the runner is sync.
  // Browser env (where it counts for perf) always takes the worker path.
  if (typeof Worker === "undefined") {
    if (signal?.aborted) {
      return Promise.reject(new DOMException("Aborted", "AbortError"));
    }
    try {
      const result = runTerrainCdtFromSerialized(opts, onProgress);
      return Promise.resolve(result);
    } catch (err) {
      return Promise.reject(err);
    }
  }
  return new Promise<TerrainCdt>((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException("Aborted", "AbortError"));
      return;
    }

    const generation = ++nextGeneration;
    const worker = new TerrainCdtWorker();

    const cleanup = () => {
      worker.removeEventListener("message", onMessage);
      worker.removeEventListener("error", onError);
      signal?.removeEventListener("abort", onAbort);
    };

    const onMessage = (event: MessageEvent<WorkerOutMessage>) => {
      const msg = event.data;
      // Stale-message guard. Per-call workers make this defensive — a
      // terminated worker shouldn't deliver more messages — but the generation
      // check costs nothing and protects against future reuse.
      if (msg.generation !== generation) return;
      switch (msg.kind) {
        case "progress":
          onProgress?.(msg.phase);
          break;
        case "done":
          cleanup();
          worker.terminate();
          resolve(msg.result);
          break;
        case "error":
          cleanup();
          worker.terminate();
          reject(new Error(msg.message));
          break;
      }
    };

    const onError = (event: ErrorEvent) => {
      cleanup();
      worker.terminate();
      reject(new Error(event.message || "Terrain CDT worker errored"));
    };

    const onAbort = () => {
      cleanup();
      worker.terminate();
      reject(new DOMException("Aborted", "AbortError"));
    };

    worker.addEventListener("message", onMessage);
    worker.addEventListener("error", onError);
    signal?.addEventListener("abort", onAbort);

    worker.postMessage({ kind: "run", generation, opts });
  });
}
