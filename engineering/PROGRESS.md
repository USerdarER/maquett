# Maquett — Progress

Living tracker. Update weekly.

## Current phase: PHASE 6 — Export pipeline slices 1 + 2 shipped (DAE / SketchUp, 2026-05-04)

**Bugfix landed 2026-05-07:** [issue #142](https://github.com/USerdarER/maquett/issues/142) — imported models were rendered with their north-south axis flipped (south appeared at the top of the screen). Latent since PR #18 (the very first map import); only became visible once the procedural-mode terrain stopped masking it. Fixed by ADR-033: data convention flipped to `+Z = south` so screen-up = world `−Z` = north, matching the static `N ↑` compass. Type-check / lint / 78-test vitest suite all green.

**Feature landed 2026-05-07:** [issue #148](https://github.com/USerdarER/maquett/issues/148) — Generation modes (3D / Flat). MapPicker has a 2-segment picker that decides how the scene is built; flat mode puts buildings, roads, parks, water and trees on a single Y=0 ground plane. ADR-034. Spec: `docs/generationModesSpec.md`.

**Feature landed 2026-05-12:** Explicit `select` mode. Building selection is no longer always-on — a new Select icon at the top of the icon rail (`Icons.Cursor`, kbd `V`, display-only) enters Select mode; outside of it, canvas clicks do nothing. `EditMode` widens to `"idle" | "select" | "draw" | "measure"` with `idle` re-defined as the no-op default. Selection lives only inside Select mode — `cancelSelect` clears `selectedId` on exit so the right panel snaps back to Site / Layers. ADR-042.

**Feature landed 2026-05-13:** OSM building names surface in the Selection panel. [`polygonToBuilding`](engineering/src/geo/coordinateConvert.ts) now copies `tags["name"]` onto `Building.name` so simple-building names ("Galata Tower", "Dolmabahçe Sarayı") flow through instead of falling back to `Building #N`. For Simple-3D-Buildings landmarks (Eiffel Tower, Blue Mosque, Topkapı) the cover-test loop in [`osmFeaturesToBuildings`](engineering/src/geo/osmImport.ts) propagates the parent envelope's name down to its `building:part` children when the parent is dropped — using **bbox containment** for propagation (the strict `pointInRing` polygon test still gates whether the parent gets dropped). The bbox criterion is required because Tour Eiffel's 129-vertex envelope traces around the 4 legs with the central span between them outside the polygon; lower-body skirts (ways `308689164`–`308689167`, `building:part=roof`, mh=4 h=57.63) have centroids in that central cavity — verified via Overpass as `in_polygon=False, in_bbox=True`. Parts with their own OSM names (`Pilier Nord`, `Madame Brasserie`) keep them; buildings without OSM names continue to fall back to `Building #N`. ADR-043. Closes [#201](https://github.com/USerdarER/maquett/issues/201); PR [#202](https://github.com/USerdarER/maquett/pull/202).

**Feature landed 2026-05-14:** Preview mode for the 3D editor. **P** (or the eye-icon button next to *Frame all*) slides every chrome surface off-screen — TopChrome up, IconRail left, the right panel right, StatusBar down — and fades ViewportControls + ContextHint + scale bar + compass; **Esc** exits. Restructured the editor layout so the canvas spans the full AppShell as a base layer (`absolute inset-0`) and the chrome surfaces sit as absolute overlays on top — toggling preview only translates the overlays, so the canvas dimensions never change during the 400 ms slide (zero resize flicker, no model re-frame). [`useKeybindings`](engineering/src/editing/keybindings.ts) gains a `previewMode` parameter so it yields Esc to [`usePreviewKeybindings`](engineering/src/editing/previewKeybindings.ts) when preview is on (cooperative precedence, no capture-phase). The four slide animations write `transform` via inline `style` rather than Tailwind's `-translate-x-full` / `-translate-y-full` utilities — Tailwind v4 emits those through a `var(--tw-translate-x) var(--tw-translate-y)` indirection that doesn't transition reliably under `transition-transform`. ADR-045. Closes [#208](https://github.com/USerdarER/maquett/issues/208).

**Follow-up landed 2026-05-14:** Preview mode polish — chrome dimensions and slide / fade duration extracted to CSS custom properties in [`index.css`](engineering/src/index.css) (`--chrome-top`, `--chrome-bottom`, `--chrome-left`, `--chrome-right`, `--chrome-gutter`, `--chrome-slide-duration`), consumed via Tailwind arbitrary values (`h-[var(--chrome-top)]`, `duration-[var(--chrome-slide-duration)]`) and `calc()` for derived offsets. Six files dropped their magic numbers (`44`, `26`, `52`, `296`, `42`, `68`, `312`) onto the shared variables. A `@media (prefers-reduced-motion: reduce)` block overrides the duration to `0ms` so motion-sensitive users get a snap toggle. The four slid-off chrome wrappers + the visible-canvas wrapper gained `aria-hidden={previewMode}` + `inert={previewMode}` (React 19 native) so keyboard / screen-reader users can no longer focus invisible buttons; scale bar + compass gained `aria-hidden` (already non-focusable). ADR-046.

**Feature landed 2026-05-15:** Sun position now driven by Time-of-Day + Season bars, not Azimuth + Elevation sliders. The visual placeholder shipped in PR [#233](https://github.com/USerdarER/maquett/pull/233) (and refactored to a December-anchored 5-tick grid in PR [#235](https://github.com/USerdarER/maquett/pull/235)) is wired up: the bars are now controlled inputs (parent owns `timeOfDay` / `dayOfYear`, hidden full-extent `<input type="range">` overlaid on each `TickBar` for native keyboard / touch / a11y), and [`Workspace3D`](engineering/src/ui/workspaces/Workspace3D.tsx) derives `(azimuth, elevation)` from the bar values + the imported site's centre lat/lng via a new pure module [`scene/sunPosition.ts`](engineering/src/scene/sunPosition.ts) before forwarding to TopoModel. Lighting math in [`scene/lighting.ts::updateSun`](engineering/src/scene/lighting.ts) is untouched. App state `SunState = { az, el }` retires in favour of `SunInput = { timeOfDay, dayOfYear }`; old Azimuth / Elevation sliders and the "Sun Position" section label are gone from [`DefaultPanel`](engineering/src/ui/panels/DefaultPanel.tsx). Time is interpreted as Local Mean Time at the site's longitude (LMT, longitude/15 offset from UTC) — no IANA timezone / DST data shipped — and elevation is clamped at 0° below the horizon (proper night handling is a follow-up). Sun calc via [`suncalc`](https://www.npmjs.com/package/suncalc) v1.9 (+ DefinitelyTyped types). A pinning unit test in [`sunPosition.test.ts`](engineering/src/scene/sunPosition.test.ts) anchors the azimuth-convention conversion (SunCalc measures from south westward; lighting.ts from north eastward — both clockwise on a top-down compass, so the correct mapping is `(suncalcAz + 180) mod 360`, not `−180` as the original plan claimed; the failing morning case caught the sign error before the dev server saw it). ADR-047.

**Feature landed 2026-05-15:** Right-panel becomes Site + Tool tabs. The 296 px aside no longer swaps wholesale when a rail tool is selected — instead a tab strip in the header keeps the Site tab (renamed from `Site / Layers`, same content) reachable while a second tab opens for the active tool's panel. Selecting an icon auto-focuses the Tool tab; the user can click back to Site mid-action without dropping the tool's scene mode (Draw / Measure stay live; only the panel view changes). Building selection still does a full-panel swap to [`SelectionPanel`](engineering/src/ui/panels/SelectionPanel.tsx) when no tool is active — tabs apply only to the Site / Tool case. Tool-wins-over-selection precedence preserved. To avoid touching 12 leaf panel files, [`PanelShell`](engineering/src/ui/panels/PanelShell.tsx) gains a `PanelShellContext`: when `bare === true` (set by [`TabbedRightPanel`](engineering/src/ui/panels/TabbedRightPanel.tsx)'s provider), nested `PanelShell` calls collapse to a children-only passthrough. Tool labels move to [`toolMode.ts`](engineering/src/ui/toolMode.ts) (`TOOL_LABELS` for the rail's long-form tooltips, `TOOL_TAB_LABELS` for the strip's short form — "Help" / "Settings" instead of "Controls & keys" / "Preferences"). Auto-focus uses the React render-time state-adjustment pattern (track `prevTool`, re-sync during render) instead of a `useEffect` — no `react-hooks/set-state-in-effect` lint disable. Verified end-to-end on a Beyoğlu import: cold load → single Site tab → Draw → "Draw" tab auto-focuses with warm underline → switch to Measure → tab updates → Help → label shortens to "Help" → deactivate → Site only. ADR-048.

**Feature landed 2026-05-15:** Select tool joins the tabbed shell. Activating Select from the rail now opens a "Select" tab next to Site (per ADR-048's pattern) instead of being filtered out, and the tab body switches between two states based on `state.selectedId`: when nothing is picked, a [`KeybindingCard`](engineering/src/ui/widgets/KeybindingCard.tsx) cheat-sheet (`Select building [Click]`, `Clear selection [Esc]`, `Delete selected [Del]`) gives the user an inline "what does this tool do" hint; when a building is picked, the slot delegates to the existing [`SelectionPanel`](engineering/src/ui/panels/SelectionPanel.tsx) (full Geometry / Roof / Material / Façade surface) re-keyed by `selectedId` so its stub `useState` fields re-init per pick. The Site tab stays reachable in both states — picking or deselecting a building no longer takes the user out of tabbed context. Implementation: new [`SelectPanel`](engineering/src/ui/panels/tools/SelectPanel.tsx) (under 30 lines, reads selection via `useEditState`) + a `case "select"` in [`ToolPanel`](engineering/src/ui/panels/ToolPanel.tsx). [`Workspace3D`](engineering/src/ui/workspaces/Workspace3D.tsx) drops the `toolForTab` filter and the (now-unreachable) `SelectionPanel` fallback branch — selection only exists while `mode === "select"` ([`useSceneInteraction.ts:64`](engineering/src/editing/useSceneInteraction.ts#L64)), and select mode now always routes through `TabbedRightPanel → SelectPanel`. Verified end-to-end on a Beyoğlu import: activate Select → Site + Select tabs, Select auto-focused with cheat-sheet card → click a building → body swaps to the full SelectionPanel (Building #204, Floors=3, Height=9.6m, Footprint=124m², Volume=1187m³), tabs stay → click Site → switches to Site content, building stays selected behind the scenes. ADR-049.

**Feature landed 2026-05-16:** Site panel header shows a place name instead of repeating the bbox readout. The right-panel **Site** subtitle previously echoed `coords · W×H` — data already on the bottom status bar — so the [`StatusBar`](engineering/src/ui/shell/StatusBar.tsx) becomes the single home for raw site metadata (the total area `m²` that lived in the old `formatSiteSubtitle` moves there too, a rounded segment after `…m × …m site`) and the panel header now carries the one non-redundant thing: a human place name. The name is reverse-geocoded from the bbox centre on import via a new best-effort module [`geo/reverseGeocode.ts`](engineering/src/geo/reverseGeocode.ts) (Nominatim `/reverse`, reusing [`httpClient`](engineering/src/geo/httpClient.ts)'s timeout + User-Agent), kicked off in [`App.tsx`](engineering/src/App.tsx)'s `handleConfirmBbox` in parallel with the OSM/elevation fetches so it adds ~zero wall-clock and leaves the strictly-tested [`importOrchestrator`](engineering/src/geo/importOrchestrator.ts) (+ its fetch-router) untouched; the name is spread onto the dispatched `ImportedScene` (new optional `name?` in [`geo/types.ts`](engineering/src/geo/types.ts)) — no reducer change. Granularity scales with the import (cap 2 km): ≤ 500 m keeps a neighbourhood label, ≤ 1 km a suburb, > 1 km abstracts up to district/city — so a ~1.9 km Istanbul import reads `Fatih, Türkiye` instead of `Cankurtaran Mahallesi`. Geocoding is cosmetic: any failure (non-OK / Nominatim "unable to geocode" / network / timeout) yields `undefined` and the header falls back to `Untitled Site`; the import never blocks or fails on it. `formatSiteSubtitle` deleted ([`formatBboxCenter`](engineering/src/ui/format.ts) kept — status bar still uses it); the orphaned subtitle dropped from the bare-suppressed [`DefaultPanel`](engineering/src/ui/panels/DefaultPanel.tsx). 15 new vitest cases in [`reverseGeocode.test.ts`](engineering/src/geo/reverseGeocode.test.ts) pin the size→tier logic + best-effort contract; full suite 336 green (27 files), type-check / lint clean. ADR-050.

**Backend track specced 2026-05-18 (docs-only, no code):** ADR-052 introduces a small serverless data-acquisition backend — TypeScript + Hono on **Cloudflare Pages Functions** (`engineering/functions/`), co-deployed by the existing `wrangler pages deploy` (no CI change). Its only jobs are hide API keys, clip big rasters server-side, cache. Two specs landed: [`BACKEND_PHASE_1/SPEC.md`](engineering/docs/BACKEND_PHASE_1/SPEC.md) — move every third-party call behind same-origin `/api/*` with **zero behaviour change** and graceful fallback to the current direct keyless path; [`BACKEND_PHASE_2/SPEC.md`](engineering/docs/BACKEND_PHASE_2/SPEC.md) — keyed [OpenTopography](https://opentopography.org) high-accuracy elevation + R2/KV bbox cache, with the keyless adaptive AWS default (ADR-051) staying the fallback. Tracked as an **orthogonal "Backend track"** in `ROADMAP.md` (not numbered product phases — user-confirmed). [`geo/types.ts`](engineering/src/geo/types.ts) becomes the shared client/server contract; scene / editing / export / `coordinateConvert.ts` untouched. Implementation gated on ADR-052 acceptance + a tracking issue; no source files changed.

**Backend Phase 1 + 2 implemented 2026-05-18 (issue [#250](https://github.com/USerdarER/maquett/issues/250)):** ADR-052 accepted; both phases built. **Phase 1** — `engineering/functions/` Hono app proxies all third-party geo traffic behind same-origin `/api/*`; client re-pointed with graceful direct-keyless fallback (additive optional injection only, so the strict geo suite stayed green); deploy via existing Cloudflare Pages pipeline (Option A: `deploy.yml` scoped to `workingDirectory: engineering`). **Phase 2** — keyed `GET /api/elevation/opentopography` (OpenTopography globaldem clipped GeoTIFF → `geotiff.js` decode → resample to ADR-051's adaptive grid → R2/KV bbox cache), added as an opt-in `ElevationProvider` that auto-falls back to keyless AWS (ADR-051 default unchanged) on no-key/any failure. Two Step-0 design corrections logged in the SPEC (OpenTopography returns a server-clipped GeoTIFF — parse, not COG range-read; fallback is client-side reusing Phase 1, not a server-side AWS re-impl). Verified: type-check / build / lint / **353 vitest (29 files, +10 pure cog/cache tests)**; existing geo suite untouched. Not yet verified (needs `wrangler pages dev` + provisioned key/bindings): geotiff-in-Workers decode, real OpenTopography key path, R2/KV cache hits. Not committed.

**Backend Phase 3 — elevation hardening 2026-05-18 (issue [#254](https://github.com/USerdarER/maquett/issues/254)):** Folds the four PR [#253](https://github.com/USerdarER/maquett/pull/253) post-merge review items into a hardening phase — no new route/provider, stays inside ADR-052 (so no new ADR; calls documented in [`BACKEND_PHASE_3/SPEC.md`](engineering/docs/BACKEND_PHASE_3/SPEC.md)). (1) **DEM nodata** — `cog.ts` `decodeGeoTiff` now reads the GeoTIFF `GDAL_NODATA` tag and a new pure `sanitizeElevation` maps declared-nodata / `-9999` / `-32768` / non-finite voids → `0 m` (sea level), so coastal/void imports stop rendering `-9999 m` cliffs (interpolation deliberately out of scope — massing tool). (2) **Cache durability** — payload quantised to centimetre via pure `quantiseGrid` (far smaller + byte-stable on-disk format, now locked); KV meta written with a 30-day `expirationTtl` and `readCachedGrid` treats absent KV meta as a miss even if the R2 object survives (KV is the freshness gate; `meta` is finally a *read* field; bounds staleness + KV growth). (3) **`demtype`** — decision recorded: server-side/API capability only, default `COP30`, no MapPicker UI (comment in `apiClient.ts` so the omission reads as deliberate). (4) **Testability** — pure `parseElevationQuery` + `buildGlobaldemUrl` extracted to new `functions/_lib/elevationQuery.ts`; the route delegates (byte-identical behaviour) so the request logic is node-vitest-tested instead of Workers-runtime-only. Verified: type-check / build / lint clean / **366 vitest (30 files, +13 pure tests: sanitizeElevation, quantiseGrid, elevationQuery)**; existing geo suite untouched. Runtime-only paths (geotiff-in-Workers, real key, R2/KV hits, the nodata fix on a real coastal DEM) still need `wrangler pages dev` + provisioned key/bindings — inherent, same as Phase 2.

**Backend Phase 4 — Overture buildings 2026-05-18 (issue [#256](https://github.com/USerdarER/maquett/issues/256)):** Brainstormed then built in one pass (four scoping questions + a research pass; decisions in [`BACKEND_PHASE_4/SPEC.md`](engineering/docs/BACKEND_PHASE_4/SPEC.md), no new ADR — stays inside ADR-052). Adds an opt-in **selectable building provider** mirroring `ELEVATION_PROVIDERS`: new `BUILDING_PROVIDERS` registry (`osm` default + `overture`) in `geo/types.ts`. When `overture` is chosen it **replaces** the OSM building stream for that import (no dedup — Overture re-packages OSM). **Keyless**: `GET /api/buildings/overture` HTTP-range-reads Overture's public buildings **PMTiles** (`overtureSource.ts`, the structural twin of Phase 2's `geotiff.js` range-read — pmtiles + @mapbox/vector-tile + pbf added, server-only, not in the client bundle), decodes the covering MVT tiles, clips to the ≤2 km bbox, returns a compact feature list. Pure core unit-tested node-vitest (`tileCover.ts` slippy math, `overtureBuildings.ts` MVT-feature→ring + bbox-clip, `overtureImport.ts` `overtureFeaturesToBuildings` reusing the existing `polygonToBuilding` seam). `importOrchestrator` fetches Overture in parallel with the always-needed OSM fetch (OSM still supplies roads/landscape/trees/walls/monuments); **any** Overture failure (incl. timeout) silently falls back to the OSM buildings already in hand — zero extra wall-clock, never blocks the import. MapPicker auto-surfaces a "BUILDING SOURCE" selector from the registry (both modes). Honest framing carried in the SPEC: Overture `height` is OSM-derived — the reliable win is footprint completeness + consistent `num_floors`, not a height-accuracy step-change. Verified: type-check / build / lint clean / **383 vitest (33 files, +17 pure tests: tileCover, overtureBuildings, overtureImport)**; existing suites untouched. **Runtime-confirmed 2026-05-18** via `wrangler pages dev`: `GET /api/buildings/overture` returned HTTP 200 with ~123 KB of real Istanbul footprints (~2.3 s cold) — PMTiles range-read + MVT decode work in the Workers runtime, the pinned `2024-08-20` release + `building` layer mapping are valid, no error/fallback. Returned features are footprint-rich, height-sparse (exactly the documented framing). The same run also confirmed Phase 2's `/api/elevation/opentopography` geotiff-in-Workers path (200 with the dev key) — previously unverified across Phases 2–4. Default building provider stays `osm`; un-opted imports byte-identical to today. As-built note in the SPEC.

**Overture release bump 2026-05-18 (issue [#259](https://github.com/USerdarER/maquett/issues/259)):** `OVERTURE_TILES_RELEASE` `2024-08-20` → `2026-01-21` — the newest release in the `overturemaps-tiles-us-west-2-beta` bucket (tiles lag data releases and use a date-only tag — the data minor version trimmed; `2026-02..04` *data* exists but is not yet tiled). Target chosen from the **live S3 listing** with `2026-01-21/buildings.pmtiles` existence-verified; Phase 4's conservative `2024-08-20` "known-to-exist" pin was ~17 months stale. Behaviour-identical — only the upstream PMTiles URL date changes (the constant feeds `OVERTURE_BUILDINGS_PMTILES_URL`); no source/test touched (the pure suite never references the tag), and the graceful OSM fallback still covers any unlikely tile-schema drift. No new ADR — stays inside ADR-052; the Phase 4 SPEC As-built note records the bump + the re-confirmation. Verified: type-check / build / lint clean / **383 vitest (33 files, unchanged from Phase 4)**; existing suites untouched. **Runtime-confirmed 2026-05-18** via the Phase 4 `wrangler pages dev` + curl runbook: `GET /api/buildings/overture` for the Istanbul bbox returned HTTP 200 with real lon/lat footprint rings on `2026-01-21`, no error/fallback — same footprint-rich/height-sparse shape as the Phase 4 `2024-08-20` confirmation. PR [#260](https://github.com/USerdarER/maquett/pull/260).

---

**Goal:** Continue replacing Phase 3's no-op tool stubs with real behaviour, ordered by impact-for-effort per `design/handoff/editorPrototype/FEATURE_AUDIT.md §8`.

**Latest pick:** Export pipeline. Two slices shipped under the same umbrella so the architecture-student workflow (Maquett → SketchUp) lands end-to-end:

- **Slice 1 — Wavefront OBJ.** PR [#126](https://github.com/), commit `91ad0bd`, shipped 2026-05-03. OBJ + MTL pair via Three's `OBJExporter` + a hand-rolled MTL writer. Two-column workspace layout (centre preview dropped per project decision); right panel pins the filename + EXPORT button.
- **Slice 2 — Collada (.dae) for SketchUp.** Shipped 2026-05-04. SketchUp Free / Web doesn't import OBJ but does import `.dae` natively in every tier. The existing "SketchUp" BIM-group format card now routes through a hand-rolled Collada 1.4.1 writer that mirrors the OBJ writer's prep pipeline (clone-active-subtrees → expand instanced trees → Y→Z rotation → canonical material naming, all extracted into `cloneForExport.ts`). 13 vitest cases cover the writer; full suite + lint + build green. Spec: `engineering/docs/PHASE_4/SPEC.md`. Decision: ADR-027.

**Framing:** Both slices keep the UI surface the design already specified — only the writer changes per slice. `VISIBLE_FORMAT_IDS` filters the design's full 11-format catalogue down to what's wired today (`["obj", "skp"]`), so the next slice (glTF, STL, …) is a one-line registry append + new writer module + UI dispatch — no layout changes.

**Status:** Shipped to `main`. Next slice candidate: glTF / GLB (Three ships `GLTFExporter`; likely the easiest follow-up). See `engineering/docs/PHASE_4/SPEC.md` slice 3+ candidates.

---

## Earlier: PHASE 4 — Section cut tool (shipped 2026-05-02)

Section cut tool — issue [#104](https://github.com/USerdarER/maquett/issues/104). High "wow", low risk via Three.js clipping planes. Replaces the Phase 3 `SectionPanel` stub with real wiring while keeping the panel layout unchanged. Spec: `engineering/docs/superpowers/specs/2026-05-02-section-tool-design.md`. ADR-024.

Treated as a **developer aid** — it exists so anyone touching the import / lighting / material code can drag through the model to verify what's actually inside (solid terrain block, building extrusion depth, water carving, parks). The student-presentation use case is secondary. Current behaviour is **accepted as final** — v2 polish items (stencil-cap hatch, bbox-scaled slider range, hotkey, multi-plane) stay deferred indefinitely until a concrete user need re-prioritises them.

---

## Phase 1 Completion Checklist

### Scaffold
- [x] Vite + React + TS scaffold under `engineering/`
- [x] Three.js + types installed
- [x] Folder skeleton created
- [x] Markdown docs written
- [x] `npm run dev` serves empty page cleanly

### Port reference
- [x] `scene/terrain.ts` — noise + getHeight + contours + terrain mesh
- [x] `scene/roads.ts`
- [x] `scene/buildings.ts`
- [x] `scene/lighting.ts`
- [x] `scene/cameraControls.ts`
- [x] `ui/widgets/Slider.tsx` + `Toggle.tsx`
- [x] `ui/SceneControls.tsx`
- [x] `scene/TopoModel.tsx`
- [x] `App.tsx` layout + state
- [x] Scene parity with reference

### Editing — selection
- [x] `useEditState` context + reducer
- [x] `selection.ts` raycaster + highlight
- [x] Click listener wired

### Editing — delete
- [x] `deleteSelected` reducer
- [x] `keybindings.ts` Delete/Backspace
- [x] `Toolbar.tsx` Delete button
- [x] Building group rebuild on state change

### Editing — draw
- [x] Draw-mode reducer actions
- [x] `drawMode.ts` ground pick + footprint
- [x] Toolbar Draw + floor-count input
- [x] Click handler branches on mode
- [x] Ghost preview
- [x] `DrawHint.tsx`

### Polish
- [x] Escape cancels + clears
- [x] Cursor hints
- [x] Floor validation
- [x] Empty state
- [x] `type-check` + `build` pass

---

## Blockers
None.

## Milestones

| Milestone | Target | Status |
|---|---|---|
| Scaffold + docs | Session 1 | ✅ |
| Reference ported | Session 1 | ✅ |
| Select/delete working | Session 1 | ✅ |
| Draw-new-building working | Session 1 | ✅ |
| Polish + type-check clean | Session 1 | ✅ |
| Engineering audit | 2026-04-20 | ✅ |
| Phase 1.5 Step 6 — material cache | 2026-04-20 | ✅ |
| Phase 1.5 Step 7 — scene-interaction hook | 2026-04-20 | ✅ |
| Phase 1.5 Step 8 — preview disposal | 2026-04-20 | ✅ |

## Weekly Snapshots

### Week 1 (2026-04-19 → 2026-04-20)
**Planned:** everything above (one-session prototype).
**Built:** Phase 1 Steps 0–5 shipped end-to-end. Scene parity with reference, select/delete, two-click draw with floor count, polish.
**Learnings:**
- Reducer + `stateRef` bridge to raw-Three click handlers works but reads as a footgun for newcomers. Extracting a `useSceneInteraction` hook is the right next move.
- Per-building material clones were cheap to ship but hide lifecycle risk (shared `selectedMat` + no disposal on unmount). Centralizing via ref-counted cache keeps future highlight effects open.
- Preview line material survives cleanup — easy miss, easy fix.
- Docs/code consistency held up well across the session; `DECISIONS.md` ADRs captured every non-trivial fork.

**Next:** Phase 1.5 hardening (ROADMAP Steps 6–8), then decide Phase 2 direction.

### Week 2 (2026-04-20 →)
**Planned:** Phase 1.5 — material cache, scene-interaction hook, preview disposal.
**Built:** Phase 1.5 Steps 6–8 all shipped. Then jumped into Phase 2 with the **Import from map** feature (issue #17): MapLibre GL bbox picker, Open-Meteo elevation (Copernicus DEM GLO-30), OSM Overpass for buildings + roads, terrain hot-swap via `setHeightFn`, full code review pass with 4 Critical / 3 Should-fix / 1 doc fix all addressed before push.
**Learnings:**
- The original spec called for OpenTopoData; switched to **Open-Meteo** mid-implementation when OpenTopoData turned out to lack browser CORS headers. Same underlying Copernicus dataset, no quality loss, lesson logged in ADR-011.
- 400-point GET requests hit HTTP 414 even with Open-Meteo. Settled on a 10×10 grid with 25-point GET batches and 5 dp coord precision (~1 m, well under the ~30 m native DEM resolution).
- `setHeightFn` as a module-level mutable global is a real foot-gun (concurrent imports race). Documented the constraint in `terrain.ts`; safe today because Toolbar disables Import while `isImporting` is true.
- Always review uncommitted code before pushing. The `superpowers:code-reviewer` agent caught a leaked WebGL context (StrictMode race in MapPicker), broken Overpass mirror fallback, and duplicate terrain build on initial mount — all real bugs that wouldn't have surfaced until deploy.

**Next:** push, open PR linking #17, smoke-test on a few real sites. Then pick the next Phase 2 candidate (export pipeline is the obvious follow-up since "real sites + can't get them out of the tool" is a frustrating end state).

### Week 3 (2026-04-25 →)
**Planned:** decide whether to push for export next or close the accuracy gap with TopoExport first (user flagged the side-by-side as visually weaker than TopoExport).
**Built:** chose accuracy first, then layered picker polish on top. Two PRs back-to-back:

*PR #19 — Phases A–E of the import pipeline overhaul (`feature/polygon-footprints`):*
- **A. Polygon footprints.** `Building.footprint?: Array<[x,z]>` carries the projected OSM ring; renderer branches on `ExtrudeGeometry` when present, `BoxGeometry` otherwise. Draw tool / seed buildings still produce boxes — unchanged.
- **B. Metric world.** Projection now returns metres-per-degree at bbox centre latitude; world XZ = absolute metres from bbox SW corner. `terrain.ts` got `setTerrainBounds(w,h)`/`resetTerrainBounds()` mirrors of `setHeightFn`. `cameraControls.ts` got `recenter` + `setDistLimits` + `setPanSpeed` so big bboxes (km-scale) are usable.
- **C. Vertical fidelity.** Dropped the `targetRange = 8` rescale; heights are real metres above the lowest sampled point. Folded into B.
- **D. Road width hierarchy.** `RoadPath` now `{ coords, class? }`; `roads.ts` looks up width by `highway=*` (motorway 14 m → service 3.5 m). Service roads no longer excluded — they read as fine detail at the new width.
- **E. Landscape.** Overpass query extended for `landuse=forest|grass|park…`, `natural=water|wood…`, `node[natural=tree]`. New `scene/landscape.ts` renders parks/water as flat ShapeGeometry slabs and trees as instanced cylinder+sphere primitives.

*PR #21 — Architectural picker UX (`feature/architectural-map-style`, issue #20):*
1. **Basemap swap** — OpenFreeMap Liberty → **Positron** (open-source CARTO). Hide residual POI / transit / aerodrome symbol layers on style load. Lift `building` fill/outline contrast to match `theme.terrain` / `theme.contour`. Re-tint the bbox draw rectangle (warm fill + dark hairline) so it reads on the lighter Positron canvas. Attribution credits CARTO.
2. **Mouse control overhaul** — `dragPan` / `dragRotate` disabled; we own gesture routing. **Right-drag = pan**, **left-drag = rotate** (bearing + pitch, pitch clamped 0–60°). New `mode: "view" | "draw"` state with a floating top-right button cluster: a `⛶` toggle that puts left-drag into bbox-draw mode, and an `N↑` reset that eases back to plan view (bearing 0, pitch 0). Auto-returns to view mode after a successful draw so a stray click can't blow the bbox away.
3. **Pitch-driven 3D extrusion preview** — sibling `building-3d` `fill-extrusion` layer reading the same OpenMapTiles `building` source, heights from `render_height` / `height` / fallback 6 m. Opacity is **0** at plan view and ramps to 0.85 by ~15° pitch via a `pitch` event listener — plan view is byte-identical to the 2D-only look; volumes fade in only when the user rotates.

**Learnings:**
- The single biggest accuracy unlock was polygon extrusion. Box footprints had been masking how much shape information OSM actually carries.
- Making the world metric is mostly plumbing — almost every "magic 100" had to migrate. Keeping procedural mode at 100×100 by default kept the change surface bounded; the Draw tool and seed buildings didn't have to know about it.
- `THREE.ExtrudeGeometry` extrudes along +Z with the shape in the XY plane. Cleanest fix: feed the shape `(x, -z)` and `rotateX(-π/2)` so the extrude axis becomes +Y from baseY.
- Trees render fine as `InstancedMesh` even at 1000+ — the Overpass tree node coverage in dense areas is surprisingly good (more than expected for Istanbul), validating the choice not to procedurally generate forest fillers.
- MapLibre's TS types don't expose `["pitch"]` in `interpolate` expressions even though the runtime supports it. Driving the property via a `pitch` listener + `setPaintProperty` is cleaner and survives type changes.
- Wrapping a div over the map canvas to handle drawing collided with MapLibre's own gestures (right-button rotate fired underneath; left-button pan was swallowed). The fix was disabling MapLibre's drag handlers entirely and replacing them with a single-dispatch handler that routes by `e.button` and current mode.
- `fill-extrusion` sitting on top of a `fill` layer of the same color reads as identical-flat in plan view, so we can keep the 2D outline aesthetic *and* offer 3D volumes without a style toggle.

**Next:** browser-test the picker on a few real sites; if approved, merge #21. After that, the next Phase 2 candidate (export pipeline) is the obvious follow-up.

### Week 4 (2026-04-25 →)
**Planned:** browser-test #21, then either ship export or close more accuracy gaps.
**Built:** picker UX merged (#21). User immediately tested on Sultanahmet (Blue Mosque) and reported the mosque was visible in the picker (both 2D and the new 3D preview) but **completely missing from the imported scene**. Diagnosed as the import pipeline ignoring OSM **multipolygon relations** — every monument tagged as a relation (mosques, cathedrals, palaces, large parks) was silently dropped. Fix: extend the Overpass query with `relation[…]` clauses for buildings + landscape, add an `OsmRelation` type, and add a ring-assembly helper that joins outer member ways into closed rings (issue #22, ADR-014).
**Learnings:**
- The picker and the import use **different data sources**: picker = OpenMapTiles (Positron) which has multipolygon geometry pre-flattened; import = raw Overpass which returns the relation but our code was way-only. Visual mismatch was inevitable until parity is established.
- `>;` (recurse-down) on the primary set is enough — relation members and their nodes ride back inside `out skel qt;` without needing `out geom;`. Response stays compact.
- Greedy head/tail joining handles 99 % of multipolygons. The ~1 % cases (broken outer rings, tagged inners but no outers, relations of relations) are dropped silently rather than partially rendered — a wrong polygon is worse than no polygon.
- Single-file change in `osmImport.ts` plus a comment update; no other module needed to know about relations because each multipolygon outer ring still flows through `polygonToBuilding`/`pushLandscapeRing` like a normal way.

**Next:** browser-test on Sultanahmet, Hagia Sophia, Topkapı (the three obvious Istanbul multipolygon monuments) plus a regression check on a non-monument neighbourhood; merge if clean. After that, follow-ups on the issue: `building:part` for finer detail (domes/minarets/façade rooflines) and a smarter default height heuristic for monuments without explicit `building:levels`/`height` tags.

### Week 5 (2026-04-25 →)
**Planned:** browser-test #22, then close the `building:part` follow-up (issue #24) so monuments stop reading as flat slabs.
**Built:** issue #24 shipped on the same branch (`feature/multipolygon-imports`) as a bundled monument-grade upgrade — three commits stacked on top of the multipolygon work. (a) `building:part` import + parent-coverage suppression + roof caps (ADR-015). (b) Fix to OSM height interpretation: `building:part`'s `height` is top-above-ground, not a part-local extrusion — Sultanahmet's central dome was rendering ~22 m too tall because we added the raw `height` on top of `min_height` (folded into ADR-015). (c) Scale-aware fog and camera far plane on import (ADR-016) — original constants were tuned for the 100 m procedural world and were fogging the model body once the camera moved out past ~150 m on imported bboxes. PR #23 retargeted to close both #22 and #24 with the merged scope.
**Learnings:**
- OSM Simple-3D-Buildings semantics matter: `height` is the absolute top elevation, not the extrusion. The bug only fires on stacked parts (`min_height > 0`), which is why minarets looked correct while the central dome did not. Fixing at the import boundary keeps `Building.height` field semantics ("extrusion height") agnostic of OSM convention — Draw tool and future GIS sources don't care.
- Parent-coverage suppression via bbox pre-filter + point-in-polygon (~30 lines) is the right replacement for a spatial library here. O(B + P × log B), zero dependencies, gives a clean slab-vs-mass decision.
- Roof caps don't need their own height tags 90 % of the time — `roof:height` only appears on 14/88 Sultanahmet parts. Sensible fallbacks (`min(2r, totalH × 0.25)` for cones, `min(r, totalH × 0.5)` for hemispheres) read correctly across mosques, cathedrals, and pavilions without per-monument tuning.
- Suppressing per-floor outlines for parts (`isPart` branch in `buildings.ts`) was non-obvious until the rendered output: a 64 m minaret striped with 20 horizontal lines reads as packing tape, not architecture. Heuristic: parts with explicit metric height never want floor outlines.
- The fog issue was latent for ages — minimum-viable Sultanahmet (the pre-#24 single courtyard slab) was only 9.6 m tall and never pulled the camera back far enough to expose the fog start. Once the silhouette became orbit-worthy, the bug surfaced inside a single test session. Tuning two constants to scale with bbox `longest` is enough; per-frame fog wasn't needed.
- Bundling #22 + #24 + the fog fix into one PR was the right call here even though they're three logical changes — the user was iterating on the same monument visually, and splitting would have meant three review cycles for one user-visible improvement.

**Next:** user flagged remaining height accuracy issues on the imported mosque (e.g. some parts still don't match real-world relative heights) — to be tracked in a new issue. After that, candidates: inner-ring (courtyard) hole support, smarter fallback heights for monuments lacking parts, export pipeline (OBJ / STL / DXF).

### Week 6 (2026-04-25 →)
**Planned:** add a measurement readout to the editor — first concrete editing-tool addition since Draw shipped in Phase 1.
**Built:** **Measure tool** (issue #25, ADR-017) on `feature/measure-tool` (off `main`, independent of #23). Click two points on terrain or any building, see the distance as `4,23 m` in a top-centre hint. Tool stays active so consecutive measurements need no toolbar return — next click on terrain restarts a fresh pair. Esc exits, mode swaps with Draw / Select clear stale geometry. Distance is 3D Euclidean (slant) using the full XYZ from the raycast hit; reads identically to plan distance for nearly-horizontal pairs and is more truthful on hilly imports / roof picks. Implementation: ~134 net lines across 7 files — new `measureMode.ts` (picker + line/marker geometry + formatter), new `MeasureHint.tsx`, plus state / click-routing / keybindings / toolbar / wiring extensions. Also moved the toolbar from `top-4 left-4` to bottom-centre so it stops overlapping the top-centre hint area (DrawHint and MeasureHint).
**Learnings:**
- The state-driven overlay sync (effect mirrors `state.measurePoints` → scene, mousemove overlays live cursor preview when one point is placed) is the right separation. Click-handler mutation of overlay state would have left a window between click 1 and the first mousemove with no visible start marker.
- Picking off `[terrainMesh, buildingsGroup]` (recursive) instead of terrain-only is what makes the tool useful for architecture — rooftop spans, corner-to-corner, ground-to-roof are the highest-value measurements and a terrain-only picker would block all three. Keeping `pickGroundPoint` (Draw's helper) untouched preserves Draw's footprint-on-ground semantics.
- ESLint's `react-hooks/immutability` rule flags `refs.foo.current = X` at synchronous-effect-body top level (but not inside event-handler callbacks). Aliasing the ref to a local variable is the trivial workaround. Worth knowing for future refs added to the interaction hook.
- Toolbar position is more than cosmetic: a top-left toolbar collides with any centred top hint. Bottom-centre is the architectural-tool muscle-memory anyway (Sketch, AutoCAD, Figma) — turned into a small UI improvement beyond the measure feature.
- The plan called for a `liveMeasureDistance` slot owned by `TopoModel.tsx` (not the reducer) to avoid global state churn per mousemove. That played out exactly as predicted — the reducer fires only on commits, mousemove drives the local hint state directly. Pattern worth reusing for any future cursor-driven tools.

**Next:** user flagged the measure tool needs fine-tuning, to be addressed in a follow-up issue. After that, candidates: floating midpoint label (per-frame DOM projection at line midpoint), multi-segment chain measurement (CAD polyline-style), snap-to-corner, plan-distance toggle, persistence into export pipeline.

### Week 7 (2026-04-25 →)
**Built:** **Phase 2 prep cleanup** (ADR-018) on `chore/phase-2-prep`. Bundle of five small Tailwind v4 follow-ups closed in one PR: deleted the v3-shaped `tailwind.config.ts`; removed the `--color-warm-soft` rgba token (would double-apply alpha under `bg-warm-soft/N`) and replaced its two call sites with `bg-warm/10`; added `--color-surface-raised: #2a2a38` token to `@theme` for upcoming Phase 2 raised panels; adopted `clsx` (devDep) and refactored `ToolbarButton`'s six-fragment template-literal className plus four `${SECTION_LABEL}` interpolations in `SceneControls`; added `themeHex(hex: number): string` helper to `theme.ts` and drove `LEGEND_ITEMS` swatch colors from `theme` constants instead of hardcoded hex strings.
**Learnings:**
- All five issues were small in isolation (10–30 lines each) but compounded around two files — `Toolbar.tsx` and `SceneControls.tsx` — making a single bundled PR strictly better than five sequential ones. Worth remembering as a triage pattern: when N small issues touch K << N files, bundle.
- The `--color-warm-soft` rgba-token bug is a class of v4 migration debt that's easy to ship and only bites later. Any token meant to be used with opacity modifiers must store the *opaque* base color and let the modifier apply alpha — that's what `color-mix` expects.
- `clsx` produces noticeably more readable conditional class composition once a button has more than two ternaries. Kept the pattern simple (one positional arg per concern) so Phase 2 hover/focus states drop in additively.
- Driving the legend from `theme.ts` removes a class of "silent palette drift" bugs — change a scene color, the legend updates automatically. Phase 2 per-building color painting will need this anyway.

**Next:** Phase 2 first feature — likely property panel for selected building (uses the new `--color-surface-raised`) or per-building color painting (uses the now-dynamic legend).

### Week 8 (2026-04-27 →)
**Planned:** ship Phase 3 — adopt the prototype shell as production editor UI.
**Built:** Phase 3 closed in 12 sequential PRs against `engineering/docs/PHASE_3/SPEC.md`. **Steps 1–10 were silent** — each added new files (design tokens, icons, TopChrome, StatusBar, `toolMode.ts`, IconRail, DefaultPanel + PanelShell, SelectionPanel, ToolPanel + 11 tool sub-panels, ViewportControls + camera-handle extension, ContextHint) but `App.tsx` imported none of them, so the dev server kept showing the old UI for the entire ten-step run. **Step 11 (#57)** was the cutover: `App.tsx` switched over to `TopChrome` + active workspace + `StatusBar` in a single commit, the new chrome went live, and the four old shell files (`Toolbar` / `SceneControls` / `DrawHint` / `MeasureHint`) became orphaned. **Step 12** (this PR) deleted those four files, removed their TopoModel imports + JSX + the now-dead `liveMeasureDistance` state, and dropped the `setLiveMeasureDistance` parameter from `useSceneInteraction`. All 14 SPEC §"Verification flow" steps (lines 360–374) walk green. Module count dropped 76 → 74 in the build output — confirming no other consumers leaked references to the deleted code.
**Learnings:**
- The non-breaking-additions discipline of Steps 1–10 traded visible-progress-per-step for blast-radius isolation, and it earned its keep at Step 11. Each leaf was already type-checked / linted / built against the rest of the codebase in isolation before the cutover commit had to compose them. The cutover itself was almost all glue; the real risk had already been bled off across the prior PRs.
- ADR-019's bet — "reach the visual end state before the feature work behind it begins" — held. Tool panels for Extrude / Reshape / Roof / Paint / Terrain / Annotate / Section render in full and look production, but every input is a no-op. That keeps the design surface and the engineering surface decoupled: Phase 4+ replaces stub behaviors one tool at a time without redoing the panel chrome.
- React 19 made callback-prop camera-handle exposure (Workspace3D ↔ TopoModel) idiomatic compared to `forwardRef` + `useImperativeHandle`. The wrapped `WorkspaceCameraHandle` binds `frameAll()` to TopoModel's scene root so Workspace3D stays free of `three` imports — small surface, clean ownership.
- React 19's new `react-hooks/set-state-in-effect` lint rule flagged the `siteRequest` counter → `setTool(null)` pattern in Workspace3D. Block-disabling with an inline justification is the right escape valve when the pattern is exactly what the SPEC prescribes (tool state lives inside Workspace3D per SPEC §Step 4 and can't be reached imperatively from App). Worth knowing as a class of friction with the new lint rules.
- Step 12 was *strictly mechanical* (delete 4 files, drop their dependent imports/state). That's the cleanest test of whether Step 11's cutover was complete: a missed reference would have failed the build at delete time. It didn't — module count fell exactly as predicted, no compiler errors, no lint regressions.

**Next:** Phase 4 candidates — see "Notes for next phase" below. The obvious first move is **Export workspace** (glTF / STL / PNG / SVG / PDF — all in-stack JS exporters, replaces the `WorkspaceExport` placeholder). **Section cut tool** is the high-wow / low-risk follow-up (Three.js clipping planes against the existing scene). **Polygon footprints + multi-select** unlock the rest of the editing toolset.

### Week 9 (2026-04-28 → 2026-04-30)
**Planned:** address user-reported visual defects on imported scenes — parks floating over hills (issue #98) being the seed report.
**Built:** Phase 3.5 import-pipeline polish on `fix/landscapeTerrainConformance`. Eight rounds + a code-review punch list closed:

- **Park terrain conformance (issue #98).** Grid rasterization with per-vertex `getHeight` sampling replaces the centroid-snap flat slab in `landscape.ts`. Boundary triangles whose all three vertices fall inside any water ring drop out so the park slab gets water-shaped holes (covers Central Park's reservoir-as-inner-ring case OSM doesn't expose to the importer). `polygonOffset: -1, -1` on `parkMat` keeps park visible at shoreline ties. ADR-020.
- **Volumetric terrain block.** `buildTerrainMesh` now emits a closed solid (heightmap top + 4 vertical walls + flat base) instead of a paper-thin sheet. Walls copy Y from the heightmap top edge to keep the seam zero-gap; per-wall winding flipped per face direction so all face normals point outward. ADR-021.
- **Water carved into terrain.** Replaced an earlier "lift water to local terrain max" hack with a real terrain-side basin: `setWaterCarvings(carvings)` registers polygons, `getCarvedHeight(x, z)` returns `surfaceY − WATER_DEPTH` inside any registered ring (used by the terrain mesh + contour generator). Water mesh sits at its true surfaceY with no overlap, contours visibly cut into the basin at the joining ground. ADR-021.
- **OSM road bbox clipping.** New `clipSegmentToBbox` (Liang-Barsky) + `clipPolylineToBbox` in `osmImport.ts`. Roads no longer overflow the bbox once the volumetric terrain made the edge real. ADR-022.
- **Mitered road ribbons.** `buildRoadGroup` rewrite — one mitered ribbon per `RoadPath`, all paths merged into one `BufferGeometry`/`Mesh`. Endpoint perpendicular at first/last vertex, angle-bisector miter at internal vertices, length clamped to `4 × halfW` (avoids spikes on near-180° hairpins). ~10 k draw calls collapsed to 1. Triangle winding fix: first implementation produced -Y face normals (every road back-facing, all 1367 culled); swapped index order to `(a,c,b)/(b,c,d)` for +Y normal. ADR-022.
- **Sea synthesis from `natural=coastline`.** Added coastline ways to the Overpass query and a new `synthesiseSeaPolygons` helper in `osmImport.ts`. Concatenates coastline ways into chains via shared end nodes, clips each open chain to the bbox via the existing polyline clipper, walks each open arc forward (sea on math-right per OSM's land-on-left rule × `+lat → +z` projection) and traverses the bbox boundary CW between arcs to close one polygon per disconnected sea region. Synthesised polygons feed the existing carving + flat-slab pipeline unchanged. Coastal cities (Istanbul, Lisbon, Rio, SF) now render the sea as a continuous blue surface. ADR-023.
- **Code-review punch list (4 fixes).** Critical: `walkBboxCWAddCorners` was iterating bbox corners in source order, not in CW geometric order from the arc's exit; multi-corner walks produced self-intersecting rings. Fixed by sorting candidates by wrap-adjusted CW distance before pushing. Plus three smaller fixes — `resetWaterCarvings()` now called on TopoModel unmount, off-boundary sea-arc endpoints surface a `console.warn` instead of being silently dropped, and a stale `+Z is "south"` comment in `landscape.ts` corrected to match `coordinateConvert.ts`'s authoritative `+Z = north`.

**Learnings:**
- OSM doesn't model the open sea as a polygon. `natural=coastline` ways encode the shoreline, with sea implied on the right-hand side of the way's direction. Tools that need sea polygons synthesise them. Took a coastline-first import (Eminönü) to surface this — every previous test bbox was inland.
- The orientation rule for OSM coastlines (land-on-left, sea-on-right) interacts with the `+lat → +z` projection: in projected (x, z) coords with `+Z = north`, sea ends up on math-right of the way direction. Walking arcs forward + bbox edges CW keeps interior on math-right throughout, so the closed sea polygon is CW. Got the rule wrong on first derivation; user acceptance testing on Eminönü caught the mis-rendered bowtie before the fix landed.
- "Lint + types + tests pass" is necessary but nowhere near sufficient for geometry code — the corner-ordering bug compiled cleanly, lints cleanly, doesn't fail any unit test. Code review with re-derived analytical examples found it. Worth adding unit-test scaffolding for `walkBboxCWAddCorners` next sprint, but the analytical re-derivation and visual verification are the real safety net.
- Triangle winding bugs are silent: -Y face normals get back-face-culled and the model just ... doesn't render the affected geometry. The layer panel still shows a count, the user sees nothing. Easy fix, hard to spot — the tell is "count > 0 but nothing visible".
- Bundling 8 polish rounds into one branch + one PR was the right call here even though they're conceptually separate features. The user iterated on the same imported scene visually; splitting would have meant 8 review cycles for what reads as one quality jump.

**Next:** PR review + merge. After that, the obvious follow-ups (all out of scope here): closed-loop coastline → island subtraction in `LandscapeArea`, junction filler at shared road endpoints, building-polygon clipping at bbox edge, and revisiting buildings.ts:153 which still centroid-snaps.

### Week 10 (2026-05-02 →)
**Planned:** start picking off the Phase 4 candidates from the previous "Notes for next phase" list.

**House-keeping (2026-05-05, issue [#140](https://github.com/USerdarER/maquett/issues/140)):** Code-quality audit ran across the engineering source tree after PRs #131–#139. Localised drift cleared in a single tidy-up PR — `ringAabb` and four polygon-clipping helpers consolidated in `scene/geometry.ts` (three hand-written AABB scans collapsed); `ui/sectionState.ts` moved down to `scene/sectionPlane.ts` because `scene/TopoModel.tsx` was reaching up into `ui/`; `MapPicker.tsx` + `ImportLanding.tsx` moved into a new `ui/import/` folder so the import flow matches the rest of the `ui/` tree's subfolder structure; dead `distanceBetween` removed; one missing WHY comment added. Type-check, lint, full test suite (78 cases) and production build all green. ADR-032.

**Built:** **Section cut tool** (issue [#104](https://github.com/USerdarER/maquett/issues/104), shipped to `main`). Wires the Phase 3 stub `SectionPanel` to a real Three.js section cut. Framed and accepted as a **developer aid** — it gives anyone working on the codebase an in-app way to verify what's inside the geometry (solid terrain block, building extrusion depth, water carving) without an external mesh-viewer round-trip. Student-facing presentation use is a secondary benefit. Current state is final; v2 polish items stay deferred unless a concrete need re-prioritises them.

- New `src/ui/sectionState.ts` — `SectionState` type + `INITIAL_SECTION` + pure `buildSectionPlane(state, target)` that mutates a caller-owned `THREE.Plane` from `{axis, position, angle}`.
- State lives in `Workspace3D` next to `vis` / `sun`, **not** in `useEditState` — section is non-modal scene-appearance state. `SectionPanel` becomes controlled (props `{ section, setSection }`); `ToolPanel` threads them through; `Workspace3D` passes `tool === "section" ? section : null` to `<TopoModel/>` so deactivating the tool clears the cut while preserving the parameter values.
- `TopoModel` owns one shared `THREE.Plane` (mutated in place across slider drags so the renderer's `clippingPlanes` array reference stays stable) and a translucent ghost `MeshBasicMaterial` plane that visualises the cut location when "Hide back half" is off.
- Three states the section effect resolves to: `null` → clear clipping + hide ghost; `hideBack=true` → real clip + ghost hidden; `hideBack=false` → clipping off + ghost positioned via `plane.coplanarPoint` and rotated via `setFromUnitVectors(+Z, plane.normal)`, scaled to `2 × longest` of `getTerrainBounds()`.
- ADR-024 records the decisions: state lives in Workspace3D, global `renderer.clippingPlanes` over per-material, "Show cut hatch" is a v2 follow-up (stencil-based cap rendering deferred), slider range fixed at 0–100 m for v1.

**Learnings:**
- Three.js's `Material.clipping` boolean is a `ShaderMaterial` concept, **not** on built-in `Material`. Confirmed in r184 source: `Material.js` initialises `clipShadows`, `clippingPlanes`, `clipIntersection` but not `clipping`. The renderer's global `clippingPlanes` array applies to MeshStandardMaterial, LineBasicMaterial, MeshBasicMaterial, and InstancedMesh material out of the box — no per-material opt-in needed. Initial plan called for `clipping: true` opt-ins across `materialCache` / `terrain` / `roads` / `landscape`; verified empirically and reverted.
- Mutating a single `THREE.Plane` instance every slider tick beats reallocating the `clippingPlanes` array. `WebGLClipping.projectPlanes` re-reads `plane.normal` and `plane.constant` each frame, so mutation is picked up; the array reference doesn't change so no program recompile.
- Section state in `Workspace3D` (next to `vis` / `sun`) keeps the buildings rebuild effect uncoupled from cut parameters. Putting it in `useEditState` would have re-keyed `useEffect([state.buildings, ...])` on every position-slider drag.

**Next:** Pick the next stub-replacement from the prior "Notes" list — Export workspace remains the natural follow-up.

*(2026-05-03 addendum)* **PR #99 follow-up cleanup** on `fix/pr99-followup`. Addressed the one open review comment and two deduplication items:

- **Footway-through-park visual bug (ADR-026).** Raised `PARK_EPSILON` from `0.05 m` to `0.20 m` in `landscape.ts`. PR #99 re-enabled `footway`/`path`/`cycleway`/`pedestrian` rendering, which put foot-class ribbons at `getHeight + 0.15 m` while parks were still at `getHeight + 0.05 m` — a 10 cm ribbon poking through park surfaces on Central Park, Bois de Boulogne, Maçka Parkı, etc. Raising `PARK_EPSILON` above `RAISE` (0.15 m) resolves the defect with one constant change.

- **`pointInRingXZ` dedup.** The function was byte-identical in `terrain.ts` and `landscape.ts`. Moved to `geometry.ts` as a named export with corrected JSDoc (the old JSDoc in `landscape.ts` described a centroid test; the real code uses an all-three-vertices test per ADR-020). Both files now import from `geometry.ts`.

- **`polygonAreaSqM` → `polygonAreaXZ`.** `osmImport.ts` had its own shoelace helper identical to `polygonAreaXZ` in `geometry.ts`. Replaced the local function with an import; call sites unchanged.

- **`WaterCarving` / `WaterCarvingInput` type unification.** `landscape.ts` exported `WaterCarving`; `terrain.ts` exported `WaterCarvingInput` with the same shape. `landscape.ts` now imports and uses `WaterCarvingInput` from `terrain.ts`, eliminating the silent duplication that TypeScript's structural typing masked.

All 42 Vitest tests pass; `type-check` and `lint` clean.

*(2026-05-04 addendum)* **Small-water split + basin walls** — two consecutive PRs against the import-pipeline polish, triggered by user feedback that fountains and swimming pools shouldn't carve a 1.5 m basin into the terrain (the rule from ADR-021 was correct for seas/rivers but wrong for pools/fountains on flat ground), and that the slab alone read as a flat decal.

- **PR [#133](https://github.com/USerdarER/maquett/pull/133), commit `2dc7ac4`, closes [#132](https://github.com/USerdarER/maquett/issues/132).** Added optional `subKind: "small" | "large"` to `LandscapeArea`. Classification happens at OSM ingest (`pushLandscapeRing`), where the metric ring is already projected: "always small" for `leisure=swimming_pool` / `amenity=fountain` / `man_made=reflecting_pool`, otherwise small if `polygonAreaXZ(ring) < 500 m²`. Overpass query extended with the three new tag pairs (way + relation each). `prepareWaterCarvings` skips `subKind === "small"` so small water never enters the carving registry. `buildAreaSlabs` grew a third mesh loop that renders small water as a flat slab at `computeSmallWaterSurfaceY(ring) + PARK_EPSILON + SMALL_WATER_LIFT (0.05 m)` — MAX over interior samples (not MIN) so the slab clears the highest interior ground sample on a sloped pool/fountain site, and the extra `PARK_EPSILON + SMALL_WATER_LIFT` lift keeps the slab clear of greenery draped on the same terrain. Park-hole vertex tests now derive water rings from `areas` directly so park slabs still get holes punched under both small and large water (rule from ADR-020 unchanged). ADR-029.

- **PR [#135](https://github.com/USerdarER/maquett/pull/135), closes [#134](https://github.com/USerdarER/maquett/issues/134).** Added 1.5 m vertical side walls to small-water slabs with a terrain-coloured material (`theme.terrain`, roughness 0.9, metalness 0, DoubleSide) so pools/fountains read as basins instead of decals. New `SMALL_WATER_WALL_HEIGHT = 1.5` mirrors `WATER_DEPTH` from `terrain.ts` so small and large water read as the same basin depth even though small water doesn't actually carve the heightmap. New `buildSmallWaterWalls(ring, topY, height, mat)` emits one quad per ring edge with vertices not shared between neighbours so corners stay sharp under `computeVertexNormals`. Wall top sits at `surfaceY + WATER_EPSILON` (matches the slab's actual world Y, no gap or overlap). On flat ground most of the wall buries inside the terrain solid; only the portion above surrounding ground reads as a basin lip. Walls live in the same `waterMeshes` list so the water layer toggle hides slab + walls together. ADR-029 (addendum).

`type-check`, `lint`, and 55/55 vitest cases green for both PRs.

*(2026-05-05 addendum)* **CDT terrain mesh + contours + water slabs** on `feat/cdt-terrain-mesh`, closes [#138](https://github.com/USerdarER/maquett/issues/138). ADR-031 replaces the uniform-grid terrain pipeline with a Constrained Delaunay Triangulation. ADR-030 had patched the *visible* contour and park-edge artifacts at large-water shorelines by filtering uniform-grid samplers, but three independent grids reconstructing the same step function differently was the root cause — any new feature sampling carved height on a fourth grid would have inherited the staircase. The terrain mesh's basin-wall staircase was the most visible residual. CDT removes the reconstruction: the carving ring IS in the mesh as exact triangle edges.

- **Pure data layer + Three.js wrapper.** New [`terrainMesh.ts`](engineering/src/scene/terrainMesh.ts) exposes `buildTerrainCdt({width, height, cellSize, carvings, heightFn, basinDepth})` returning raw `{vertices, triangles, heights, perimeterIndices}` arrays. Pipeline: collect PSLG (perimeter sample points + carving rings + interior grid points) → `cleanPSLG` repairs duplicates, T-junctions, self-intersections in place → `cdt2d(..., {exterior:false})` returns triangles for the punctured-rectangle region (parity rule drops triangles inside the carving inner loops in one step). `cleanPSLG` may renumber points when it splits T-junctions, so `perimeterIndices` arrays are rebuilt from the cleaned point list via a `pickSide` helper. [`terrain.ts`](engineering/src/scene/terrain.ts)'s `buildTerrainMesh` becomes a thin Three.js wrapper that dumps CDT output into a `BufferGeometry` top, walks the per-side `perimeterIndices` to quad-strip the four side walls (top Y copied from the matching CDT vertex so the seam is crack-free), and emits a 4-corner base. The CDT mesh is cached in `activeTerrainCdt` so contours read the exact same triangulation.

- **Contours via marching triangles.** [`buildContourGroup`](engineering/src/scene/terrain.ts) walks each triangle in the cached CDT, finds the two edges crossed by each contour level, and emits one segment per crossed pair. No `pointInRingXZ` filtering: triangles physically cannot straddle a constraint edge, so contours never cross a shoreline. The bbox-scaled `lift` heuristic from ADR-030 is gone — contour endpoints lie exactly on the terrain mesh, so a fixed 0.05 m offset suffices. `getCarvedHeight` and `CONTOUR_RES` deleted (unused after the rewrite).

- **Water slabs via cdt2d.** [`buildFlatSlab`](engineering/src/scene/landscape.ts) switched from `THREE.ShapeGeometry` to `cdt2d`. Vertex Y is baked at construction so there's no per-frame `position.y` translation.

- **Cell-size heuristic.** Old `segs = min(2·RES, max(RES, 2·longest))` was tuned for free PlaneGeometry index-buffer setup. Under O(N log N) CDT, sampling a small bbox at 0.5 m cells (40 k+ grid points on 100×100) made import slow without visible quality gain. Replaced with `cellSize = max(longest / TERRAIN_RES, 4)` — a 4 m floor that keeps small-bbox import fast and lets large bboxes scale to ~7-8 m cells naturally.

- **Three runtime deps added:** `cdt2d@^1.0.0` (~30 KB MIT), `clean-pslg@^1.1.2` (~20 KB MIT), `buffer@^6.0.3` (~10 KB) as a transitive browser polyfill — `clean-pslg → box-intersect → typedarray-pool → require('buffer')`. Without it, Vite externalises `buffer` and `pool.free()` throws on first use in the browser. `index.html` also ships a small `globalThis.global` shim because `typedarray-pool` reads `global.__TYPEDARRAY_POOL` at module init. Bundle +27 KB minified, +5 KB gzipped. Local ambient module declarations in [`types-cdt2d.d.ts`](engineering/src/scene/types-cdt2d.d.ts) (neither package ships TS types upstream).

- **Follow-up fix #1 — sawtooth shoreline cliff coverage.** Surfaced during validation on a Central Park large-water carving. PNPoly's ray-cast tie-break returns arbitrary inside/outside for points exactly on a ring edge, so ring vertices and `cleanPSLG`-inserted T-junction splits alternately landed at basin-floor or terrain height — producing intermittent cliff panels with flat-grass wedges between them. Fixed in `terrainMesh.ts` by adding a `pointOnRingSegmentXZ` boundary classifier (point-to-segment distance with `RING_EPS = 1e-3 m` slack for cleanPSLG numeric drift) so every ring boundary point deterministically classifies as "in carving". Two new tests in [`terrainMesh.test.ts`](engineering/src/scene/terrainMesh.test.ts) cover slanted (non-axis-aligned) rings — the worst case for PNPoly.

- **Follow-up fix #2 — dark axis-aligned rectangles around water in greenery.** A PR #137 regression; surfaced while inspecting the import after #1 landed. Per-cell `polygonClipping.difference` can return L-shaped (non-convex) pieces when a water ring nips a cell corner. The existing fan triangulation in `buildDrapedPolygon` is only valid for convex polygons — fanning an L produces triangles that lie OUTSIDE the polygon AND have mixed winding (some +Y normals, some -Y), which under DoubleSide+`shadowSide` rendered dark on top, exactly outlining each water AABB. Fixed in [`landscape.ts`](engineering/src/scene/landscape.ts) by tracking `didSubtract` per cell; cells where water was subtracted route through a new `triangulateConcaveRing` helper (cdt2d-based with per-triangle signed-area sign normalization to keep `addTriangle`'s `reverseIndices` flip consistent). Convex (no-subtraction) cells stay on the cheap fan path, so import perf doesn't regress on bboxes with no water. Two regression tests in [`landscape.test.ts`](engineering/src/scene/landscape.test.ts) assert every park triangle's face normal Y > 0 for both CW and CCW input ring windings around water.

**Learnings:**
- The right fix for "alignment by filtering" is alignment by construction. ADR-030's filters worked but were three patches at three sampling sites — every future sampler would have inherited the same problem. CDT moved the alignment into the geometry, so the symptom can't recur on a fourth grid.
- Triangle winding bugs are silent + visually weird, not silent + invisible. ADR-022's road-winding bug rendered nothing (back-face culled with single-side material). This one rendered DARK on top — the L-shape's outside-the-polygon triangles had -Y normals, but DoubleSide kept them visible, so they showed up shaded as if back-faced. The tell was "dark rectangles axis-aligned with water AABBs" — once we connected the AABB-axis alignment to the cell loop's water-AABB intersection check, the geometry of the L-shape was the obvious source.
- `cdt2d` doesn't guarantee output triangle winding inherits the input ring's winding. The `addTriangle` `reverseIndices` flip was calibrated once per source ring (based on `ringSignedAreaXZ(area.ring) > 0`); the fix normalizes each cdt2d output triangle's signed-area sign to match the source ring's sign before emitting, so the per-ring `reverseIndices` decision still applies uniformly.
- Browser-polyfill traps in transitive deps cost real time. `typedarray-pool`'s `global` reference is plain-old `var global = require('global')` style at module scope, so a Vite externalize was enough to break it at runtime. The `globalThis.global = globalThis` shim in `index.html` is the smallest possible fix — pulling in a polyfill package would have been overkill for one symbol.

`type-check`, `lint`, and 78/78 vitest cases green.

---

## Phase 1 Definition of Done

1. Scene renders terrain, contours, roads, seed buildings.
2. Visibility toggles + sun sliders work.
3. Orbit / pan / zoom camera works.
4. Click a building → highlight. Click ground → clear.
5. Selected building can be deleted via keyboard or toolbar.
6. Draw mode places a new building with specified floor count at two-click corners.
7. `npm run type-check` clean; `npm run build` succeeds.

## Phase 3 Definition of Done

1. Top chrome (brand · workspace tabs · undo/redo stub · import · saved indicator) renders and switches workspaces.
2. Status bar shows live readouts (bbox, dims, counts, fps, version).
3. Left icon rail shows 9 tools + Help + Preferences with hover tooltips and active-state styling.
4. Right panel switches between Default / Selection / per-tool variants based on `selectedId` and active tool.
5. Already-working features wired through the new shell unchanged: visibility toggles, sun sliders, click-to-select, delete, draw rectangle, measure, import.
6. New real features land: PERSP/ORTHO camera swap, view presets (ISO / TOP / F / S), Frame-all, contextual hint per tool, name + floor-count edit on selected building.
7. Tool panels for Extrude / Reshape / Roof / Paint / Terrain / Annotate / Section / Settings render in full but every input is a no-op.
8. 2D Plan and Export workspace tabs route to placeholder screens.
9. Old `Toolbar.tsx` / `SceneControls.tsx` / `DrawHint.tsx` / `MeasureHint.tsx` deleted.
10. `npm run type-check` clean; `npm run build` succeeds; `npm run lint` clean.

## Notes for next phase

Phase 3 shipped the production shell with stubs in place. Phase 4 picks them off in feasibility order (per `design/handoff/editorPrototype/FEATURE_AUDIT.md`):

1. **Section cut tool** — Three.js clipping planes; replaces the Section panel stub. ✅ Shipped 2026-05-02 (issue [#104](https://github.com/USerdarER/maquett/issues/104)). Treated as a developer aid — current state accepted, v2 polish deferred.
2. **Export workspace** — glTF / STL / PNG / SVG / PDF first; all have in-stack JS exporters.
3. **2D Plan workspace** — SVG-based; reuses building/road/contour data.
4. **Multi-select + drag-move + duplicate** — unlocks the rest of the editing toolset.
5. **Polygon / rotated footprints** — pipeline change in `buildings.ts` (today rectangles only); replaces the Draw panel Polygon stub.
6. **Editable terrain heightmap** — replaces procedural noise with editable Float32Array; replaces the Terrain panel stub.
7. **Face-level mesh editing** — pick a CSG / half-edge approach once; unlocks Extrude / per-face Paint / advanced Roof types together.
8. **Undo / Redo + autosave** — command-pattern reducer refactor, IndexedDB persistence.

Out-of-stack (defer or drop): IFC / FBX / DWG / SKP exporters, AI edit assistant.
