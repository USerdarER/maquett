# 3D Import Performance Audit

**Status:** Findings recorded — proposals 1 & 2 shipped; 3 & 4 parked.
**Date:** 2026-05-08
**Owner:** ugur serdar er

## Problem

3D-mode imports take 30-60 seconds for typical site bboxes. Flat-mode imports finish in 1-2 seconds. The UI fully freezes during import. This audit measures where the wall-clock time goes so the fix can be targeted instead of speculative.

## Methodology

- Build: dev (`npm run dev`), Vite HMR.
- Browser: Chrome on macOS, devicePixelRatio = 2.
- Bbox: 900 m × 720 m over Sultanahmet, Istanbul. Picked because the picker labels it "Large area — import may be slow" — representative of the slow case the user sees.
- Mode: 3D (default).
- OSM result: 869 buildings, 338 roads, 50 trees, 28 greenery polygons, 6 water bodies, 1 large water carving.
- CDT result: 31,237 vertices, 61,752 triangles.
- Two runs: first using the existing `[perf mesh]` and `[terrainMesh] cdt` logs, second with temporary sub-step timing patched into `buildTerrainCdt` to split `cleanPSLG` from `cdt2d`. Patches reverted after measurement.

## Top-level results

| Stage | Time |
|---|---:|
| `[perf mesh] waterCarvings` (1 carving) | 0 ms |
| `[perf mesh] terrain` | 42,439 ms |
| `[perf mesh] contours` | 26 ms |
| `[perf mesh] roads` | 3 ms |
| `[perf mesh] landscape` (water + parks + trees) | 10 ms |
| `[perf mesh] import effect total` | **42,479 ms** |
| `[perf buildings] rebuild 869 buildings` | 57 ms |

The terrain mesh pass alone is **99.9% of total import time**. Every other pass is under 60 ms.

## Sub-step breakdown inside `buildTerrainCdt`

| Sub-step | Time | Share of CDT |
|---|---:|---:|
| PSLG construction (perimeter + carvings + interior grid) | ~10 ms | <0.1% |
| `cleanPSLG` (31,238 → 31,237 pts) | 1,240 ms | 2.9% |
| Perimeter index re-collection | <5 ms | <0.1% |
| **`cdt2d(points, edges, { exterior: false })`** | **41,161 ms** | **97.0%** |
| Per-vertex height sampling (point-in-ring + `heightFn`) | ~20 ms | <0.1% |

The bottleneck is a single library call: `cdt2d` at [`engineering/src/scene/terrainMesh.ts:171`](../src/scene/terrainMesh.ts).

## Hypothesis disconfirmation

A pre-measurement static analysis suggested the cost was distributed across CDT triangulation (60-70%), contour marching (20-30%), and water-carving point-in-polygon tests (5-10%). Measurement disconfirms this:

- Contour marching: predicted 20-30% → actual 0.06%.
- Water carving prep: predicted 5-10% → actual 0%.
- CDT pipeline: predicted 60-70% → actual 99.9%.
- Within the CDT pipeline, `cleanPSLG` was the suspected hot loop → actual 2.9%; `cdt2d` itself was the killer at 97%.

Lesson: never optimize from theoretical complexity alone. Run the diagnostic first.

## Why `cdt2d` is slow

`cdt2d` is a pure-JavaScript Constrained Delaunay Triangulation library. Its asymptotic complexity is O(N log N), but the JS constant factor is large, and the constraint-edge handling in particular requires repeated edge-flipping passes. For ~31k points plus thousands of constraint edges (perimeter subdivision + every water-ring segment), the call takes 41 seconds on a modern machine.

It also runs synchronously on the main thread, which is why the UI fully freezes for the duration — there is no opportunity to render a progress indicator.

## Solution proposals

Ranked by lift relative to engineering effort. None of these are started; each would need its own spec before work begins.

### 1. Bump the cell-size floor (one-line change, ~2-4× speedup) — **SHIPPED ([#153](https://github.com/USerdarER/maquett/pull/153))**

[`engineering/src/scene/terrain.ts:195`](../src/scene/terrain.ts) currently uses:

```ts
const cellSize = Math.max(longest / TERRAIN_RES, 4);
```

