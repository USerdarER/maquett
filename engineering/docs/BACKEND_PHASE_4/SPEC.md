# Backend Phase 4 — Overture buildings (keyless, selectable building provider)

**Status:** in progress (2026-05-18).
**Track:** Backend — orthogonal to the sequential product phase numbering.
**Decision record:** ADR-052 in `engineering/DECISIONS.md`; builds on ADR-051 + Backend Phases 1–3. No new ADR (stays within ADR-052's architecture — the design decisions are recorded in **Decisions** below, the established per-phase-SPEC pattern).
**Issue:** [#256](https://github.com/USerdarER/maquett/issues/256).
**Brainstorm:** design agreed via the brainstorming workflow on 2026-05-18 (four scoping questions + a research pass; decisions recorded below).

---

## Goal

Add **Overture Maps buildings** as an opt-in, user-selectable building source, mirroring
the existing `ELEVATION_PROVIDERS` pattern. When selected, Overture **replaces** the OSM
building stream for that import (no dedup); everything else (roads, landscape, trees,
elevation, the `Building` type, the renderer) is untouched. Keyless: the server
HTTP-range-reads Overture's **public PMTiles** distribution (the structural twin of
Phase 2's `geotiff.js` range-read), decodes the covering tiles, clips to the ≤2 km bbox,
and maps features to `Building[]`. Any failure / unavailability falls back to the
existing OSM path, so opting in is always safe.

**Honest framing (carried from the research pass):** Overture's `height` is OSM-derived
and more complete in the US than elsewhere. The reliable, real win over today's OSM
import is **footprint completeness + consistent `num_floors`** (Overture merges OSM +
Microsoft + Google + Esri ML footprints), not a height-accuracy step-change. The SPEC
does not oversell this.

---

## Decisions (brainstormed 2026-05-18 — recorded here per ADR-052 / "decisions written down")

- **Selectable provider, replace-not-merge.** New `BUILDING_PROVIDERS` registry
  (`osm` default + `overture`), exactly mirroring `ELEVATION_PROVIDERS`. Overture
  replaces OSM buildings for that import. No OSM↔Overture dedup (Overture re-packages
  OSM, so a merge would double-count — explicitly avoided).
- **Keyless PMTiles range-read**, not a keyed hosted API and not raw GeoParquet.
  Rationale: the only genuine Overture-with-attributes access is its open cloud-native
  distribution; PMTiles is the documented, supported Cloudflare-Worker range-read
  pattern (Protomaps) and is render-oriented (carries `height` / `num_floors`). Raw
  GeoParquet (exact geometry, all attributes, AWS Open Data, `bbox` column) is the
  considered alternative — **deferred** as a future max-fidelity option; Parquet
  spatial querying in a Worker is materially more bespoke than PMTiles. No new vendor,
  no key, no secret (matches the AWS-terrain / OSM keyless ethos).
- **`building` theme only for v1.** Footprint + `height` + `num_floors` + name.
  `building_part` (Overture's Simple-3D-style stacked parts) is **out of scope** —
  Maquett's OSM path has bespoke parent/part logic (the Eiffel / Sultanahmet cover
  test); replicating it for Overture is a separate effort.
- **No cache in v1.** Phase 2/3 already established the R2/KV bbox-cache pattern; adding
  it here is a mechanical fast-follow. v1 stays a focused range-read+decode spike
  (mirrors Phase 2's Step-0 discipline). Documented as deferred, not dropped.
- **Pinned release constant.** The PMTiles release tag is a single clearly-marked
  constant in `upstreams.ts` (mirrors Phase 2's `OPENTOPOGRAPHY_DEFAULT_DEMTYPE`
  pinned-constant pattern) with a comment on how to bump it. All-properties zoom is 13
  per Overture docs; the exact max zoom is confirmed in the runtime spike.

---

## Behaviour

### Provider selection + fallback ladder

1. Import requests `buildingProvider: "overture"` (new, additive registry value;
   default stays `"osm"` so un-opted imports are byte-identical to today).
2. Client calls `GET /api/buildings/overture?south&north&west&east`.
3. Server computes the covering tiles at the chosen zoom, HTTP-range-reads the public
   Overture buildings PMTiles (keyless), decodes MVT, extracts building features
   (polygon + `height` + `num_floors` + name), clips to the exact bbox, returns a
   compact JSON feature list.
4. **Any** non-2xx / network / decode failure (timeouts re-thrown per the established
   rule) → client falls back to the existing OSM path
   (`fetchOsmDataViaApi` → `osmFeaturesToBuildings`). "Overture unavailable" silently
   behaves exactly like today — identical contract to Phase 2's fallback-to-AWS.
5. Client `/api` unreachable → existing Backend Phase 1 fallback applies to the OSM
   path. The OSM baseline is always reachable.

Only the **buildings** stream changes when Overture is selected. Roads, landscape,
trees, elevation, `ImportedScene`, and the renderer are untouched.

---

## File layout

```
engineering/
├── functions/_lib/
│   ├── upstreams.ts                 EDIT — OVERTURE_BUILDINGS_PMTILES_URL +
│   │                                       pinned OVERTURE_RELEASE constant
│   ├── pmtiles.ts                   NEW  — pure: tile cover math for a bbox @ zoom;
│   │                                       PMTiles directory/range math; thin range-read adapter
│   ├── overtureBuildings.ts         NEW  — pure: MVT feature → {ring, height, floors,
│   │                                       name}; exact-bbox clip
│   ├── pmtiles.test.ts              NEW  — tile-cover + key math (pure)
│   ├── overtureBuildings.test.ts    NEW  — feature mapping + bbox clip (pure)
│   └── app.ts                       EDIT — GET /api/buildings/overture route
├── src/geo/
│   ├── types.ts                     EDIT — BUILDING_PROVIDERS + BuildingProvider +
│   │                                       DEFAULT_BUILDING_PROVIDER (additive)
│   ├── overtureImport.ts            NEW  — pure overtureFeaturesToBuildings(features,
│   │                                       proj) reusing polygonToBuilding
│   ├── overtureImport.test.ts       NEW  — converter unit tests
│   ├── apiClient.ts                 EDIT — fetchOvertureBuildingsViaApi(bbox) +
│   │                                       OSM fallback (timeouts re-thrown)
│   ├── importOrchestrator.ts        EDIT — buildingProvider dispatch (like elevationProvider)
│   └── ../ui/import/MapPicker.tsx   EDIT — registry-driven provider selector (auto-surfaces)
└── package.json                     EDIT — add pmtiles + MVT decoder (pbf + @mapbox/vector-tile)
```

`Building` (`scene/buildings.ts`), the renderer, roads/landscape/tree/elevation
modules, and `coordinateConvert.ts` are **unchanged**. New deps mirror Phase 2's
`geotiff` addition (cloud-native decode in the Worker).

---

## Step plan

Each step ends with `npm run type-check` + `npm run build` + `npm run lint` clean and
the vitest suite green. Non-breaking until the final orchestrator/MapPicker cutover.

- **Step 1 — registry.** `types.ts`: `BUILDING_PROVIDERS` (`osm` default, `overture`),
  `BuildingProvider`, `DEFAULT_BUILDING_PROVIDER = "osm"`. Additive; nothing dispatches
  on it yet.
- **Step 2 — pure tile + clip math.** `pmtiles.ts` (bbox→covering tiles @ zoom, PMTiles
  offset/length math) and `overtureBuildings.ts` (MVT feature → `{ring, height,
  floors, name}`, exact-bbox clip), both unit-tested node-vitest (mirrors
  `cog.ts` / `elevationQuery.ts`).
- **Step 3 — backend route.** `app.ts` `GET /api/buildings/overture`: validate bbox
  (reuse the `elevationQuery` parsing style), range-read the pinned PMTiles, decode,
  clip, return compact JSON. `console.warn`/`error` on failure (Phase 3 observability
  discipline; never log anything sensitive — nothing sensitive here, but keep the
  pattern). The range-read+MVT-decode-in-Workers is the runtime-verify spike.
- **Step 4 — client converter + fallback.** `overtureImport.ts`
  `overtureFeaturesToBuildings(features, proj)` reusing `polygonToBuilding`;
  `apiClient.ts` `fetchOvertureBuildingsViaApi(bbox)` → on any failure fall back to
  the OSM path; timeouts re-thrown.
- **Step 5 — cutover.** `importOrchestrator.ts` dispatches the buildings stream by
  `buildingProvider` (default `osm` = byte-identical today); `MapPicker` surfaces the
  registry selector exactly like the elevation picker. PROGRESS + ROADMAP updated;
  full gate.

---

## Verification flow

1. `npm run type-check` + `npm run build` + `npm run lint` clean; new `pmtiles` /
   `overtureBuildings` / `overtureImport` unit tests green; existing geo + functions
   suites untouched + green.
2. `wrangler pages dev`: import a well-mapped city (e.g. Istanbul) with
   `buildingProvider: overture` → buildings render with sensible heights/floors;
   footprint coverage visibly ≥ the OSM import of the same bbox.
3. Import an OSM-sparse area with `overture` → buildings appear where the OSM import
   showed few/none (the real win).
4. Force the PMTiles fetch to fail → import silently falls back to OSM buildings;
   scene identical to today, no user-visible error.
5. Default provider (`osm`, unspecified) import is byte-identical to today.

---

## Risks / things to watch

- **PMTiles + MVT decode in the Workers runtime** — the Phase-4 spike (like Phase 2's
  geotiff-in-Workers). Pure tile/clip math is node-tested; the decode adapter is thin
  and runtime-verified via `wrangler pages dev`. Abort/raw-GeoParquet-pivot criteria
  documented if the Worker can't decode within limits.
- **MVT geometry is tiled/generalized.** At the all-properties zoom (13) building
  footprints must be detailed enough for ≤2 km massing — confirm in the spike; bump
  zoom if needed (a ≤2 km bbox stays a small, bounded tile count).
- **Release pinning / freshness.** Pinned constant; document the bump procedure.
  Overture tiles releases can lag data releases.
- **Height honesty.** Don't present Overture as "more accurate heights." The reliable
  gain is footprint completeness + consistent `num_floors`. UI copy reflects this.
- **No cache (v1).** Every Overture import is a cold range-read; acceptable for a
  ≤2 km, opt-in path; cache is the documented fast-follow.

---

## As-built (runtime-confirmed 2026-05-18)

Verified under `wrangler pages dev` (the spike the phase hinged on — now retired):

- **PMTiles + MVT decode runs in the Workers runtime.**
  `GET /api/buildings/overture` for a ~1 km Istanbul bbox returned **HTTP 200
  with ~123 KB of real building footprints** (many features, lon/lat rings) in
  ~2.3 s. No `[api/buildings/overture] failed` and no `[import] Overture
  buildings unavailable — using OSM` — it neither errored nor fell back.
- **The pinned release + mapping are valid.** At spike time
  `OVERTURE_TILES_RELEASE = "2024-08-20"` resolved (no 404) and the `building`
  layer + property reads produced features. The pin was **subsequently bumped
  to `2026-01-21`** (issue #259 / PR #260) — the newest release in
  `overturemaps-tiles-us-west-2-beta` as of 2026-05-18 — and the live
  range-read on the new tag was **then re-confirmed via the same runbook**
  (2026-05-18: `GET /api/buildings/overture` for the Istanbul bbox returned
  HTTP 200 with real lon/lat footprint rings, no error/fallback — same
  footprint-rich/height-sparse shape as the `2024-08-20` confirmation). (Other
  releases / non-Istanbul coverage / `building_part` remain documented future
  work.)
- **Height sparsity confirms the honest framing.** Sampled returned features
  carry `ring` but little/no `height`/`num_floors` — exactly as stated: the
  reliable win is footprint completeness; height-less features render at the
  default floor count (same as untagged OSM). Not a defect.
- **~2.3 s cold read validates the "cache as fast-follow" call** — acceptable
  for an opt-in ≤2 km path; the R2/KV cache stays a deferred mechanical follow.

> **Correction (2026-05-18, issue [#265](https://github.com/USerdarER/maquett/issues/265)).**
> The "Overture tiles carry all properties at zoom 13" premise above — and the
> "height sparsity confirms the honest framing" bullet — were a **zoom
> artifact, not a property of the data**. Overture's tiled PMTiles strip
> *every* real attribute below the archive's own maxzoom; at z13 (the value
> Phases 4–6 read) `building`/`building_part` features carry only
> `@*_source` tags. Istanbul buildings/parts are in fact richly attributed at
> the archive maxzoom (14). The footprint-completeness win still stands, but
> the height story was misattributed. Fixed in the Phase 6 follow-up
> (`readOvertureTiles` now reads each archive at its `header.maxZoom`); see
> `BACKEND_PHASE_6/SPEC.md` → As-built. The `building_part` "future work"
> note above is superseded by Phase 6 (#263/#264) + this fix.
- **Incidental:** `GET /api/elevation/opentopography` also returned 200 with
  the dev key in the same run, so **Phase 2's geotiff-in-Workers path is
  runtime-confirmed too** (it was carried as unverified across Phases 2–4).

The SPEC's "runtime-only / unverified" caveat is retired for the happy path.

---

## Out of scope (deferred to later backend phases / fast-follows)

- R2/KV bbox cache for the buildings payload (mechanical fast-follow; Phase 2/3 pattern).
- Overture `building_part` stacked massing (separate effort vs the OSM parent/part path).
- Raw-GeoParquet max-fidelity path (exact geometry / all attributes).
- Overture themes other than `building` (places, transportation, divisions).
- OSM↔Overture merge/dedup (deliberately replace-not-merge per the brainstorm).
- A visible scene/StatusBar attribution credit line (carried from Phase 2/3 deferred
  list — Overture attribution string rides in the response; a UI credit line is the
  same UI/licensing-polish follow-up).
- Imagery draping, server-side reprojection, auth/quotas (unchanged deferral list;
  ADR-051 stays authoritative for elevation default).
