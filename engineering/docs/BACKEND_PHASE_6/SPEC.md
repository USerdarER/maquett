# Backend Phase 6 — Overture `building_part` / Simple-3D assembly

**Status:** shipped (#263/#264, 2026-05-18); **attribute-zoom fix follow-up** (#265) — see As-built.
**Track:** Backend — orthogonal to the sequential product phase numbering.
**Decision record:** ADR-052 in `engineering/DECISIONS.md`; builds on Backend Phase 4 (#256/#257), the release bump (#259/#260), and Phase 5 (#261/#262). No new ADR (stays within ADR-052's architecture — the design decisions are recorded in **Decisions** below, the established per-phase-SPEC pattern). The OSM Simple-3D parent/part mechanism this phase mirrors is ADR-043.
**Issue:** [#263](https://github.com/USerdarER/maquett/issues/263).
**Brainstorm:** the landmark-shape problem was diagnosed from running-app screenshots on 2026-05-18; the user chose this fix (option 1 — the earmarked follow-up Phase 4 deferred) and the full one-pass after a coverage-risk calibration. Decisions recorded below.

---

## Goal

When **Overture** is the map source, landmark buildings (Blue Mosque, Hagia
Sophia, Eiffel Tower) render as flat ~3-storey footprint boxes. Two stacked
causes: (1) tiled Overture is height-sparse so `overtureFeaturesToBuildings`
falls back to `DEFAULT_FLOORS = 3`; (2) the dominant cause — the Overture path
reads only the `building` layer and does **no Simple-3D parent/part assembly**,
whereas the OSM path does (ADR-043: the Eiffel / Sultanahmet cover test). Phase 4
explicitly deferred Overture `building_part` as "a separate effort vs the OSM
parent/part path" (BACKEND_PHASE_4/SPEC.md:45,:213; Phase 5:199). Phase 6 is
that earmarked follow-up.

Read Overture's `building_part` layer — a second MVT layer in the **same**
`buildings.pmtiles` — and assemble multi-part landmarks on the Overture path,
**reusing the OSM mechanism** so output is byte-identical downstream. The
renderer already supports multi-part geometry: `Building.baseY` (above-terrain
offset) and explicit `Building.height` are first-class
(`scene/buildings.ts`), and the OSM path already emits parts as separate
`Building`s. **This is a pure data-path phase: zero Three.js / scene change.**

**Honest framing (carried from the Phase 4 "height honesty" discipline; the
user accepted the coverage risk and chose the full one-pass).** This guarantees
the *mechanism* — parity with the OSM path. Visible improvement at any site
depends on Overture's tiled `building_part` coverage there, which is globally
sparser than OSM Simple-3D and regionally uneven. The PR's runtime runbook
checks the three exact landmarks so coverage evidence is on record before merge.
Graceful by construction: no parts in a bbox ⇒ behaves exactly like today
(flat footprints), never a regression.

---

## Decisions (brainstormed 2026-05-18 — recorded here per ADR-052 / "decisions written down")

- **Same archive, one pass.** `building_part` is a second MVT layer inside the
  *same* `buildings.pmtiles`. `fetchOvertureBuildings`'s `resolve` callback
  registers a second visitor — one `readOvertureTiles` pass over the same tiles
  yields `{ buildings, parts }`. Zero extra range-reads / wall-clock. Exact
  mirror of Phase 5's `fetchOvertureBase` → `{landscape, walls}`. No new
  `upstreams.ts` URL (the part layer rides the existing
  `OVERTURE_BUILDINGS_PMTILES_URL`).
- **Spatial assembly; ignore Overture `building_id`.** Reuse the OSM cover-test
  (bbox pre-filter + `pointInRing`, with bbox-only name propagation for the
  Eiffel hollow-centre nuance — ADR-043). The GERS `building_id` join is fragile
  across MVT tile clips and would diverge from the proven, test-covered logic.
  Replace-not-merge stays locked (no OSM↔Overture dedup — Phase 4/5 brainstorm
  rejected it; the user re-declined the carve-out option this session).
- **Extract-and-share the cover loop (one source of truth).** The cover-test +
  name-propagation tail of `osmFeaturesToBuildings` is factored into an exported
  pure `assembleParentsAndParts(parents, parts): Building[]` (with `pointInRing`
  + the `ParentCandidate` type exported). OSM calls it (behaviour-preserving
  relocation, *guarded by the existing Eiffel/Test-Tower regression test*
  `osmImport.test.ts`). Overture calls the same helper — the subtle Eiffel
  bbox-vs-polygon nuance cannot diverge. This is the Phase 5-blessed "additively
  export the pure OSM helpers, replicate only if exporting entangles" pattern;
  here the cover logic is regression-critical so it is shared, while the trivial
  AABB bbox computation (not subtle) is replicated.
- **Route additive.** `/api/buildings/overture` response gains a `parts` field:
  `{ features, parts, count, attribution }`. Archive-aligned-endpoint principle
  (one archive = one route = one range-read pass); attribution string unchanged.
- **Part height/min-height mapping mirrors the OSM `isPart` branch.** For each
  Overture part: `topY = height ?? numFloors*3.2 ?? DEFAULT_PART_HEIGHT(6)`,
  `baseY = minHeight ?? 0`, `extrusionH = max(0.1, topY - baseY)` (a malformed
  `minHeight ≥ height` collapses to ground level, not negative — same clamp as
  OSM). `roof_shape` maps through a cone-family table identical to osmImport's
  `ROOF_SHAPE_MAP`; any non-cone value resolves to `undefined` (cap-less),
  exactly like the OSM path.
- **Pure-core-tested + thin-runtime-adapter.** The new pure extractor
  (`extractOvertureParts`) and the converter assembly are node-vitest-tested;
  the `overtureSource.ts` two-visitor change is runtime-spike-verified with a
  defensive layer-name match (`["building_part","part","parts"]`) — same
  inherent runtime-only caveat as Phases 2–5.
- **No cache in v1.** Unchanged from Phase 4/5 — the R2/KV bbox cache is the
  documented mechanical fast-follow (#258); v1 stays a focused range-read+decode.

---

## Behaviour

### Source selection + per-layer fallback ladder (unchanged from Phase 5)

1. Import requests `mapSource: "overture"` (default stays `"osm"` → un-opted
   imports byte-identical to today).
2. `GET /api/buildings/overture` now returns `{ features, parts, count,
   attribution }` — one range-read pass over `buildings.pmtiles` reads the
   `building` **and** `building_part` MVT layers.
3. The client converts: footprints → parent `Building` candidates (Phase 4
   mapping, unchanged); parts → extruded `Building`s with `baseY` / explicit
   `height` / cone-family `roofShape`; then the shared `assembleParentsAndParts`
   cover-test drops covered parent envelopes and propagates the parent `name`
   to unnamed parts in its bbox (the Eiffel-skirt nuance).
4. Any failure (non-2xx / network / decode / timeout — all caught, none
   re-thrown) → the **buildings** layer alone falls back to `osmFeaturesTo
   Buildings`, which already does its own OSM Simple-3D assembly. An empty
   Overture result (`{features:[],parts:[]}`) is **valid** (nothing in this
   bbox) and is respected — no fallback (Phase 4/5 rule).
5. **Zero parts is graceful, not a regression.** With no parts the converter
   returns exactly the Phase 4 footprint set (`assembleParentsAndParts` with an
   empty parts list returns every parent unchanged).
6. Roads / landscape / walls / trees / monuments are **untouched** (trees +
   monuments stay OSM, user-locked Overture-gap).

---

## File layout

```
engineering/
├── functions/_lib/
│   ├── overtureBuildings.ts          EDIT — + OvertureBuildingPartFeature
│   │                                        + extractOvertureParts (pure)
│   ├── overtureBuildings.test.ts     EDIT — + extractOvertureParts cases
│   ├── overtureSource.ts             EDIT — fetchOvertureBuildings → {buildings,
│   │                                        parts}; 2nd visitor, same tile pass
│   └── app.ts                        EDIT — /buildings/overture returns `parts`
├── src/geo/
│   ├── osmImport.ts                  EDIT — export pointInRing + ParentCandidate;
│   │                                        factor assembleParentsAndParts
│   │                                        (behaviour-preserving relocation)
│   ├── overtureImport.ts             EDIT — + OvertureBuildingPartFeature;
│   │                                        overtureFeaturesToBuildings(features,
│   │                                        parts, proj) → assembled Building[]
│   ├── overtureImport.test.ts        EDIT — + multi-part assembly cases
│   ├── apiClient.ts                  EDIT — fetchOvertureBuildingsViaApi →
│   │                                        {features, parts}
│   └── importOrchestrator.ts         EDIT — buildings dispatch threads parts
```

`Building`/`RoadPath`/`LandscapeArea`/`WallSegment` types, the scene renderers,
`coordinateConvert.ts`, roads/landscape/walls/trees/monuments, the
`MapSource` registry, `MapPicker`, and `upstreams.ts` are **behaviourally
unchanged** (osmImport edits are a behaviour-preserving relocation guarded by
its existing regression test; no new ADR).

---

## Step plan

Each step ends with `npm run type-check` + `npm run build` + `npm run lint`
clean and the vitest suite green (the existing `osmImport.test.ts`
Eiffel/Test-Tower test is the regression guard for the extraction).
Non-breaking until the final orchestrator cutover.

- **Step 1 — SPEC + issue.** This document; tracking issue #263.
- **Step 2 — server.** `extractOvertureParts` + node-vitest cases (mirror
  `extractOvertureFeatures`); `overtureSource.fetchOvertureBuildings` reads the
  part layer in the same pass and returns `{buildings, parts}`; `app.ts`
  `/buildings/overture` returns the additive `parts`. The two-visitor
  range-read is the Phase-6 runtime-verify spike.
- **Step 3 — client.** Extract `assembleParentsAndParts` (OSM stays green);
  extend `overtureFeaturesToBuildings(features, parts, proj)` + unit cases;
  `apiClient` returns `{features, parts}`; orchestrator cutover.
- **Step 4 — docs + gate.** PROGRESS + ROADMAP; full gate; PR with the runtime
  re-confirm runbook.

---

## Verification flow

1. `npm run type-check` + `build` + `lint` clean; new pure cases green; the
   existing geo + functions suites untouched + green — **specifically the
   `osmImport.test.ts` Eiffel/Test-Tower cover test** (proves the
   `assembleParentsAndParts` extraction is behaviour-preserving).
2. `wrangler pages dev` + `curl '/api/buildings/overture?…'` for the
   **Sultanahmet** (Blue Mosque / Hagia Sophia) and **Eiffel Tower** bboxes →
   HTTP 200; confirm the MVT part-layer name + max zoom; expect a non-empty
   `parts` array (coverage permitting — recorded in the PR either way).
3. Import each with `mapSource: overture` → the landmarks render multi-part
   (stacked massing), not flat 3-storey footprints.
4. Force the part layer absent/empty → graceful flat fallback, the import still
   succeeds; force `/api/buildings/overture` to fail → the buildings layer
   alone falls back to OSM (which does its own Simple-3D assembly).
5. Default source (`osm`, unspecified) import is byte-identical to today.

---

## Risks / things to watch

- **Overture tiled `building_part` coverage is sparser than OSM Simple-3D and
  regionally uneven** (primary risk; user-accepted). Phase 6 delivers mechanism
  parity; visible landmark improvement is upstream-data-bound and spike-verified
  per site, reported in the PR. Phase 4 "height honesty" framing — this is not a
  defect and the SPEC does not over-promise.
- **Part MVT layer name + max zoom** inside `buildings.pmtiles` — research
  says a `building_part` layer at the all-properties zoom; the defensive
  `["building_part","part","parts"]` match + the existing bounded tile cap
  cover the unknowns; spike-confirmed (Phase 4/5 pattern).
- **OSM cover-loop extraction** is a behaviour-preserving refactor of
  regression-critical code — the existing Eiffel/Test-Tower test is the guard.
  Documented fallback if exporting entangles: replicate the loop in
  `overtureImport.ts` (no OSM change).
- **No cache (v1).** Each Overture import is cold range-reads; the part layer
  adds no extra reads (same tiles); cache is the documented fast-follow (#258).

---

## As-built / investigation (2026-05-18, issue [#265](https://github.com/USerdarER/maquett/issues/265))

The runtime runbook handed with #264 was run **after** merge (it was explicitly
"not a merge blocker"). It exposed a latent bug **inherited from Phase 4**, not
introduced by Phase 6: `overtureSource.ts` read every archive at a hardcoded
`OVERTURE_PROPS_ZOOM = 13`, but **Overture's tiled PMTiles carry full feature
attributes only at the archive's own maxzoom** — every level below maxzoom is a
generalization tile (geometry + `@*_source` tags, all real attributes
stripped). Direct probe of `buildings.pmtiles` (maxzoom 14) at the Blue Mosque:

| zoom | `building` | `building_part` |
|---|---|---|
| z13 (read pre-fix) | 1193 feats, 0 w/ height | 32 feats, 0 w/ height/min_height |
| z14 (archive maxzoom) | 4857 feats, height present | 146 feats, 126 w/ `height`, 77 w/ `min_height`, + `roof_shape` |

So Phase 6 parts arrived attribute-less → every part collapsed to the
`DEFAULT_PART_HEIGHT = 6 m` flat slab (no dome cap, no drum lift) — the
flat-blob landmarks. (This also retroactively corrects Phase 4's "Istanbul is
height-sparse" framing — a zoom artifact, not the data; see
`BACKEND_PHASE_4/SPEC.md` → As-built correction.)

**Fix:** `readOvertureTiles` reads each archive at its **own
`header.maxZoom`** (`pm.getHeader()`, memoised on the reused PMTiles instance;
buildings/transportation/base may differ), with a safe fallback. Self-correcting
across future Overture releases. A ≤2 km bbox at z14–16 stays a small bounded
tile count (`bboxTileCover` cap 64).

**Runtime-verified** (the step skipped at #264 merge) — Sultanahmet bbox via
the fixed `fetchOvertureBuildings`: buildings 267→**906**, parts 30→**140**,
parts-with-`height` ~0→**125 (89%)**, with-`min_height` 0→**77**, with
-`roof_shape` 0→**88**. Real samples: `{height:54,roofShape:"pyramidal"}`
(minaret cap), `{height:6.5,minHeight:5,roofShape:"dome"}` (dome on a 5 m
drum) — exactly the Simple-3D massing overturemaps.org renders. Phase 6's
extractor/assembly code was already correct; only the inherited zoom constant
was wrong. No new ADR (ADR-052); mirrors the #259/#260 release-bump
follow-up precedent.

---

## Out of scope (deferred to later backend phases / fast-follows)

- R2/KV bbox cache for the Overture payloads (mechanical fast-follow; see #258).
- OSM↔Overture merge/dedup; the GERS `building_id` relational join
  (deliberately replace-not-merge + spatial assembly, per the Decisions).
- Overture `places` theme, roof material / colour, bridge/tunnel Z-elevation.
- **Trees / monuments from Overture** — Overture has no tree theme; `places`
  monuments are differently-typed points (user-locked: stay OSM).
- A visible scene/StatusBar attribution credit line (carried deferral; the
  attribution string rides in the response).
- Imagery draping, server-side reprojection, auth/quotas (ADR-051 stays
  authoritative for the elevation default).
