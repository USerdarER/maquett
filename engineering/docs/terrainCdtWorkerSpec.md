# Terrain CDT in a Web Worker

**Status:** Draft
**Date:** 2026-05-08
**Owner:** ugur serdar er

## Problem

3D import currently runs `buildTerrainCdt` synchronously on the main thread. On the audit's 900 m fixture this freezes the UI for 42 s; even after the cellSize floor bump in [`terrainCellSizeFloorSpec.md`](./terrainCellSizeFloorSpec.md) it will still freeze for ~12 s, which is long enough to be jarring and prevents any progress indicator from rendering. The audit ([`importPerformanceAudit.md`](./importPerformanceAudit.md)) notes:

> It also runs synchronously on the main thread, which is why the UI fully freezes for the duration — there is no opportunity to render a progress indicator.

This spec moves `buildTerrainCdt` into a Web Worker. Wall-clock duration is unchanged; what changes is the user-perceived experience and the affordances (progress, cancel) that become possible.

## Goal & non-goals

**Goal**

- Identical `TerrainCdt` output, executed on a worker thread.
- Main thread stays responsive during import — map can be panned, workspace tabs switched, settings adjusted.
- Per-phase progress events from worker → main, hooked into the existing import-step UI.
- Terminate-on-restart cancellation: launching a new import while a previous one is mid-flight aborts the previous worker without leaking its result into the scene.
- No regression in correctness or wall-clock perf vs. the in-process baseline.

**Non-goals**

- Changing the triangulator. That's [`terrainTriangulatorReplacementSpec.md`](./terrainTriangulatorReplacementSpec.md).
- A user-visible cancel button. The plumbing supports it; the UI follow-up is separate work.
- Multi-worker parallelism (per-bbox tile triangulation, etc.).
- Changing `importFromBbox`'s outer promise shape — it already returns `Promise<ImportedScene>`; only the in-effect mesh build moves.

## Architecture

### Worker module

New file `engineering/src/scene/terrainCdt.worker.ts`. Wraps `buildTerrainCdt` exactly as it lives at [`engineering/src/scene/terrainMesh.ts:83`](../src/scene/terrainMesh.ts) today; no behaviour change, only a message-driven shell. The function is already pure (ADR-031: "Pure data layer") so the port is mechanical.

### Vite wiring

Vite 8's native `?worker` query suffix:

```ts
import TerrainCdtWorker from './terrainCdt.worker.ts?worker';
const worker = new TerrainCdtWorker();
```

No plugin or `vite.config.ts` change required.

### Boundary problem — `heightFn`

`buildTerrainCdt`'s `heightFn: (x, z) => number` ([`engineering/src/scene/terrainMesh.ts:18–45`](../src/scene/terrainMesh.ts)) is a **closure** over the imported elevation grid plus the carving basin descriptors. Closures cannot cross a `postMessage` boundary.

Solution: drop `heightFn` from the worker's input. Send instead the data the in-process closure currently captures:

- the elevation grid as a `Float32Array` plus its `width`, `height`, `originX`, `originZ` metadata,
- the carving rings (already plain arrays of `[x, z]` pairs) and `basinDepth`,
- any other inputs the closure relies on.

Reconstruct an equivalent `heightFn` inside the worker at the top of the call. The audit measured per-vertex height sampling at ~20 ms total, so this stays trivial.

This convention — *closures stay main-side, their captured data crosses the boundary* — is recorded in ADR-035 so future workerised passes can apply it without re-deciding.

### Output transferability

`TerrainCdt` is already plain arrays plus a `Float32Array` ([`engineering/src/scene/terrainMesh.ts:18–45`](../src/scene/terrainMesh.ts)) — no Three.js objects, no DOM references. Use the `Transferable` list on the `done` post for `heights.buffer`; the vertex/triangle/perimeter arrays are small enough that structured-clone is fine.

### Message protocol

| Direction | Payload |
|---|---|
| main → worker | `{ kind: 'run', generation: number, opts: SerializableTerrainCdtOpts }` |
| worker → main | `{ kind: 'progress', generation, step: 'pslg' \| 'cleanPSLG' \| 'cdt2d' \| 'heights' }` |
| worker → main | `{ kind: 'done', generation, result: TerrainCdt }` |
| worker → main | `{ kind: 'error', generation, message: string }` |

The `generation` field on every message lets the main thread ignore stale events from terminated workers.

### Race / cancel handling

Rapid re-import is real today — [`engineering/src/App.tsx:51–106`](../src/App.tsx) already manages an `isImporting` flag and lets the user pick a new bbox while one is mid-flight.

Strategy: **terminate-on-restart.** On a new import, call `worker.terminate()` on the in-flight worker and spawn a fresh one. `cdt2d` is a single synchronous call inside the worker — there's no opportunity to interleave a cooperative cancel check; terminating the entire worker is the only honest cancellation. A `generation` counter on the main side discards any pre-termination messages already in flight.

## TopoModel.tsx changes

