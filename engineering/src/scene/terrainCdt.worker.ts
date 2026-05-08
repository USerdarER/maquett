// Web Worker entry — runs `buildTerrainCdt` off the main thread (ADR-035).
//
// Imported via Vite's `?worker` query suffix from `terrainCdt.workerHost.ts`.
// The host serializes opts, posts a `run` message, and awaits `done` /
// `error`. Phase callbacks fire as `progress` messages so the UI can show a
// sub-label (`ASSEMBLY · TRIANGULATING…`).
//
// Vite bundles this module + its imports as a separate worker chunk, so it
// pulls in `cdt2d` / `clean-pslg` independently of the main app bundle. The
// `global` shim must run before that import — otherwise typedarray-pool's
// `global.__TYPEDARRAY_POOL` read throws ReferenceError at module init
// (workers don't get the index.html shim).

import "./workerGlobalShim";
import { runTerrainCdtFromSerialized, type WorkerInMessage } from "./terrainCdt.workerProtocol";

// Minimal local declaration so this file compiles under the app's DOM lib
// without pulling the webworker lib (which would clash with `self: Window`
// elsewhere). The worker-side surface we use is just `onmessage` and
// `postMessage` with a transferable list.
type WorkerCtx = {
  onmessage: ((event: MessageEvent<WorkerInMessage>) => void) | null;
  postMessage: (data: unknown, transfer?: Transferable[]) => void;
};

const ctx = self as unknown as WorkerCtx;

ctx.onmessage = (event: MessageEvent<WorkerInMessage>) => {
  const msg = event.data;
  if (msg.kind !== "run") return;
  const { generation, opts } = msg;
  try {
    const result = runTerrainCdtFromSerialized(opts, (phase) => {
      ctx.postMessage({ kind: "progress", generation, phase });
    });
    // Transfer the heights buffer to skip the structured-clone copy. Vertices
    // and triangles are arrays-of-arrays so they go through structured-clone;
    // for the audit's 900 m fixture that's ~12K vertices ≈ a few hundred KB,
    // small enough vs. the 12 s triangulation cost.
    ctx.postMessage(
      { kind: "done", generation, result },
      [result.heights.buffer],
    );
  } catch (err) {
    ctx.postMessage({
      kind: "error",
      generation,
      message: err instanceof Error ? err.message : String(err),
    });
  }
};
