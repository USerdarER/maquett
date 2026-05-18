# Backend Phase 1 — Proxy layer (all third-party geo traffic behind `/api/*`)

**Status:** in progress (2026-05-18) — issue [#250](https://github.com/USerdarER/maquett/issues/250).
**Track:** Backend — orthogonal to the sequential product phase numbering.
**Decision record:** ADR-052 in `engineering/DECISIONS.md`.
**Issue:** [#250](https://github.com/USerdarER/maquett/issues/250).

---

## Goal

Relocate every third-party network call into a same-origin `engineering/functions/`
(Hono on Cloudflare Pages Functions) backend reachable at `/api/*`, with **zero
observable behaviour change**. After this phase an import produces a byte-identical
scene whether the backend is reached or has fallen back to the direct call. The point
is not new capability — it is to (a) own the network surface so Backend Phase 2 can
add keyed providers + caching, and (b) prove the deploy/runtime plumbing on the
existing Cloudflare Pages pipeline.

This phase is intentionally scoped to **transparent relocation + graceful fallback**.
Caching, keyed providers, and any accuracy gain are Backend Phase 2.

### As-built note (2026-05-18)

Two divergences from the sketch below, both forced by the hard "geo suite green
**untouched**" constraint and documented in ADR-052:

1. **Inner fetchers are not behaviourally edited.** `osmImport.fetch.test.ts`
   asserts the exact direct Overpass URL + call counts on `fetchOsmData`. So
   `fetchOsmData` / `fetchElevationGrid` / `fetchAwsTerrainElevationGrid` /
   `reverseGeocodeName` only gain an **optional, defaulted** endpoint/base-URL
   param (default = today's direct constant → every strict unit test passes no
   extra arg → unchanged). The `/api`-first-then-direct logic lives in a new
   `src/geo/apiClient.ts` (+ `src/geo/apiBase.ts`) called by
   `importOrchestrator.ts`, `App.tsx`, and `MapPicker.tsx`.
2. **`/api/elevation` mirrors the upstream URL shape** so the client only swaps
   a prefix: `GET /api/elevation/openmeteo?…` and
   `GET /api/elevation/aws/:z/:x/:y`. The proxy sub-paths are deliberately
   **opaque to the upstream substring** (`openmeteo`, not `open-meteo`; like
   `/api/osm` carries no `overpass`): under the strict orchestrator fetch-router
   tests this makes a `/api/*` attempt fall straight through to the
   behaviour-preserving direct fallback, so exact error `.cause` / timeout
   semantics — and the whole geo suite — stay green untouched.

---

## Behaviour

The single source of truth for what each route does in this phase.

### Routes (server proxies upstream unchanged)

| Route | Upstream (unchanged) | Client call site today |
|---|---|---|
| `POST /api/osm` | Overpass (`overpass-api.de`, mirror fallback preserved server-side) | `geo/osmImport.ts:78` |
| `GET /api/elevation` | Provider per request (`aws-terrain-tiles` default per ADR-051; `open-meteo`) | `geo/elevationImport.ts`, `geo/awsTerrainImport.ts:11` |
| `GET /api/geocode` | Nominatim `/search` | `ui/import/MapPicker.tsx:51` |
| `GET /api/reverse` | Nominatim `/reverse` | `geo/reverseGeocode.ts:20` |

The server forwards the same query/body, sets the `MAQUETT_USER_AGENT`, and returns
the upstream payload **unchanged** (same JSON / PNG bytes the client parses today).
The Overpass mirror-fallback + retry currently in `osmImport.ts` moves server-side so
the client sees one endpoint.

### Not proxied (explicitly out of scope)

- **OpenFreeMap basemap style** (`MapPicker.tsx:50`) — MapLibre fetches the style +
  tiles internally; there is no client call site to re-point. Left direct.

### Client contract

- One base-URL constant (e.g. `geo/apiBase.ts` → `"/api"`), imported by every
  re-pointed fetcher.
- Each re-pointed call is wrapped: **on backend failure (network error, non-OK,
  timeout) it falls back to the original direct third-party call.** The backend is
  optional by construction (ADR-052); the existing best-effort precedent
  (`reverseGeocode` never throwing; Overpass mirror fallback) is the model.
- No change to request/response **shapes** — `geo/types.ts`,
  `importOrchestrator.ts`, and every `scene/` converter are untouched.

---

## File layout

```
engineering/
├── functions/                         NEW — Cloudflare Pages Functions root
│   ├── api/
│   │   ├── osm.ts                      NEW — POST → Overpass (+ mirror/retry)
│   │   ├── elevation.ts               NEW — GET → provider dispatch
│   │   ├── geocode.ts                 NEW — GET → Nominatim /search
│   │   └── reverse.ts                 NEW — GET → Nominatim /reverse
│   └── _shared/
│       ├── app.ts                      NEW — Hono app + common middleware (UA, timeout)
│       └── upstreams.ts               NEW — upstream URLs + mirror list (server-side)
├── wrangler.toml                       NEW — Pages project + functions config (no secrets)
└── src/geo/
    ├── apiBase.ts                      NEW — "/api" base-URL constant
    ├── httpClient.ts                   KEEP — fetchWithTimeout + MAQUETT_USER_AGENT (client + reused server-side)
    ├── osmImport.ts                    EDIT — fetch via /api/osm, fall back to direct
    ├── elevationImport.ts              EDIT — fetch via /api/elevation, fall back to direct
    ├── awsTerrainImport.ts             EDIT — fetch via /api/elevation, fall back to direct
    ├── reverseGeocode.ts               EDIT — fetch via /api/reverse, fall back to direct
    ├── importOrchestrator.ts           UNCHANGED
    ├── types.ts                        UNCHANGED (shared contract)
    └── ../ui/import/MapPicker.tsx      EDIT — search via /api/geocode, fall back to direct
```

`.github/workflows/deploy.yml` is **not** edited — `wrangler pages deploy` auto-deploys
`functions/` alongside `dist/`.

---

## Step plan

Each step ends with `npm run type-check` + `npm run build` clean. Steps 0–5 are
**non-breaking** (new files + a fallback wrapper that still calls direct first or in
parallel-safe order); Step 6 is the cutover (flip the base-URL constant on).

- **Step 0 — Scaffold.** `functions/` tree + `wrangler.toml` (Pages project name, no
  secrets). `npx wrangler pages dev` serves the SPA + an empty `/api/health`.
- **Step 1 — Hono app + health route.** `_shared/app.ts` with UA + timeout middleware;
  `/api/health` returns `{ ok: true }`.
- **Step 2 — `/api/osm`.** Port the Overpass query passthrough + mirror/retry from
  `osmImport.ts` server-side. Response is the raw Overpass JSON.
- **Step 3 — `/api/elevation`.** Accept the provider + bbox/points params the two
  elevation fetchers send today; proxy to the selected upstream; return the same
  JSON / PNG bytes.
- **Step 4 — `/api/geocode` + `/api/reverse`.** Thin Nominatim passthroughs with the
  identifying UA.
- **Step 5 — Client fallback wrapper + `apiBase.ts`.** Add the wrapper; re-point each
  fetcher to try `/api/*` then fall back to the direct URL. Base-URL constant present
  but the wrapper still safely degrades, so nothing breaks if Functions aren't running.
- **Step 6 — Cutover + verify.** Confirm `/api/*` is the primary path in
  `wrangler pages dev`; walk the verification flow; `npm run lint` clean.

---

## Verification flow

1. `npm run type-check` + `npm run build` + `npm run lint` clean.
2. `npx wrangler pages dev` serves the app; `/api/health` returns `{ ok: true }`.
3. Import a known site (e.g. a Beyoğlu bbox). Scene is **identical** to a `npm run dev`
   (direct) import — same buildings/roads/landscape/elevation/place name.
4. Network panel: import traffic goes to same-origin `/api/osm`, `/api/elevation`,
   `/api/reverse`; geocoder search hits `/api/geocode`.
5. Force `/api/*` to fail (stop Functions / block the route): the same import still
   succeeds via the direct-call fallback, no user-visible error.
6. `importOrchestrator.test.ts` and the geo suite stay green untouched (no shape change).

---

## Risks / things to watch

- **POST proxy + body size.** Overpass queries are POST form bodies and responses can
  be tens of MB; confirm Pages Functions request/response limits and stream rather
  than buffer if needed.
- **Fallback honesty.** The fallback must trigger on the same failure classes the
  client handles today (timeout vs abort vs non-OK) — reuse `isTimeoutError`.
- **Cold start.** First `/api/*` hit after idle adds latency; acceptable (import is
  already multi-second) but note it so Backend Phase 2's cache is measured against it.
- **Mirror logic moved.** The Overpass mirror/retry now lives server-side only; keep
  one direct-mirror attempt in the client fallback path so a total backend outage
  still gets the mirror behaviour.

---

## Out of scope (deferred)

- Caching of any kind (→ Backend Phase 2).
- Keyed / higher-accuracy providers, OpenTopography (→ Backend Phase 2).
- Proxying the OpenFreeMap basemap style/tiles.
- Auth / rate-limiting / abuse controls on `/api/*`.
- Any change to scene, editing, export, projection, or `geo/types.ts` shapes.