The `importedScene` effect at [`engineering/src/scene/TopoModel.tsx:375–537`](../src/scene/TopoModel.tsx) calls `buildTerrainMesh()` synchronously at line 429 today. Refactor:

1. Spawn the worker on component mount; terminate it on unmount and on every new run.
2. Inside the effect, serialise the inputs into the worker-friendly `SerializableTerrainCdtOpts` shape, post `run`, and `await` the `done` message (or rejection on termination).
3. Run the existing scene-side wiring (`BufferGeometry` construction, `scene.add`, camera/fog updates) on the result. This stays main-thread because it needs the GL context anyway and the audit measured it at < 60 ms.

Three.js geometry construction does **not** move to the worker.

## Progress UI integration

The existing UI surfaces a coarse three-step label (`ELEVATION` → `MAP DATA` → `ASSEMBLY`) driven by `importStep` at [`engineering/src/App.tsx:64`](../src/App.tsx) and `IMPORT_STEP_LABELS` at [`engineering/src/ui/shell/TopChrome.tsx:25–28`](../src/ui/shell/TopChrome.tsx). Extend the `ASSEMBLY` step to display sub-labels driven by worker `progress` messages — e.g. `ASSEMBLY · TRIANGULATING…`, `ASSEMBLY · SAMPLING HEIGHTS…`. The label set is closed and small; no architectural change to the import-step state machine.

## Risks

- **Output divergence.** The worker version produces a subtly different mesh because `heightFn` is rebuilt rather than passed. *Mitigation:* a Node-runnable comparison test (`engineering/src/scene/terrainCdt.worker.test.ts`) imports the worker entry and the in-process entry, runs them on a small fixture, and asserts byte-identical `vertices` / `triangles` / `heights`.
- **Bundle size.** The worker chunk pulls in `cdt2d` and `clean-pslg`, possibly duplicating them in a separate chunk. *Mitigation:* Vite 8 splits worker chunks automatically; verify the chunk is < 200 KB gzipped on `npm run build`.
- **Module resolution mismatch.** Worker code can't always pull Vite-only paths. *Mitigation:* use only relative imports inside `terrainCdt.worker.ts`; no aliases.
- **Stale-message races.** A `done` message arriving after a `terminate()` should be discarded. *Mitigation:* the generation counter + early-return on mismatch.
- **Browser `global` shim.** Workers boot independently of [`index.html`](../index.html), so the `globalThis.global = globalThis` shim added there for `typedarray-pool` (transitive via `clean-pslg` → `box-intersect`, ADR-031) doesn't reach the worker. The dep reads `global.__TYPEDARRAY_POOL` at module-init time, so the worker would throw `ReferenceError: global is not defined` before its `onmessage` handler ever runs. *Mitigation:* a one-line [`workerGlobalShim.ts`](../src/scene/workerGlobalShim.ts) imported as the **first** import of `terrainCdt.worker.ts`, before the protocol module pulls in `clean-pslg`.

## Acceptance criteria

- Map can be panned/zoomed and the workspace tab can be switched while a 900 m import is mid-flight. The dev compass at [`engineering/src/ui/workspaces/Workspace3D.tsx`](../src/ui/workspaces/Workspace3D.tsx) (rotates with camera heading) keeps animating.
- The `[perf mesh] terrain` log time is unchanged within ±10 % vs. the pre-worker baseline (no perf regression from boundary overhead).
- Worker–vs–in-process equality test passes on small (100 m), medium (300 m), and large (900 m) fixtures.
- Triggering a second import while the first is running cancels the first: only the second mesh appears, no leak.
- `npm run type-check`, `npm run lint`, `npm run build` clean.

## Verification

`npm run dev`, start the 900 m Sultanahmet fixture import. While running:

1. Pan the map, switch between 3D / 2D / Export workspace tabs — UI must remain responsive (visible frame rate, no input lag).
2. From the Map Picker, pick a different bbox and click Import — the first mesh must never appear; only the second's `[perf mesh] terrain` log line should fire.

Then:

3. Run the byte-equality test (`npm test -- terrainCdt.worker`).
4. `npm run build`; check the Vite output report for the `terrainCdt.worker` chunk size.

## ADR

ADR-035 — "Run terrain CDT in a Web Worker" — appended to [`DECISIONS.md`](../DECISIONS.md) records the architectural commitment to introduce workers as a build pattern, the closures-stay-main convention, and the terminate-on-restart cancel model.

## References

- [`importPerformanceAudit.md`](./importPerformanceAudit.md) — original audit and proposal.
- [`DECISIONS.md` → ADR-031](../DECISIONS.md) — CDT terrain mesh; declares `buildTerrainCdt` is a pure data layer.
- [`DECISIONS.md` → ADR-035](../DECISIONS.md) — the paired decision record for this spec.
- [`terrainCellSizeFloorSpec.md`](./terrainCellSizeFloorSpec.md) — sibling spec; the floor bump can land first or alongside.
- [`terrainTriangulatorReplacementSpec.md`](./terrainTriangulatorReplacementSpec.md) — sibling spec; parked (2026-05-08) since this PR + the cell-size floor PR resolved the user-visible problem.
