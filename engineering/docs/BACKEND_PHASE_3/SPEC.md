# Backend Phase 3 — Elevation backend hardening (data quality + cache durability + testability)

**Status:** in progress (2026-05-18).
**Track:** Backend — orthogonal to the sequential product phase numbering.
**Decision record:** ADR-052 in `engineering/DECISIONS.md`; builds on ADR-051 + Backend Phase 2.
**Issue:** [#254](https://github.com/USerdarER/maquett/issues/254).

---

## Goal

Backend Phase 2 shipped the keyed OpenTopography elevation path + R2/KV cache. A
post-merge review of that code (PR #253) flagged four loose ends that are not
blockers but are forward-compat / correctness surfaces — the kind of thing to
settle *before* a later backend phase (imagery / 3D buildings / reprojection)
builds on top of the elevation cache and decode path.

This phase hardens the existing Phase 2 surface. It adds **no new route, no new
provider, no new architectural decision** — it stays entirely within ADR-052's
architecture (so, per the Phase 1/2 precedent, no new ADR; the specific calls
are documented in **Decisions** below, mirroring how Phase 2's SPEC logged its
Step-0 refinements). Default provider stays keyless adaptive AWS (ADR-051).

Net effect: the OpenTopography path produces correct terrain over voids/ocean,
the cache is bounded in size + staleness and its on-disk format is locked before
anything depends on it, and the route's request logic gets real unit coverage.

---

## Scope — the four review items

1. **DEM nodata handling** (`cog.ts`). `decodeGeoTiff` keeps any finite value, so
   raw-DEM void/ocean sentinels (`-32768`, `-9999`, or the file's declared
   `GDAL_NODATA`) become real elevations — a -9999 m cliff in the scene. Directly
   undermines the "accuracy" goal of the keyed path.
2. **Cache payload format + durability** (`app.ts` / `elevationCache.ts`). The R2
   object is `JSON.stringify({ data: number[] })` at full float precision
   (bloated); there is no TTL (unbounded growth + permanent staleness if a DEM
   tile updates); `meta.ts` is written to KV but never read (dead field). The
   on-disk format is a forward-compat surface — lock it before Phase 4+ relies on
   cached objects (the cache is currently *unprovisioned*, so changing the format
   now is a zero-cost, zero-migration change).
3. **`demtype` override** (decision, ~no code). The server parses/forwards
   `demtype` and the type docs advertise it as overridable, but the client never
   sends it. Decide the contract instead of leaving it ambiguously half-wired.
4. **Route testability** (`app.ts` → new pure module). The route's
   param-validation + URL-construction logic has zero automated coverage and
   can't run under node-vitest (needs the Workers runtime). Extract the pure
   parts so they are unit-tested the same way `cog.ts` / `elevationCache.ts` are.

---

## Decisions (the calls this phase makes — documented per ADR-052 / "decisions written down")

- **Void/nodata → 0 m (sea level).** Detect a void pixel via the GeoTIFF
  `GDAL_NODATA` tag when the file declares one, plus a defensive sentinel guard
  (value `≤ -9999`, or non-finite). Map every void to `0`. Rationale: Maquett is
  a massing tool — a predictable flat sea is correct and matches what the keyless
  paths already effectively produce; a `-9999` spike is never right. **Void
  *interpolation* (filling from valid neighbours) is explicitly out of scope** —
  YAGNI for massing; the bilinear sampler already smooths, and flat-0 is
  predictable and testable.
- **Cache payload quantised to centimetre (2 dp).** Elevation for a massing
  model has no use for sub-cm precision. Rounding at payload construction makes
  the on-disk JSON dramatically smaller *and* byte-stable (deterministic cache
  objects). This is the locked Phase 3 cache format; a binary format is **out of
  scope** (over-engineering for the payload sizes in play).
- **KV is the freshness gate; TTL = 30 days.** `writeCachedGrid` writes the KV
  meta with `expirationTtl`. `readCachedGrid` treats *missing KV meta* as a miss
  even if the R2 object exists — so an expired entry re-fetches and overwrites.
  This finally makes `meta` a *read* field (not dead), bounds staleness to 30 d
  if OpenTopography revises a tile, and bounds KV growth via auto-expiry. R2
  objects orphaned after KV expiry are harmless and rare; **automated R2
  lifecycle cleanup is out of scope** (needs account/dashboard config, not code).
  If the KV binding is absent the cache degrades to "R2 only, no TTL gate" — same
  best-effort, never-throw contract as Phase 2.
- **`demtype` stays a server-side/API capability, deliberately not in the UI.**
  Default remains `COP30`. No MapPicker selector in Phase 3 (no user need; a
  provider sub-option UI is scope creep). The server keeps accepting `demtype`
  (harmless, lets a future phase or a manual API caller use it); a client comment
  records that the omission is intentional, not an oversight.

---

## Behaviour

Externally observable behaviour is **unchanged** except #1 (terrain over
void/ocean is now flat-0 instead of a -9999 spike) and a smaller/firmer cache.
Provider selection, the fallback ladder (ADR-052 / Phase 2), the keyless AWS
default (ADR-051), and the `/api` surface are all untouched. With no
OpenTopography key the route still 503s and the client still silently uses
keyless AWS — today's behaviour.

---

## File layout

```
engineering/
├── functions/_lib/
│   ├── cog.ts                       EDIT — decodeGeoTiff reads GDAL_NODATA;
│   │                                       new pure sanitizeElevation()/void→0
│   ├── cog.test.ts                  EDIT — nodata/sentinel/declared-nodata cases
│   ├── elevationCache.ts            EDIT — KV TTL write; KV-gated read; pure
│   │                                       quantiseGrid() (cm); meta now read
│   ├── elevationCache.test.ts       EDIT — quantiseGrid + key unchanged
│   ├── elevationQuery.ts            NEW  — pure parseElevationQuery() +
│   │                                       buildGlobaldemUrl() (extracted from app.ts)
│   ├── elevationQuery.test.ts       NEW  — validation + URL-contract tests
│   └── app.ts                       EDIT — route uses elevationQuery + new cache
│                                           signature; logic moves out, no behaviour change
└── src/geo/
    └── apiClient.ts                 EDIT — one comment: demtype intentionally server-default
```

`geo/types.ts`, the scene/editing/export code, `coordinateConvert.ts`, the
keyless fetchers, and the `/api` route shape are **unchanged**. No new
dependency. The OpenTopography key remains a Pages secret, never logged.

---

## Step plan

Each step ends with `npm run type-check` + `npm run build` + `npm run lint`
clean and the vitest suite green. Non-breaking until the final app.ts wiring.

- **Step 1 — nodata.** `cog.ts`: `decodeGeoTiff` reads `image.getGDALNoData()`;
  new pure `sanitizeElevation(v, nodata)` (void/sentinel/non-finite → 0) applied
  in the decode loop. `cog.test.ts` covers declared-nodata, `-9999`, `-32768`,
  `NaN`, and valid passthrough.
- **Step 2 — cache format + TTL.** `elevationCache.ts`: pure `quantiseGrid()`
  (Float32 → cm-rounded `number[]`); `writeCachedGrid` adds `expirationTtl`;
  `readCachedGrid` gains the KV-meta freshness gate (graceful if KV absent).
  `elevationCache.test.ts`: `quantiseGrid` rounding/idempotence; `bboxCacheKey`
  unchanged.
- **Step 3 — extract pure request logic.** New `elevationQuery.ts`:
  `parseElevationQuery(searchParams)` (Finite + `cols/rows ≥ 2`, demtype default)
  and `buildGlobaldemUrl(...)`. `elevationQuery.test.ts` pins valid/invalid
  params + the exact upstream URL contract.
- **Step 4 — wire app.ts.** Route delegates to `parseElevationQuery` /
  `buildGlobaldemUrl` / `quantiseGrid` / the new cache signature. Pure mechanical
  swap, byte-identical responses (besides the nodata + quantisation effects).
  Add the `apiClient.ts` `demtype` comment.
- **Step 5 — docs + verify.** PROGRESS entry; ROADMAP Backend Phase 3 ticked;
  full gate; `wrangler pages dev` notes carried as runtime-verify (unchanged from
  Phase 2 — node-vitest can't exercise the Workers runtime).

---

## Verification flow

1. `npm run type-check` + `npm run build` + `npm run lint` clean; new
   `elevationQuery` tests + edited `cog`/`elevationCache` tests green; the
   existing geo suite untouched + green.
2. `wrangler pages dev` **with** key, a coastal/void bbox: terrain renders flat
   at the shoreline, **no `-9999` spike** (Step 1).
3. Re-import same bbox: R2+KV hit; cached object is visibly cm-rounded JSON
   (Step 2). Force KV meta expiry/absence → treated as a miss, re-fetched.
4. `wrangler pages dev` **without** key: `opentopography` request silently
   returns keyless AWS — scene identical to today (unchanged Phase 2 contract).
5. Default-provider import is byte-identical to ADR-051/Phase 2 today.

---

## Risks / things to watch

- **`getGDALNoData()` availability.** Confirm geotiff `^3.0.5` exposes it
  (verify against docs before Step 1); the sentinel guard is the safety net if a
  file declares no nodata tag.
- **Quantisation visible in extreme terrain?** Cm rounding is imperceptible in a
  massing model; assert idempotence in tests so the cache stays byte-stable.
- **KV-gate vs R2 drift.** R2 object can outlive its KV meta (orphan) — accepted
  as harmless; documented; not auto-collected this phase.
- **Runtime-only paths unchanged.** geotiff-in-Workers decode + real key + cache
  hits remain verifiable only under `wrangler pages dev` (inherent; same as
  Phase 2). The point of Step 3 is to shrink what *needs* runtime verification by
  making the request logic node-testable.

---

## Out of scope (deferred to later backend phases)

- Void *interpolation* / hydro-flattening (flat-0 is the deliberate choice).
- Binary cache payload format; automated R2 lifecycle cleanup.
- `demtype` UI selector in MapPicker.
- A visible scene/StatusBar attribution credit line (carried from Phase 2's
  deferred list — a UI/licensing-polish follow-up, not backend hardening).
- Imagery draping, bulk 3D-building datasets, server-side reprojection, auth /
  quotas (unchanged from the Phase 2 deferral list; ADR-051 stays authoritative
  for the default provider).