Raising the floor from 4 m to 6-8 m roughly halves N. `cdt2d` does not scale linearly, so halving N typically yields a 2-4× wall-clock reduction. Visual quality on 900 m bboxes is essentially unchanged — terrain undulates at ~50 m, well above the cell size at any of these floors.

- **Estimated win:** 42 s → 10-15 s for the test bbox.
- **Risk:** wall geometry on the bbox perimeter has fewer subdivisions, which could read as coarser edges. Check on small bboxes (100-200 m) where the original 0.5 m density was already replaced by the 4 m floor.
- **Open question:** is `TERRAIN_RES = 200` the right ceiling, or should the formula change shape?

### 2. Move `buildTerrainCdt` into a Web Worker — **SHIPPED ([#155](https://github.com/USerdarER/maquett/pull/155), ADR-035)**

Same wall-clock duration, but the UI no longer freezes. This unblocks rendering a progress spinner, a cancel button, and continued map interaction during import.

- **Estimated win:** no faster, but perceived performance and UX dramatically better.
- **Cost:** non-trivial refactor. `buildTerrainCdt` is pure (no Three.js, no DOM), so it ports cleanly to a worker, but the surrounding `TopoModel.tsx` orchestration needs to handle the async boundary.
- **Worth combining with proposal 1** — Web Worker wraps a still-large but no-longer-blocking job.

### 3. Replace `cdt2d` with a faster triangulator — **PARKED**

Options:

- **WASM-compiled CDT** (e.g., CGAL or Triangle compiled via Emscripten). Typically 10-50× faster than pure-JS for problems this size.
- **`earcut`** for the simpler subset where there are no water carvings — earcut is much faster but does not support arbitrary constraint edges, only polygon holes. Fallback to `cdt2d` when carvings are present.
- **Custom incremental CDT in TypeScript** with explicit array-of-structs layout to reduce GC pressure. Larger engineering investment.

- **Estimated win:** 5-30× speedup, potentially bringing 3D imports to the same range as Flat.
- **Cost:** real project. Needs a spec, a benchmark harness against representative bboxes, and a regression check for the carving-edge property `cdt2d` currently provides (carving rings must appear as exact triangle edges — see ADR-031).

### 4. Cache CDTs by bbox — **PARKED**

For repeated imports of the same area, key the CDT on `(bbox, cellSize, carvingsHash)` and serve from `localStorage` or `IndexedDB`. Does nothing for first-time imports — the user-perceived problem.

- **Estimated win:** zero on cold imports; effectively instant on warm.
- **Cost:** moderate. Worth doing eventually but does not address the headline complaint.

## Recommendation

Ship proposal 1 (cell-size floor bump) immediately as a one-line change with a brief spec. It moves the worst case from "minute" to "tens of seconds" with minimal risk.

In parallel, scope proposal 2 (Web Worker) and proposal 3 (replace `cdt2d`) into separate specs. Proposal 2 should be done before proposal 3 — once the work is off the main thread, the choice of triangulator becomes a pure perf trade-off without UX implications.

Proposal 4 is opportunistic; revisit when import frequency grows.

## Outcome (2026-05-08)

Proposals 1 and 2 shipped together and resolved the user-visible problem — imports no longer freeze the UI, post-floor wall-clock is acceptable, and the worker plumbing makes a cancel button mechanically possible. Proposal 3 (`cdt2d` replacement) is parked at [`terrainTriangulatorReplacementSpec.md`](./terrainTriangulatorReplacementSpec.md) — the headroom is real but no longer worth the engineering cost relative to other roadmap items. Re-open if perf regresses or new fixtures push `cdt2d` back to where it was. Proposal 4 unchanged — opportunistic, revisit when import frequency grows.

## Diagnostic instrumentation note

The temporary sub-step timing patches inside `buildTerrainCdt` were reverted after this audit. The existing `[terrainMesh] cdt` and `[perf mesh] *` logs remain in place and are sufficient for whole-pass timing. If a future fix needs to compare `cleanPSLG` vs `cdt2d` again, re-add timing around lines 149 and 171 of `terrainMesh.ts`.

## References

- ADR-031 — CDT-based terrain mesh with carving rings as constraint edges.
- ADR-034 — Generation Modes (3D / Flat). [`generationModesSpec.md`](./generationModesSpec.md).
- `cdt2d` library: https://github.com/mikolalysenko/cdt2d
- `clean-pslg` library: https://github.com/mikolalysenko/clean-pslg
