// Shared message protocol between the main thread and `terrainCdt.worker.ts`.
//
// The CDT builder takes a `heightFn` closure (ADR-031), and closures cannot
// cross `postMessage`. ADR-035 records the convention: closures stay
// main-side, their *captured data* crosses the boundary. The worker rebuilds
// an equivalent function from that data.
//
// This module defines the serialized opts shape, the four message kinds
// (`run`/`progress`/`done`/`error`), and `runTerrainCdtFromSerialized` — the
// pure logic the worker runs and the equality test calls in-process. Keeping
// it out of `terrainCdt.worker.ts` lets the test import it without spinning up
// a worker (jsdom-free, Node-runnable).

import type { ElevationGrid } from "../geo/types";
import { makeGetHeightFromGrid } from "../geo/elevationImport";
import {
  buildTerrainCdt,
  type TerrainBuildPhase,
  type TerrainCdt,
  type TerrainCdtCarving,
} from "./terrainMesh";

/**
 * Serializable replacement for the `heightFn` closure. Each variant carries the
 * data the closure would have captured; the worker reconstructs the function.
 *
 * - `flat`: ADR-034 flat mode. Reconstructs to `() => 0`.
 * - `grid`: imported elevation grid + world dims. Reconstructs via
 *   `makeGetHeightFromGrid` — the same function the main thread uses, so the
 *   worker output is bit-for-bit identical to the in-process path.
 */
export type SerializableHeightSource =
  | { kind: "flat" }
  | {
      kind: "grid";
      grid: ElevationGrid;
      worldWidth: number;
      worldHeight: number;
    };

/** Plain-data form of `TerrainCdtOpts` minus the `heightFn` closure. */
export interface SerializableTerrainCdtOpts {
  width: number;
  height: number;
  cellSize: number;
  carvings: ReadonlyArray<TerrainCdtCarving>;
  basinDepth: number;
  heightSource: SerializableHeightSource;
}

// --- Worker message kinds --------------------------------------------------
//
// Every message carries `generation`. Each `runTerrainCdtInWorker` call mints
// a fresh generation; main-side filters discard stale messages from terminated
// workers (defense-in-depth on top of `worker.terminate()`).

export type WorkerInMessage = {
  kind: "run";
  generation: number;
  opts: SerializableTerrainCdtOpts;
};

export type WorkerOutMessage =
  | { kind: "progress"; generation: number; phase: TerrainBuildPhase }
  | { kind: "done"; generation: number; result: TerrainCdt }
  | { kind: "error"; generation: number; message: string };

/**
 * Reconstruct an equivalent height function from the serialized source.
 * Inverse of "what the main-thread closure captured".
 */
export function reconstructHeightFn(
  source: SerializableHeightSource,
): (x: number, z: number) => number {
  if (source.kind === "flat") return () => 0;
  return makeGetHeightFromGrid(source.grid, source.worldWidth, source.worldHeight);
}

/**
 * Pure entry point exercised by both the worker and the byte-equality test.
 * Rebuilds the height function from `heightSource`, then delegates to the
 * existing `buildTerrainCdt`. Output is byte-identical to the in-process path
 * so long as `makeGetHeightFromGrid` is deterministic (it is — pure math over
 * the captured `Float32Array`).
 */
export function runTerrainCdtFromSerialized(
  opts: SerializableTerrainCdtOpts,
  onProgress?: (phase: TerrainBuildPhase) => void,
): TerrainCdt {
  const heightFn = reconstructHeightFn(opts.heightSource);
  return buildTerrainCdt({
    width: opts.width,
    height: opts.height,
    cellSize: opts.cellSize,
    carvings: opts.carvings,
    basinDepth: opts.basinDepth,
    heightFn,
    onProgress,
  });
}
