# Backend Phase 2 — Keyed high-accuracy elevation + bbox cache

**Status:** ready (not started). **Blocked on:** Backend Phase 1 shipped.
**Track:** Backend — orthogonal to the sequential product phase numbering.
**Decision record:** ADR-052 in `engineering/DECISIONS.md`; builds on ADR-051.
**Issue:** [#250](https://github.com/USerdarER/maquett/issues/250).

---

## Goal

Add **OpenTopography** as an opt-in higher-accuracy elevation provider behind
`/api/elevation`, with the API key held only as a Cloudflare Pages environment secret,
and an R2 + KV cache keyed by rounded bbox so repeat/nearby imports skip the upstream
round-trip. ADR-051's keyless adaptive AWS Terrain Tiles path **remains the default and
the fallback** — this phase adds a rung above it, it does not replace it.

Net effect: a site that has LiDAR/SRTM-grade DEM coverage can render terrain finer than
the ~30 m keyless ceiling; everywhere else (or with no key, or on any failure) the user
silently gets exactly today's behaviour.

---

## Behaviour

### Provider selection + fallback ladder

1. Request asks for `elevationProvider: "opentopography"` (new, additive enum value).
2. Server checks the R2 cache (rounded-bbox key). **Hit →** return cached grid.
3. **Miss →** if the OpenTopography secret is set, fetch + clip (see below), write
   through to R2/KV, return.
4. **Key unset / upstream 5xx / clip error →** fall through to ADR-051's keyless
   adaptive `aws-terrain-tiles` path (server-side), return that.
5. Client-side `/api` unreachable → existing Backend Phase 1 fallback → direct keyless
   AWS. The keyless baseline is always reachable.

The default provider stays `aws-terrain-tiles` (ADR-051). `"opentopography"` is opt-in
via the same provider plumbing the client already has.

### Raster clip path (COG + `geotiff.js`)

- Source DEM stored / referenced as a Cloud-Optimized GeoTIFF.
- `geotiff.js` HTTP **range reads** fetch only the tiles overlapping the bbox — runs in
  the Pages Functions / Workers runtime, pure JS, no container (ADR-052).
- Resample to the same adaptive `cols × rows` grid ADR-051 produces, so the
  `ElevationGrid` handed back is shape-identical regardless of provider.

### Cache

- **R2:** the resampled `ElevationGrid` (or its compact buffer) under a key derived from
  rounded bbox + provider + grid dims.
- **KV:** small metadata (timestamp, provider, source attribution) for invalidation +
  debugging.
- Bbox rounding granularity chosen so adjacent student imports of "the same area" hit;
  documented in the implementation PR with the chosen precision + rationale.

---

## File layout

```
engineering/
├── functions/api/
│   └── elevation.ts                   EDIT — add "opentopography" branch + fallback ladder
├── functions/_shared/
│   ├── cog.ts                          NEW — geotiff.js COG range-read + bbox clip + resample
│   ├── elevationCache.ts              NEW — R2 get/put + KV metadata, rounded-bbox key
│   └── upstreams.ts                   EDIT — OpenTopography endpoint (key from env binding)
├── wrangler.toml                       EDIT — R2 + KV bindings (no secret value committed)
└── src/geo/
    ├── types.ts                        EDIT — ElevationProvider gains "opentopography" (additive)
    ├── elevationImport.ts / awsTerrainImport.ts  UNCHANGED (keyless fallback path intact)
    └── ../ui/import/MapPicker.tsx      EDIT — expose the new provider option (mirrors ADR-051 plumbing)
```

The OpenTopography key is a Pages **secret** (`wrangler pages secret put`), never in
`wrangler.toml`, never in the bundle (ADR-052 / OMC non-negotiable).

---

## Step plan

Each step ends with `npm run type-check` + `npm run build` clean.

- **Step 0 — COG spike.** Throwaway: `geotiff.js` range-read + bbox clip of one COG in
  `wrangler pages dev`. Confirms the pure-JS path works in the Functions runtime before
  any wiring. Abort criteria documented if it doesn't.
- **Step 1 — `cog.ts`.** Range-read + clip + resample to the adaptive grid; unit-tested
  on a fixture COG (pure math, vitest node env, mirrors ADR-051's `adaptiveGridSize`
  test style).
- **Step 2 — OpenTopography branch.** `elevation.ts` handles
  `provider=opentopography`; key from env binding; **fallback ladder** to keyless AWS
  on key-unset / 5xx / clip error.
- **Step 3 — Cache.** `elevationCache.ts`: R2 read-through + KV metadata; rounded-bbox
  key; write-through on miss.
- **Step 4 — Client option.** Additive `"opentopography"` `ElevationProvider`; expose in
  `MapPicker` exactly via ADR-051's provider plumbing. Default unchanged.
- **Step 5 — Attribution + verify.** OpenTopography + dataset attribution surfaced
  (mirrors the existing AWS/CARTO attribution pattern); walk verification; `lint` clean.

---

## Verification flow

1. `npm run type-check` + `npm run build` + `npm run lint` clean; new `cog.ts` unit
   tests green; existing geo suite untouched + green.
2. `wrangler pages dev` **with** the OpenTopography secret set: import a covered site
   with `opentopography` → terrain visibly finer than the keyless AWS import of the same
   bbox; attribution shown.
3. Re-import the same bbox → R2 cache hit (no upstream fetch in logs; faster).
4. `wrangler pages dev` **without** the secret: same `opentopography` request silently
   returns the keyless AWS grid — scene identical to today, no error.
5. Force OpenTopography 5xx: fallback ladder returns keyless AWS; no user-visible error.
6. Default-provider import (no provider specified) is byte-identical to ADR-051 today.

---

## Risks / things to watch

- **OpenTopography licensing/attribution.** Per-dataset terms; the attribution string
  must be correct and shown. Document the datasets enabled.
- **Cache key correctness.** Too-coarse rounding returns a neighbour's grid (wrong
  terrain); too-fine never hits. Pick deliberately; assert in tests.
- **COG availability/coverage.** Not everywhere has a better-than-30 m COG; the
  fallback ladder must make a coverage gap invisible (→ keyless AWS), not an error.
- **Cold start on cache miss.** Range-read + clip + resample on a miss is the slow path;
  measure against Backend Phase 1's proxy baseline.
- **Secret handling.** Key only via `wrangler pages secret`; never logged, never in
  responses, never in `wrangler.toml`.

---

## Out of scope (deferred to later backend phases)

- Satellite/aerial imagery draping.
- Bulk 3D-building datasets (Overture / Microsoft / Google) behind `/api/buildings`.
- Server-side reprojection (Maquett still ingests only WGS84; `coordinateConvert.ts`
  unchanged).
- Auth / quotas / multi-tenant concerns.
- Changing the default provider away from keyless AWS (ADR-051 stays authoritative).
