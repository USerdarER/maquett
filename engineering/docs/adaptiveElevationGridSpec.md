# Adaptive elevation grid (full resolution regardless of area)

**Status:** Accepted
**Date:** 2026-05-17
**Owner:** Ugur Serdar Er

## Problem

The elevation grid is a fixed 10×10 (100 points) no matter the imported area.
Both fetchers default `cols=10, rows=10` ([`geo/elevationImport.ts`](../src/geo/elevationImport.ts) `fetchElevationGrid`, [`geo/awsTerrainImport.ts`](../src/geo/awsTerrainImport.ts) `fetchAwsTerrainElevationGrid`) and [`geo/importOrchestrator.ts`](../src/geo/importOrchestrator.ts) called them with `bbox` only, so the defaults always won.

A ~200 m site samples at ~22 m spacing (fine — finer than the source DEM). But at the 2 km `BBOX_HARD_CAP_METRES` ceiling a 10×10 grid is ~220 m spacing: ridgelines and valleys are smoothed flat. The source DEM is ~30 m globally (Copernicus GLO-30 via Open-Meteo; Joerd mosaic at zoom 12 via AWS), so the *real* detail of a large site is being thrown away.

## Change

Size the grid from the bbox's real-world metres so spacing tracks the source resolution.

1. New pure helper `adaptiveGridSize(sideMetres, maxGrid)` + constants in [`geo/elevationImport.ts`](../src/geo/elevationImport.ts):
   - `TARGET_SPACING_M = 30` — source DEM native resolution; finer is interpolation only.
   - `MIN_GRID = 10` — floor; preserves the historical small-site grid.
   - `MAX_GRID = 70` — ceiling; 2 km / 30 ≈ 67 → 70 (≈4900 pts, within the downstream-safe budget).
   - `OPEN_METEO_MAX_GRID = 25` — lower cap for Open-Meteo's serial GET API.
   - Formula: `clamp(MIN_GRID, maxGrid, ceil(sideMetres / TARGET_SPACING_M) + 1)`. The `+1` is load-bearing: `buildSampleGrid` and the AWS resample loop divide by `cols-1`, so `n` points give `n-1` intervals of ≈30 m.
2. [`geo/importOrchestrator.ts`](../src/geo/importOrchestrator.ts): the `ELEVATION_FETCHERS` dispatcher type becomes `(bbox, cols, rows) => Promise<ElevationGrid>`; dimensions are computed once from the already-available `proj.worldWidth/worldHeight` and threaded into the chosen fetcher. Flat mode is unchanged (still a 2×2 zero grid).
3. [`geo/types.ts`](../src/geo/types.ts): `DEFAULT_ELEVATION_PROVIDER` → `"aws-terrain-tiles"`; provider copy de-staled.

## Why these decisions

- **~30 m target, not finer.** The DEM has no real data below ~30 m; a denser grid is pure interpolation at extra memory/compute cost. (User-confirmed.)
- **AWS becomes the default and gets the full adaptive grid.** It already downloads the full-res mosaic and discarded ~99.7% by resampling to 10×10 — scaling the output is free, keyless, no quota. (User-confirmed.)
- **Open-Meteo stays selectable but grid-capped.** It is a serial GET API capped at 25 coords/request: a full ~30 m grid on a 2 km site would be ~180 sequential requests (~30 s, rate-limit abuse). `OPEN_METEO_MAX_GRID = 25` → 25 serial GETs (a few seconds), still ~3× finer than the old fixed 10×10 on a 2 km site.

## Mesh check (no change required — verified)

The rendered terrain mesh tessellates at `cellSize = Math.max(longest / TERRAIN_RES, 8)`, `TERRAIN_RES = 200` ([`scene/terrain.ts`](../src/scene/terrain.ts) `buildTerrainMesh`). At the 2 km cap `cellSize = 10 m` — finer than the new ~30 m grid, so the denser grid is fully expressed in the mesh. The 8 m floor is a deliberate cdt2d-perf decision ([`terrainCellSizeFloorSpec.md`](./terrainCellSizeFloorSpec.md)); scaling it would add triangles for zero real detail. **`TERRAIN_RES`/`cellSize` are intentionally left untouched.**

## Risk

- **Open-Meteo cap is a latency/quality tradeoff**, not a correctness boundary. 25 is defensible; the next rung (35 → ~49 GETs) is a one-constant change if product wants more.
- **Default-provider swap** reroutes every no-explicit-provider `importFromBbox` call to AWS. `importOrchestrator.test.ts` legacy tests had `elevationProvider: "open-meteo"` added to preserve their intent; `type-check` (forced by the dispatcher signature change) + the focused test run guard against a missed site.

## Acceptance criteria

- `npm run type-check` and `npm run lint` clean.
- Full vitest suite green, including the new `adaptiveGridSize` suite and the 3 new orchestrator tests (AWS default, AWS large-bbox scale-up, Open-Meteo cap).
- Small (~200 m) imports unchanged (grid still 10×10).
- Large (~2 km) AWS imports produce a ≫100-point grid and visibly sharper terrain.

## Verification

`cd engineering && npm run type-check && npm run lint && npm test`.

`npm run dev` → http://localhost:5173:
1. Large ~2 km area (AWS is now the default): console `[perf elevation] aws grid total <N> pts`, N ≈ 4900; ridgelines/valleys visibly sharper.
2. Small ~200 m area with AWS: grid clamps to 10×10 = 100 pts; terrain unchanged vs. today.
3. Open-Meteo on a large ~2 km area: ≤ ~25 serial `[perf elevation] batch …` lines; completes in a few seconds, UI responsive.
4. Flat mode, any size: no elevation fetch (orchestrator short-circuit), unchanged.

## References

- [`DECISIONS.md` → ADR-051](../DECISIONS.md) — this decision.
- [`terrainCellSizeFloorSpec.md`](./terrainCellSizeFloorSpec.md) — the mesh `cellSize` floor (why the mesh needs no change here).
- [`DECISIONS.md` → ADR-035](../DECISIONS.md) — CDT terrain mesh worker (downstream consumer; safe at ~5k points).
