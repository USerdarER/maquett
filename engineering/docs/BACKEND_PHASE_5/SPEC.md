# Backend Phase 5 — Overture as a full import source (roads + landscape + walls)

**Status:** in progress (2026-05-18).
**Track:** Backend — orthogonal to the sequential product phase numbering.
**Decision record:** ADR-052 in `engineering/DECISIONS.md`; builds on Backend Phase 4 (#256/#257) + the release bump (#259/#260). No new ADR (stays within ADR-052's architecture — the design decisions are recorded in **Decisions** below, the established per-phase-SPEC pattern).
**Issue:** [#261](https://github.com/USerdarER/maquett/issues/261).
**Brainstorm:** design agreed via the brainstorming workflow on 2026-05-18 (one scoping question — the Overture-gap philosophy — + a research pass against the 2026 Overture docs; decisions recorded below).

---

## Goal

Phase 4 made Overture a selectable **buildings** source. Everything else (roads,
water, parks/plazas, trees, walls, monuments) still came from OSM even when
Overture was chosen. Phase 5: **when Overture is selected, every layer Overture
can supply comes from Overture too.** The "BUILDING SOURCE" selector broadens
into a whole-import "MAP DATA" source.

Same keyless discipline as Phase 4 — the server HTTP-range-reads Overture's
public PMTiles (now also `transportation.pmtiles` + `base.pmtiles`), decodes the
covering MVT tiles, clips to the ≤2 km bbox. Same per-layer graceful fallback:
any Overture layer that fails falls back to its OSM equivalent, which the
orchestrator already fetches every import.

**Honest framing (carried from the research pass):** Overture `transportation`
and `base` are OSM-derived (ODbL). The win is a single consistent source
matching the Overture buildings, **not** richer data than OSM. Overture road
`width` and `barrier` coverage are sparser than OSM in places — roads fall back
to class→width exactly like the OSM path; this is not a defect.

---

## Decisions (brainstormed 2026-05-18 — recorded here per ADR-052 / "decisions written down")

- **Hybrid — OSM fills the gaps (user-locked).** Overture has **no tree data in
  any theme** (definitive, per the 2026 docs), and monuments exist only as
  `places` *points* with a different taxonomy than OSM's `historic=` tags.
  Trees + monuments therefore **stay OSM** whenever Overture is selected. Every
  Overture-supplied layer (buildings/roads/water/parks/plazas/walls) also falls
  back to its OSM equivalent **per-layer** on any failure. OSM is fetched on
  every import already (it feeds trees/monuments and is the fallback), so this
  is **zero extra wall-clock** — the exact model Phase 4 uses for buildings.
- **Archive-aligned endpoints.** One Overture PMTiles archive = one route = one
  range-read pass: `transportation` → `GET /api/roads/overture`; `base` →
  `GET /api/base/overture` returning `{landscape, walls}` from a **single** base
  tile pass (water + land_use + infrastructure-barrier) — avoids double-reading
  the same tiles. Mirrors the Phase 4 `/api/buildings/overture` route shape
  exactly (bbox parse → 400; try → JSON; catch → `console.error` + 502).
- **Reuse every proven seam.** `overtureSource.ts`'s PMTiles-open / tile-cover /
  `getZxy` / MVT-decode loop is factored into one generic internal helper
  (single-archive `pmtiles` global → a `Map<url, PMTiles>`); `fetchOverture*`
  become thin callers. New pure extractors mirror `overtureBuildings.ts`; new
  pure client converters mirror `overtureImport.ts`, reusing `lonLatToWorld`,
  `polygonAreaXZ`, and (additively exported) `clipPolylineToBbox` + the OSM
  water-size / wall-default helpers so Overture and OSM produce **byte-identical
  downstream shapes** with no duplicated magic numbers.
- **The selector broadens (rename).** `BUILDING_PROVIDERS`→`MAP_SOURCES`,
  `BuildingProvider`→`MapSource`, `DEFAULT_BUILDING_PROVIDER`→`DEFAULT_MAP_SOURCE`,
  prop `buildingProvider`→`mapSource`. Ids `"osm"`/`"overture"` stay stable (no
  persistence/string churn). Mechanical, compiler-guarded (`as const satisfies`).
  The concept genuinely broadened so the misleading symbol must go.
- **No cache in v1.** Same call as Phase 4 — the R2/KV bbox cache is the
  documented mechanical fast-follow; v1 stays a focused range-read+decode pass.
- **Shared pinned release.** All themes resolve off the single
  `OVERTURE_TILES_RELEASE` (`2026-01-21`) — one version point. Per-theme MVT
  layer names + max zoom use the existing defensive fallback and are
  spike-confirmed (same discipline as Phase 4's zoom-13 confirmation).
- **Elevation is not in scope.** Overture has no DEM theme; elevation keeps its
  own independent provider selector (ADR-051 default unchanged).

---

## Behaviour

### Source selection + per-layer fallback ladder

1. Import requests `mapSource: "overture"` (renamed registry; default stays
   `"osm"` → un-opted imports byte-identical to today).
2. Client fetches, in parallel with the always-needed OSM + elevation fetches:
   `GET /api/buildings/overture`, `GET /api/roads/overture`,
   `GET /api/base/overture` (→ `{landscape, walls}`).
3. Server range-reads the relevant pinned PMTiles archive, decodes MVT, extracts
   + clips to the exact bbox, returns compact JSON.
4. Each Overture layer resolves independently. **Any** failure (non-2xx /
   network / decode / timeout — all caught, none re-thrown, mirroring Phase 4
   buildings) → that layer alone falls back to its OSM equivalent
   (`osmFeaturesTo{Buildings,RoadPaths,Landscape,Walls}`). An empty Overture
   array is a **valid** result (no features in this bbox) and is respected — no
   fallback (same rule as Phase 4 buildings).
5. **Trees + monuments always come from OSM** (Overture-gap, user-locked).
6. Client `/api` unreachable → existing Backend Phase 1 fallback applies to the
   OSM path. The OSM baseline is always reachable.

`detail.walls` / `detail.plazas` gates are unchanged: walls only when
`detail.walls`; Overture `land_use=pedestrian/...` only emits `kind="plaza"`
when `detail.plazas`, exactly like the OSM path.

---

## File layout

```
engineering/
├── functions/_lib/
│   ├── upstreams.ts                 EDIT — + OVERTURE_TRANSPORTATION_PMTILES_URL
│   │                                       + OVERTURE_BASE_PMTILES_URL (shared release)
│   ├── overtureSource.ts            EDIT — factor generic PMTiles loop; Map<url,PMTiles>;
│   │                                       + fetchOvertureRoads + fetchOvertureBase
│   ├── overtureRoads.ts             NEW  — pure: MVT line feature → {coords[lonlat], class}
│   │                                       + lineIntersectsBbox
│   ├── overtureLandscape.ts         NEW  — pure: water + land_use → {ring, kind, subKind?}
│   ├── overtureWalls.ts             NEW  — pure: infrastructure barrier → {path, class}
│   ├── overtureRoads.test.ts        NEW  — extract + line-bbox clip (pure)
│   ├── overtureLandscape.test.ts    NEW  — subtype→kind, MultiPolygon, holes drop (pure)
│   ├── overtureWalls.test.ts        NEW  — barrier class filter + geometry (pure)
│   └── app.ts                       EDIT — GET /api/roads/overture + /api/base/overture
├── src/geo/
│   ├── types.ts                     EDIT — rename BUILDING_PROVIDERS→MAP_SOURCES etc.
│   ├── osmImport.ts                 EDIT — additive `export` of clipPolylineToBbox +
│   │                                       water-size consts + wall-default helpers
│   ├── overtureRoadsImport.ts       NEW  — pure overtureFeaturesToRoadPaths(features,proj)
│   ├── overtureLandscapeImport.ts   NEW  — pure overtureFeaturesToLandscape(areas,proj)
│   ├── overtureWallsImport.ts       NEW  — pure overtureFeaturesToWalls(features,proj)
│   ├── overture{Roads,Landscape,Walls}Import.test.ts  NEW — converter unit tests
│   ├── apiClient.ts                 EDIT — + fetchOvertureRoadsViaApi + fetchOvertureBaseViaApi
│   ├── importOrchestrator.ts        EDIT — per-layer Overture dispatch + per-layer OSM fallback
│   └── ../ui/import/MapPicker.tsx   EDIT — relabel BUILDING SOURCE → MAP DATA (auto-renders)
└── ../App.tsx                       EDIT — rename the threaded arg
```

`Building`/`RoadPath`/`LandscapeArea`/`WallSegment` types, the scene renderers,
`coordinateConvert.ts`, trees + monuments, and the OSM converters are
**behaviourally unchanged** (osmImport edits are pure additive `export`s only).

---

## Step plan

Each step ends with `npm run type-check` + `npm run build` + `npm run lint`
clean and the vitest suite green. Non-breaking until the final orchestrator/UI
cutover (default `osm` keeps every import byte-identical until then).

- **Step 1 — URLs + pure extractors.** `upstreams.ts` transportation/base URLs;
  `overtureRoads.ts` / `overtureLandscape.ts` / `overtureWalls.ts` + their
  node-vitest suites (mirror `overtureBuildings.ts`/`.test.ts`). Additive.
- **Step 2 — generic source loop + routes.** Refactor `overtureSource.ts` into
  a generic tile loop + `fetchOvertureRoads` / `fetchOvertureBase`; add the two
  `app.ts` routes mirroring `/buildings/overture`. The range-read in the Workers
  runtime is the Phase-5 runtime-verify spike.
- **Step 3 — client converters + fetchers.** `overture{Roads,Landscape,Walls}Import.ts`
  reusing `lonLatToWorld`/`polygonAreaXZ`/exported OSM helpers, + unit tests;
  `apiClient.ts` `fetchOvertureRoadsViaApi` / `fetchOvertureBaseViaApi` (catch →
  per-layer OSM fallback; no re-throw, Phase 4 rule).
- **Step 4 — registry rename + cutover.** `types.ts` rename; `importOrchestrator`
  per-layer dispatch with per-layer OSM fallback (trees/monuments stay OSM);
  `MapPicker`/`App.tsx` relabel. PROGRESS + ROADMAP updated; full gate.

---

## Verification flow

1. `npm run type-check` + `build` + `lint` clean; new pure suites green;
   existing geo + functions suites untouched + green (additive — `osm`/`overture`
   ids stable, OSM path unchanged).
2. `wrangler pages dev` + `curl` each new endpoint for an Istanbul bbox →
   HTTP 200 with real roads / water / parks / walls; confirm per-theme MVT layer
   names + max zoom (adjust the defensive pick / zoom constant if needed).
3. Import with `mapSource: overture` → roads/water/parks/walls render from
   Overture; trees + monuments still present (from OSM).
4. Force one `/api/*/overture` to fail → that layer alone falls back to OSM;
   the import still succeeds and the rest stays Overture.
5. Default source (`osm`, unspecified) import is byte-identical to today.

---

## Risks / things to watch

- **Per-theme MVT layer names + max zoom** inside `transportation`/`base`
  PMTiles differ from buildings — spike-confirmed; the defensive layer pick +
  bounded tile cap already in `overtureSource` cover the unknowns.
- **`base` subtype enum strings** (water river/lake/ocean; land_use
  park/grass/pedestrian; infrastructure barrier wall/fence/…) are
  research-sourced from the 2026 docs — spike-confirm the exact tile values.
- **Coverage honesty.** Overture road `width` is often absent (→ class→width
  like OSM); `barrier` coverage is sparser than OSM. Documented, not a defect.
- **Ocean is a real polygon** in Overture `base.water` (subtype `ocean`) — no
  coastline-synthesis path needed (the OSM `synthesiseSeaPolygons` complexity is
  Overture-irrelevant).
- **No cache (v1).** Each Overture import is cold range-reads; acceptable for an
  opt-in ≤2 km path; cache is the documented fast-follow.

---

## Out of scope (deferred to later backend phases / fast-follows)

- R2/KV bbox cache for the Overture payloads (mechanical fast-follow; Phase 2/3 pattern; see #258).
- **Trees / monuments from Overture** — Overture has no tree theme; `places`
  monuments are differently-typed points (user-locked: stay OSM).
- Overture `places` theme, bridge/tunnel Z-elevation, `building_part` stacked massing.
- OSM↔Overture merge/dedup (deliberately replace-not-merge, per Phase 4).
- A visible scene/StatusBar attribution credit line (carried deferral; the
  Overture/ODbL attribution string rides in each response).
- Imagery draping, server-side reprojection, auth/quotas (ADR-051 stays
  authoritative for the elevation default).
