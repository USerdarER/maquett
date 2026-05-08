# Replace cdt2d with a faster triangulator

**Status:** Parked (2026-05-08) — re-open only if perf regresses or new fixtures push `cdt2d` back to where it was before. The framework below stays as-is for that future case.
**Date:** 2026-05-08
**Owner:** ugur serdar er

## Why this is parked

Sibling specs [`terrainCellSizeFloorSpec.md`](./terrainCellSizeFloorSpec.md) ([#153](https://github.com/USerdarER/maquett/pull/153)) and [`terrainCdtWorkerSpec.md`](./terrainCdtWorkerSpec.md) ([#155](https://github.com/USerdarER/maquett/pull/155)) shipped together. They resolved the user-visible problem from the audit: 3D imports no longer freeze the UI, and post-floor `cdt2d` wall-clock on the audit's 900 m fixture is acceptable.

Replacing `cdt2d` is therefore deferred — the headroom is real (5–30× per the audit) but no longer worth the engineering cost relative to other roadmap items. Pick this back up if any of the following happens:

- Users start importing bboxes meaningfully larger than the audit baseline (≫ 900 m) where post-floor `cdt2d` regresses past the threshold of "acceptable wait".
- A new feature pushes more constraint edges through the triangulator (e.g. dense road network as edges, finer carvings) and the post-floor speedup no longer holds.
- A WASM CDT lands in the wider ecosystem with a clearly cheap integration path.

When that happens, **re-baseline first** — the post-floor + post-worker `cdt2d` call is much shorter than the 41 s audit baseline, so the "5×" target below should be recomputed against the new baseline before scoping the harness.

The rest of this spec — invariants, fixture matrix, harness shape, acceptance bar — is preserved verbatim as a starting point for that future work.

## Problem

`cdt2d` is the bottleneck. The audit ([`importPerformanceAudit.md`](./importPerformanceAudit.md)) measured 41,161 ms in a single `cdt2d(points, edges, { exterior: false })` call at [`engineering/src/scene/terrainMesh.ts:171`](../src/scene/terrainMesh.ts) — 97 % of total import wall-clock on the 900 × 720 m Sultanahmet fixture.

Even after the cellSize floor bump ([`terrainCellSizeFloorSpec.md`](./terrainCellSizeFloorSpec.md)) trims it to ~12 s and the worker port ([`terrainCdtWorkerSpec.md`](./terrainCdtWorkerSpec.md)) takes the freeze off the main thread, the actual triangulation still dominates import wall-clock. The audit estimates **5–30× headroom** from a faster triangulator.

## Why this spec is scoped to evaluation, not implementation

The audit names three candidate replacements (WASM CGAL/Triangle, earcut + cdt2d fallback, custom TS incremental CDT). They sit on very different cost/risk curves, and pure-JS-vs-WASM trade-offs are notoriously fixture-sensitive. Without a benchmark harness on representative bboxes we'd be picking blind.

This spec therefore defines the **evaluation framework** — the harness, fixtures, invariant assertions, and acceptance bar. It does **not** pick a winner. A future ADR-036 records the decision *after* the harness produces numbers.

[`terrainCdtWorkerSpec.md`](./terrainCdtWorkerSpec.md) ships first so this work has zero UX risk regardless of outcome — the UI no longer freezes regardless of triangulator speed, which removes time pressure to ship a swap.

## Invariants any replacement must preserve

The current `cdt2d` call is load-bearing for several downstream consumers. Any replacement must preserve every property below.

Lifted verbatim from the [`engineering/src/scene/terrainMesh.ts:1–8`](../src/scene/terrainMesh.ts) docstring and [`DECISIONS.md` → ADR-031](../DECISIONS.md):

> Carving rings must appear as **exact triangle edges** (no staircase cliff).

> Triangles inside any carving ring are **omitted** — the water mesh covers that area.

In code terms, that's `cdt2d(points, edges, { exterior: false })` at [`engineering/src/scene/terrainMesh.ts:171`](../src/scene/terrainMesh.ts) where every carving ring's segments are passed in as `edges`.

**Output shape (unchanged):**

```ts
{
  vertices: [number, number][];          // XZ coords
  triangles: [number, number, number][]; // vertex indices
  heights: Float32Array;                  // Y per vertex
  perimeterIndices: {                     // for wall building
    north: number[];
    east: number[];
    south: number[];
    west: number[];
  };
}
```

**Downstream consumers (none of which tolerate a relaxed CDT):**

- Water slabs at [`engineering/src/scene/landscape.ts:250–400`](../src/scene/landscape.ts) — depends on the dropped-interior-triangle property to build flat slabs over carved basins.
- Contours at [`engineering/src/scene/terrain.ts:445–470`](../src/scene/terrain.ts) — marches over CDT triangles; cannot cross constraint edges by construction (this is what stops contours from running across shorelines).
- Perimeter walls at [`engineering/src/scene/terrain.ts:273–298`](../src/scene/terrain.ts) — reads `perimeterIndices` to build vertical bbox-edge quad strips.

## Candidates (neutral, no recommendation)

- **WASM-compiled CGAL or Triangle.** Strongest performance, full constrained Delaunay support. Costs: integration complexity, larger bundle, build pipeline change. Likely lands somewhere in the 10–50× range on this size of input.
- **earcut + cdt2d fallback.** earcut is much faster but only supports polygon-with-holes — no arbitrary constraint edges. Most imports have ≥ 1 carving today, so the fallback path runs on the slow case anyway. Probably a non-starter unless the input is restructured. Captured here for completeness.
- **Custom TypeScript incremental CDT.** Largest engineering investment. Full control over GC patterns and array layout. Worth scoping as a fallback if the WASM candidates fail the bundle-size or worker-friendliness bars.

## Benchmark harness — primary deliverable

**Location:** `engineering/src/scene/terrainCdt.bench.ts`. Node-runnable, no DOM dependency. Excluded from the main app bundle.

**Fixture matrix (6 cases):**

| Bbox | Carvings | Notes |
|---|---|---|
| 100 × 100 m | none | Smallest realistic site |
| 100 × 100 m | 1 small water ring | Constraint-edge stress at small scale |
| 300 × 300 m | none | Mid-range, plain |
| 300 × 300 m | 2 water rings | Realistic mid-range with carvings |
| 900 × 720 m | none | Audit baseline, no carvings |
| 900 × 720 m | 1 large carving + several small (Sultanahmet shape) | **The headline case from the audit** |

**Per-candidate metrics:**

- Wall-clock for the triangulation call alone, matching the audit's `[terrainMesh] cdt N points, M tris in T ms` instrumentation at [`engineering/src/scene/terrainMesh.ts:202–205`](../src/scene/terrainMesh.ts).
- Memory delta around the call (best-effort via `process.memoryUsage()`).
- Bundle-size delta on `npm run build` per candidate, including the worker chunk.
- Output validity: the invariant assertions below.

**Reporting:** the harness emits a markdown table to a sibling `terrainCdt.bench.report.md` (gitignored) so the eventual ADR-036 can cite raw numbers without forcing the harness output into the repo.

## Invariant assertions in the harness

Currently the carving-edge property is verified only visually. The harness must check it programmatically. These assertions also retroactively cover ADR-031, which has no automated test today.

For each candidate, on each fixture:

1. **Carving-edge exactness.** For every input carving-ring segment `(a, b)`, assert that some triangle in the output has both `a` and `b` as vertex indices — i.e. the segment appears as an exact triangle edge. Fail the candidate if any segment is missing.
2. **Carving-interior emptiness.** For every triangle, compute its centroid; assert the centroid does not lie strictly inside any carving ring (point-in-ring test reusing the existing helper at [`engineering/src/scene/geometry.ts`](../src/scene/geometry.ts)).
3. **Perimeter parity.** For each of the four sides, assert `perimeterIndices.<side>` covers exactly the input vertices on that bbox edge (`±1e-6` tolerance, matching today's `pickSide` at [`engineering/src/scene/terrainMesh.ts:214–225`](../src/scene/terrainMesh.ts)).

A candidate that fails any assertion is disqualified regardless of speed.

## Acceptance bar for picking a winner

A candidate qualifies for ADR-036 if it satisfies all of:

- ≥ **5×** wall-clock speedup on the 900 m + carvings fixture vs. the post-cellSize-floor `cdt2d` baseline.
- All invariant assertions pass on all 6 fixtures.
- Bundle-size delta ≤ **500 KB gzipped** (WASM allowance). Soft — revisit if a candidate exceeds it but is otherwise dramatically better.
- Worker-friendly: no DOM dependency, no top-level-await pitfalls inside the Vite worker chunk, no required `--experimental` flags in the runtime that ships to users.

If multiple candidates qualify, prefer the one with the smallest bundle-size delta at equivalent speed.

## Out of scope

- Picking the candidate. Deferred to ADR-036 after the harness runs.
- Mesh caching by bbox (audit Proposal 4). Separate, opportunistic, no impact on cold imports.
- Multi-threaded / SIMD triangulation. Revisit if the single-threaded floor becomes the bottleneck after the swap.

## Verification of the spec itself (not the implementation)

Before the harness work begins, the user reviews this spec and confirms:

- The invariants list is exhaustive vs. ADR-031 — nothing currently relied on by [`landscape.ts`](../src/scene/landscape.ts), [`terrain.ts`](../src/scene/terrain.ts), or any other consumer is missing.
- The fixture set covers the import shapes that matter (small/medium/large, with and without carvings).
- The acceptance bar matches the headline goal of "5–30× faster" from the audit and the practical limits of bundle size for a Vite-served web app.

## References

- [`importPerformanceAudit.md`](./importPerformanceAudit.md) — source audit and Proposal 3.
- [`DECISIONS.md` → ADR-031](../DECISIONS.md) — CDT-as-load-bearing-invariant; the source of the carving-edge requirement.
- [`terrainCdtWorkerSpec.md`](./terrainCdtWorkerSpec.md) — sibling spec; ships first.
- [`terrainCellSizeFloorSpec.md`](./terrainCellSizeFloorSpec.md) — sibling spec; sets the post-floor baseline this spec measures against.
- `cdt2d` library: https://github.com/mikolalysenko/cdt2d
