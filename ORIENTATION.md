# Orientation

Welcome to Maquett. This document is the first thing a new engineer or developer should read. It explains what we're building, where the project is right now, how the codebase is wired, and the few rules we ask everyone to follow. Skim it in one sitting — once you're done you'll know enough to clone the repo, open the right files, and start contributing.

For deeper material, follow the links at the bottom; everything here intentionally stays at the surface.

---

## What we're building

Maquett is a web tool for architecture students. The promise is simple: drop in a topographic site plan and get back a 3D massing model you can edit. Pick a real-world location on a map, the app fetches terrain and buildings and roads, and you can toggle layers, change the sun, draw new buildings, delete the ones you don't want, measure distances, and eventually export the result to SketchUp, OBJ, or similar formats so the model is usable in a normal architecture workflow.

The product has four big pillars:

1. **Generate** — upload a topo image, or pick a real-world bbox on a map, and get a 3D site.
2. **Edit** — toggle visibility, move the sun, select / delete / draw buildings, measure, edit terrain.
3. **AI-assist** — natural-language edits on top of the model.
4. **Export** — push the model out to OBJ, STL, DXF, Collada (SketchUp), or images.

Pillars 1 (map-based generation) and 2 (editing) are shipped today. Export is in flight. AI-assist is still ahead.

---

## Where we are right now

The current working phase is **Phase 6 — Export pipeline**. Two writers are live (Wavefront OBJ, Collada / `.dae` for SketchUp) and the next slice will be glTF or STL. Two recent landings worth knowing about: a Preview mode (`P` key) that slides all chrome out of the way for clean screenshots, and an explicit Select mode that replaces the always-on selection from the prototype.

What works end-to-end today: cold-start lands on a map picker, you pick a bbox, the app pulls terrain + buildings + roads + parks + water + trees from public APIs, you can rotate / pan / zoom around the result, toggle layers, drag the sun, select a building and delete it, draw a new axis-aligned building with a chosen floor count, measure between two points, run a section cut through the model, and export the scene to OBJ or Collada.

What's not built yet: upload-an-image → generate (Pillar 1's other half), AI-assisted edits, polygonal or rotated footprints, multi-select, terrain editing, persistence across sessions, and Mapbox-backed high-resolution terrain. These are sequenced in `ROADMAP.md`.

The single best way to see where things stand on any given week is `engineering/PROGRESS.md`, which is updated as work lands. The headline lives at the top.

---

## Repository layout

Almost everything lives at the root under **`engineering/`** — the actual app: Vite + React + TypeScript + Three.js, with code under `engineering/src/`. (A `design/` hand-off folder seeded the Phase 3 shell; it was removed in ADR-053 once the shell shipped — see git history for the original prototype.)

Inside `engineering/src/` there are four areas worth knowing about up front. `scene/` holds the Three.js geometry and the render loop — terrain, roads, buildings, lighting, the material cache, the camera controls. `editing/` holds the edit-mode state machine (`useEditState`), raycasting / selection, draw mode, measure mode, and key bindings. `geo/` holds the map-import pipeline that talks to OpenStreetMap and Open-Meteo. `ui/` holds all the React UI, organised into `shell/` (the chrome around the canvas), `workspaces/` (3D and Export surfaces), `panels/` (the right-side context panels), `widgets/` (small form controls), and `icons/`.

The authoritative folder map is in `engineering/CLAUDE.md` — start there once you've cloned the repo.

---

## Tech stack

Maquett is a single-page web app — no backend, no auth (yet), no database. The whole product lives in the user's browser.

- **Vite 8** for the bundler and dev server. HMR is fast enough that you can hot-reload into a live Three.js scene without losing camera position.
- **React 19** with hooks, no class components, no Redux. State lives in a small reducer (`useEditState`) plus a few feature-local hooks.
- **TypeScript** in strict mode. The build runs `tsc -b` before `vite build`, so type errors fail CI.
- **Three.js 0.184**, used raw — no React Three Fiber. The reference prototype we ported from was raw Three, and we kept it that way deliberately (ADR-002). Scene code under `src/scene/*.ts` is plain TypeScript; `TopoModel.tsx` is the React glue.
- **Tailwind CSS v4** via `@tailwindcss/vite`. We switched from inline styles in ADR-010 once UI complexity grew past what inline made sensible.
- **ESLint** with the Vite + TypeScript defaults.
- **Vitest** for unit tests. The export writers and a few geo / scene helpers have coverage; the rendering surface itself is mostly verified by eye.
- **Node 22**, pinned via `.nvmrc` and `engines`. Use `nvm use` at the repo root before running anything.

A couple of supporting libraries are worth flagging because they show up in geometry code: `cdt2d` and `clean-pslg` for the terrain triangulator, `polygon-clipping` for landscape booleans, and `maplibre-gl` for the map picker.

