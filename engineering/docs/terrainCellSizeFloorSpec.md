# Terrain CDT cell-size floor bump

**Status:** Draft
**Date:** 2026-05-08
**Owner:** ugur serdar er

## Problem

3D import for site bboxes spends 97 % of its wall-clock time inside `cdt2d` at [`engineering/src/scene/terrainMesh.ts:171`](../src/scene/terrainMesh.ts) — 41 s of the audit's 42.5 s total on the 900 × 720 m Sultanahmet fixture. Methodology and full breakdown live in [`importPerformanceAudit.md`](./importPerformanceAudit.md).

The audit's first proposal is a one-line change: raise the `cellSize` floor in [`engineering/src/scene/terrain.ts:195`](../src/scene/terrain.ts) from 4 m to 8 m. This shrinks the CDT input ~3× on the audit's 900 m fixture and is expected to bring the worst case down from 42 s to roughly 12 s.

## Change

[`engineering/src/scene/terrain.ts:195`](../src/scene/terrain.ts):

```ts
const cellSize = Math.max(longest / TERRAIN_RES, 4);
//                                                ^
// Replace 4 with 8.
```

`TERRAIN_RES = 200` at [`engineering/src/scene/terrain.ts:94`](../src/scene/terrain.ts) stays untouched. Nothing else moves.

## Why 8 m and not 6 m

The audit's safe range was 6–8 m. Choose **8 m** to maximise the lift inside that range.

For the 900 × 720 m fixture, `longest / TERRAIN_RES = 900 / 200 = 4.5` — the existing 4 m floor barely binds. Bumping to:

| Floor | cellSize on 900 m bbox | Linear shrink | Interior-grid points (≈ 2D) |
|---|---|---|---|
| 4 m (current) | 4.5 m | — | 1× |
| 6 m | 6 m | 1.33× | 1.78× fewer |
| 8 m | 8 m | 1.78× | **3.16× fewer** |

`cdt2d`'s super-linear cost converts a ~3× point reduction into roughly the audit's predicted 2–4× wall-clock improvement, putting the test bbox in the 10–15 s band.

## Two consumers of cellSize, not one

The audit named the visible risk (perimeter walls) but the speedup driver is a separate consumer. Both live downstream of this change:

1. **Interior CDT grid density** at [`engineering/src/scene/terrainMesh.ts:132–146`](../src/scene/terrainMesh.ts) — drives the `cdt2d` input size. **Source of the speedup.**
2. **Bbox perimeter wall quad density** at [`engineering/src/scene/terrain.ts:273–298`](../src/scene/terrain.ts) — drives the visible vertical-wall geometry around the bbox edge. **Source of small-bbox visual regression risk.**

## Risk: small-bbox visual regression

The floor only binds when `longest < TERRAIN_RES × floor`. With floor = 8 m that's `longest < 1600 m` — every bbox under 1.6 km becomes coarser. The worst impact is at 100–200 m bboxes where cellSize doubles exactly (4 → 8 m): each perimeter wall halves its quad count and the interior grid drops from ~25 × 25 to ~13 × 13 points.

The current test suite at [`engineering/src/scene/terrainMesh.test.ts`](../src/scene/terrainMesh.test.ts) only exercises ≤ 100 × 100 m fixtures and only checks counts/topology, not visual fidelity. **Manual visual checks are required at 100 m, 200 m, and 900 m before merge.**

If 100 m bboxes look noticeably worse (visible staircase walls, smoothed-out shoreline detail), fall back to 6 m as the floor.

## Open question (deferred)

The audit asks: is `TERRAIN_RES = 200` the right ceiling, or should the formula change shape (e.g., adaptive cellSize driven by terrain roughness or bbox area)? Not solved here. If the recommendation later shifts toward a more sophisticated formula, that work belongs in its own spec.

## Acceptance criteria

- 900 m Sultanahmet fixture (or equivalent 800–1000 m bbox) imports with `[perf mesh] terrain` ≤ 18 s. Target band 10–15 s.
- 100 m and 200 m bboxes import without visible staircase artefacts on bbox-perimeter walls and without noticeable loss of contour detail vs. the 4 m floor (manual screenshot diff).
- `npm run type-check` and `npm run lint` clean.
- The vitest suite including [`terrainMesh.test.ts`](../src/scene/terrainMesh.test.ts) still passes unchanged.

## Verification

`npm run dev`. Import three bboxes back-to-back: 100 m, 200 m, and the audit's 900 m Sultanahmet fixture. For each:

1. Capture the `[terrainMesh] cdt N points, M tris in T ms` log line emitted at [`engineering/src/scene/terrainMesh.ts:202–205`](../src/scene/terrainMesh.ts).
2. Capture the `[perf mesh] terrain` log line.
3. Screenshot the bbox-perimeter walls and any visible water shoreline.

Compare 100 m and 200 m screenshots against the same imports on the previous build (4 m floor) and confirm no perceptible degradation. If 100 m bboxes regress, revert to `Math.max(longest / TERRAIN_RES, 6)` and re-run the same checks.

## References

- [`importPerformanceAudit.md`](./importPerformanceAudit.md) — source audit with the full measurement.
- [`DECISIONS.md` → ADR-031](../DECISIONS.md) — CDT terrain mesh; the cellSize formula and its consumers were introduced here.