---

## Integrations and external services

Maquett is intentionally light on backend dependencies. Everything below runs from the browser at request time.

**OpenStreetMap (Overpass API)** is where building footprints, roads, parks, water, and tree data come from. The geo layer fans out across multiple Overpass endpoints for resilience (see `src/geo/osmImport.ts`). No key is required, but Overpass operators expect a polite User-Agent — we send one via `httpClient.ts`.

**Open-Meteo Elevation API** provides terrain heights for the bbox the user picks. Batched at 25 points per request. Also no key.

**Mapbox** is used for the basemap tiles inside the `MapPicker` only. The token lives in `engineering/.env.local` as `VITE_MAPBOX_TOKEN`. It is the only secret in the project and must never be hard-coded.

**Cloudflare Pages** hosts the deployed app at `maquett.pages.dev`. Every push to `main` triggers `deploy.yml`, which builds `engineering/dist/` and uploads it via `wrangler pages deploy`. The full setup story (including the one-time API token + account ID secrets) is in `DEPLOYMENT.md`.

**GitHub Actions** handles CI/CD. Two workflows: `ci.yml` runs lint + typecheck + build on every PR, and `deploy.yml` ships to Cloudflare on merge to `main`. There's also a Claude Code review workflow and a Claude assistant workflow, but you can ignore those unless you're working on tooling.

That's the entire surface area we depend on. There is no Maquett-side database, auth provider, analytics SDK, or paid API at the moment. Phase 2 of the deployment topology (Supabase + Stripe) is planned but not yet wired up; the design constraint is that accounts must always be additive, never gating.

---

## Local development

Once Node 22 is active:

```bash
cd engineering
npm ci
npm run dev          # http://localhost:5173
```

The other commands you'll use day to day are `npm run type-check`, `npm run lint`, `npm run build`, and `npm test`. All commands run from `engineering/` — there is nothing at the repo root that needs installing.

For map import to work locally you need the Mapbox token in `engineering/.env.local`. Ask the maintainer for one if you don't have it. Without it the basemap tiles in the picker won't load, but the rest of the app still runs.

---

## How we ship code

We follow a lightweight GitHub Flow: open an issue, branch off `main`, push, open a PR that says `Closes #<issue>`, wait for CI to go green, squash-merge. Direct pushes to `main` are blocked. Branch names follow `feature/<issue>-<slug>`, `fix/<issue>-<slug>`, or `chore/<issue>-<slug>`. PR titles use conventional prefixes (`feat:`, `fix:`, `chore:`, `docs:`, `refactor:`, `test:`).

All the details — including the one-time branch protection setup — are in `CONTRIBUTING.md`.

---

## House rules

A handful of conventions are non-negotiable. They're cheap to follow and they make the codebase coherent.

**No hardcoded secrets.** The Mapbox token is the only one we use, and it lives in `.env.local`, which is git-ignored.

**English only**, in code, comments, commits, issues, and PRs. This applies even when the product surfaces text that will eventually be localised.

**Spec before work.** Every non-trivial change starts with a short spec under `engineering/docs/PHASE_N/` or as a GitHub issue. The bar is low — a paragraph of intent is usually enough — but the spec exists before the diff.

**File naming.** camelCase for utility files (`terrain.ts`, `coordinateConvert.ts`), PascalCase for React components (`TopoModel.tsx`, `MapPicker.tsx`), UPPERCASE for always-read docs (`CLAUDE.md`, `README.md`, this file).

**Decisions get logged.** When a choice is non-obvious (which library, which file structure, which API shape), it goes into `engineering/DECISIONS.md` as an ADR with a short why and the alternatives we considered. There are 40-odd ADRs already; skim them when you need to understand why something is the way it is.

**`PROGRESS.md` is the truth.** When you ship something, update it. It's how everyone else knows what landed.

---

## Where to look next

Once you've read this, the most useful follow-ups are:

- `README.md` — quickest possible orientation if you forget where the dev server lives.
- `CLAUDE.md` — the project's vision statement and full scope.
- `ROADMAP.md` — the ordered build checklist, all phases.
- `CONTRIBUTING.md` — the branch / PR / commit conventions.
- `DEPLOYMENT.md` — Cloudflare Pages setup and rollback.
- `engineering/CLAUDE.md` — the engineering team rules and the authoritative folder map.
- `engineering/PROGRESS.md` — current state, week by week.
- `engineering/DECISIONS.md` — architecture decisions, oldest to newest.
- `engineering/docs/PHASE_*/SPEC.md` — feature-level specs.

If something in this document goes stale, fix it in a small PR — it's meant to be a living orientation, not a snapshot.
