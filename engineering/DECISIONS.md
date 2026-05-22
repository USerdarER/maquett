# Maquett — Decisions

Architecture decisions, captured as they happen. Format: what, why, alternatives, status, date.

---

## ADR-001 — Vite over Next.js

**Decision:** Scaffold with Vite + React + TypeScript.

**Why:** Fastest scaffold to get the editing prototype moving. HMR survives Three.js scene edits well. No SSR needed for a client-side 3D tool, and the real app continues to be client-heavy.

**Alternatives considered:**
- **Next.js** — heavier scaffold; SSR is irrelevant here; matches the earlier `maquett/engineering/` track, but keeping Vite let the prototype ship fast and the real app inherits it.
- **CRA** — deprecated.
- **Plain HTML + importmaps** — matches `maquett/demo/` PoC style; fine for a throwaway sketch but gets unwieldy once selection + draw state grows.

**Status:** Accepted. 2026-04-19.

---

## ADR-002 — Raw Three.js over React Three Fiber

**Decision:** Use raw Three.js inside a React component, not React Three Fiber (R3F).

**Why:** The reference (`~/Downloads/topo-model.jsx`) is raw Three.js with a working custom orbit/pan/zoom control scheme. Porting to R3F would force rewriting the render loop, camera controls, and every geometry factory. Raw Three.js keeps the port a direct translation.

**Alternatives considered:**
- **R3F** — more ergonomic for declarative scenes, but custom camera controls and imperative raycasting (for building selection) become more awkward, not less.

**Status:** Accepted. 2026-04-19.

---

## ADR-003 — Inline styles over Tailwind / CSS modules

**Decision:** Ship the UI with inline styles, matching the reference.

**Why:** The reference already has a complete visual language in inline styles (palette, typography, spacing). Adding Tailwind or CSS modules would cost configuration and add no clarity at this scale. Palette tokens are extracted to `src/theme.ts` so toolbar + sidebar + highlight share them.

**Alternatives considered:**
- **Tailwind** — extra config; would require re-expressing a working design.
- **CSS modules / PostCSS** — more ceremony than benefit at this size.

**Status:** Accepted for Phase 1 (2026-04-19). **Superseded by ADR-010** — Phase 2 UI complexity (hover states, transitions, property panels) makes inline styles unworkable going forward.

---

## ADR-004 — Procedural terrain, no Mapbox (Phase 1 only)

**Decision:** Phase 1 (editing prototype) uses only the procedural noise terrain from the reference. No Mapbox, no real elevation data.

**Why:** Phase 1's scope was the **editing experience**, not terrain loading. Keeping procedural meant no API keys, no network dependency, no flaky first-paint — so edit UX could be proven end-to-end quickly.

**Alternatives considered:**
- **Mapbox Terrain-RGB** — deferred to the real-app upload/terrain-generation phase.
- **Static heightmap image** — unnecessary complexity for Phase 1; the procedural noise reads fine.

**Status:** Accepted for Phase 1 (2026-04-19). **Superseded going forward** — the real app requires upload → terrain generation, which will reopen this decision. Track in ROADMAP under the upload/terrain-generation phase.

---

## ADR-005 — Axis-aligned rectangle for v1 draw mode

**Decision:** New buildings are drawn as axis-aligned rectangles via two clicks (first corner, opposite corner).

**Why:** Matches seed-building shape; simplest `Building` data model (`{x, z, w, d, floors}`); no convex/self-intersection handling; footprint aligns with terrain conformance already tested in seeds.

**Alternatives considered:**
- **Polygonal (N clicks + Enter)** — changes data model, needs self-intersection checks, out of Phase 1 scope.
- **Rotated rectangle (two clicks + drag to rotate)** — adds a third interaction step; defer until a user asks.

**Status:** Accepted. 2026-04-19. Polygonal is a candidate for Phase 2.

---

## ADR-006 — Selection highlight via per-building material swap

**Decision:** Each building owns its own cloned `MeshStandardMaterial`. Selection is expressed by swapping that mesh's material to a shared warm-accent `MeshStandardMaterial`, and restoring on deselect.

**Why:** Cheapest possible highlight — no post-processing pipeline, no outline pass, no stencil tricks. Fits <30 buildings comfortably.

**Alternatives considered:**
- **OutlinePass (post-processing)** — better-looking but costs `EffectComposer` wiring and a render-target. Flag as an iteration if the swap reads poorly.
- **Emissive tint** — less visible than a full color swap under the current dark palette.

**Status:** Accepted. 2026-04-19.

---

## ADR-007 — Single-level undo is out of Phase 1 scope

**Decision:** No undo history in Phase 1. Delete is final (until the next session).

**Why:** Adding a proper undo stack requires a command-pattern reducer or immer snapshots. Kept Phase 1 small; users can re-draw what they deleted.

**Alternatives considered:**
- **Single-level undo** — tempting, but adds UI surface (toolbar button + shortcut + confusion when user expects multi-level).

**Status:** Superseded by ADR-044, 2026-05-14. The "real-app editing polish" landed sooner than expected once the reducer-centric architecture made a snapshot-based history cheap.

---

## ADR-008 — Centralize material lifecycle behind a ref-counted cache

**Decision:** In Phase 1.5, route all `MeshStandardMaterial` creation for buildings and selection through a small ref-counted cache keyed by role. Scene builders acquire; `dispose*` helpers release.

**Why:** The Phase 1 shortcut — module-level `selectedMat` + `defaultMat` in `editing/selection.ts` and per-building inline construction in `scene/buildings.ts` — works for ≤30 buildings but (a) never disposes on unmount, (b) makes per-building highlight variants impossible (swap is global-by-reference), and (c) risks double-dispose once any pooling sneaks in. Multi-select, glow, and undo all push against this. Fix before Phase 2.

**Alternatives considered:**
- **Leave it** — acceptable only if Phase 2 never touches selection visuals. Unlikely.
- **Clone-per-render** — eliminates pooling concerns but regresses perf and still leaks without explicit disposal.
- **Move to R3F `<meshStandardMaterial />`** — reopens ADR-002; too big a change for the problem.

**Status:** Accepted. 2026-04-20. Implementation tracked as ROADMAP Step 6.

---

## ADR-009 — Extract scene interaction into a dedicated hook

**Decision:** Move `onClick` / `onMouseMove` handlers out of `scene/TopoModel.tsx` into a `useSceneInteraction(sceneRef, state, dispatch)` hook. Remove the `stateRef.current` escape hatch.

**Why:** Today's click handlers close over `stateRef.current` because they are bound once during scene setup. It works, but every future tool mode (resize, rotate, multi-select) inherits the stale-closure pattern and the obligation to remember it. A hook with `[state, dispatch]` deps re-binds correctly and keeps `TopoModel.tsx` focused on renderer/scene lifecycle.

**Alternatives considered:**
- **Keep `stateRef`** — zero churn, but the pattern compounds as modes grow.
- **Event bus / observer** — overkill at this scale; adds indirection without solving the closure problem directly.

**Status:** Accepted. 2026-04-20. Implementation tracked as ROADMAP Step 7.

---

## ADR-010 — Tailwind CSS over inline styles (Phase 2 onward)

**Decision:** Migrate UI styling from inline styles to Tailwind CSS v4 before Phase 2 features land.

**Why:** ADR-003 inline styles were the right call for Phase 1 (small, stable UI ported from reference). Phase 2 editing tools require a richer UI — hover/focus states, CSS transitions, property panels, tool palettes — none of which are expressible cleanly in inline styles without JS workarounds. Migrating before Phase 2 UI lands is far cheaper than mid-feature.

**Migration scope:** 6 UI components (`App.tsx`, `SceneControls.tsx`, `Toolbar.tsx`, `DrawHint.tsx`, `Slider.tsx`, `Toggle.tsx`) + `index.css`, `vite.config.ts`. New `tailwind.config.ts` maps `theme.ts` UI color tokens. `theme.ts` retains only 3D scene hex integers after migration.

**Alternatives considered:**
- **CSS modules** — scoped styles, no utility system; more boilerplate for the kind of tool-palette UI Maquett needs.
- **styled-components / emotion** — CSS-in-JS; dynamic styles are a strength, but adds a runtime dependency and no clear advantage over Tailwind here.
- **Keep inline styles** — acceptable only if Phase 2 UI stays simple. It won't.

**Status:** Accepted. 2026-04-21. Implementation tracked as GitHub issue #7. Supersedes ADR-003.

---

## ADR-011 — Geo import stack: MapLibre + Open-Meteo + Overpass API

**Decision:** Use MapLibre GL JS + OpenFreeMap tiles for the map picker, the Open-Meteo Elevation API (backed by the Copernicus DEM GLO-30 dataset) for terrain elevation, and the OSM Overpass API for building footprints and roads.

**Why:** The feature requires zero API keys and zero ongoing cost. We evaluated TopoExport (a comparable tool) and found they use national sovereign datasets (IGN France 1m, German LOD2 etc.) which require country-by-country integrations — months of work for marginal accuracy gains on a massing tool. Our stack gives:
- MapLibre + OpenFreeMap: fully open-source map renderer, no key, shows building outlines in basemap (better UX than Leaflet)
- Open-Meteo (Copernicus GLO-30): ~2 m vertical accuracy vs ~16 m RMSE for SRTM (Mapbox Terrain-RGB's underlying data) — 8× improvement, globally consistent, CORS-enabled for browser requests
- Overpass API: the same building/road source TopoExport uses globally anyway

Terrain elevation is normalised relative to the bbox minimum so the visual feel matches the procedural noise terrain (~8 world units of vertical range over a city block).

**Alternatives considered:**
- **OpenTopoData (Copernicus GLO-30)**: same underlying dataset, but the public API does not send `Access-Control-Allow-Origin` headers — every browser request is blocked at the CORS layer. Discovered during implementation; Open-Meteo provides the identical data with proper CORS support.
- **Mapbox Terrain-RGB**: free tier (50 k loads/month) but underlying data is SRTM 30 m upsampled — cosmetically high-res but ~16 m RMSE. Ruled out in favour of Copernicus.
- **National sovereign datasets (IGN, ALKIS etc.)**: highest quality terrain and LOD2 buildings in supported countries, but requires separate integrations per country. Deferred to a future "premium data layer" enhancement.
- **Cesium OSM Buildings + 3d-tiles-renderer**: excellent global building coverage but heavyweight dependency (~900 KB); overkill when Overpass API gives the same OSM data in GeoJSON.
- **Leaflet**: simpler than MapLibre but raster-tile-only — basemap shows no building outlines, making the bbox selection less useful.

**Status:** Accepted. 2026-04-24. Implementation tracked as GitHub issue #17.

---

## ADR-012 — Metric world units + true polygon footprints + landscape import

**Decision:** Move imported scenes from a normalised 0–100 world to true metric units (1 world unit = 1 metre); render OSM building polygons with `ExtrudeGeometry` instead of axis-aligned bounding boxes; add OSM landscape (parks, water, trees) to the import pipeline.

**Why:** Side-by-side comparison with TopoExport on the same bbox showed our import looked obviously less accurate even though we were drawing from the same OSM/Copernicus data. Five root causes, ranked by visual impact:

1. **Footprints collapsed to bounding rectangles** — every L-shape, U-shape, courtyard rendered as a box. Biggest single contributor to the "doesn't look like reality" gap. Fixed by storing the projected polygon ring on `Building.footprint` and extruding it.
2. **0–100 world space regardless of bbox** — a 500 m selection got 5× compressed. Fixed by switching the projection to `metres_per_degree` and making `terrain.ts` accept dynamic bounds via `setTerrainBounds(w, h)`.
3. **Vertical relief normalised to a fixed 8 units** — symbolic, not metric. Fixed by dropping the `targetRange` rescale; heights are now real metres above the lowest sample. (Phases B + C collapsed into one change.)
4. **Roads were uniform 2.5 m wide** — no hierarchy. Fixed with a `highway=*` → width lookup table in `roads.ts` (motorway 14 m → service 3.5 m).
5. **Zero landscape data** — TopoExport's recognisable green tree blobs come from `natural=tree`, `landuse=forest`, `leisure=park`, `natural=water`. Fixed by extending the Overpass query and adding `scene/landscape.ts`, which renders parks/water as flat slabs and trees as instanced cylinder+sphere primitives.

The procedural mode (default 100 × 100, noise terrain, three handmade road centrelines) is unchanged — the dynamic bounds default to 100 × 100 and `RoadPath.class` is optional, so the fallback path keeps working without modification.

**Alternatives considered:**
- **Polygon-only footprint type** — would have broken the Draw tool, which produces axis-aligned rectangles. Keeping `x/z/w/d` as a bbox alongside the optional polygon means selection raycast, Draw, and seed buildings all keep working.
- **Vertical exaggeration toggle** — proposed in the plan as part of Phase C, dropped because raw metric heights already read well. Easy to add later.
- **GeoJSON multipolygons / inner rings** — outer-ring-only is enough for v1. Buildings with courtyards (uncommon at city scale) just lose the hole.
- **Extruded shadow polygons via Three's CSG** — overkill; extrude-and-rotate gives the right geometry with one pass.

**Status:** Accepted. 2026-04-25. Branch `feature/polygon-footprints`.

---

## ADR-013 — Architectural picker style + own mouse routing + pitch-driven 3D preview

**Decision:** For the Import-from-map picker (`MapPicker.tsx`), (a) base the map on OpenFreeMap's **Positron** style (open-source CARTO), (b) take ownership of all mouse buttons and route gestures ourselves (left = rotate, right = pan, explicit draw mode), and (c) layer a `fill-extrusion` "building-3d" sibling on top of the existing 2D `building` layer with opacity driven by the camera pitch (0 at plan view, 0.85 by ~15° pitch).

**Why:**
- *Style:* Side-by-side with TopoExport on the same area, the previous Liberty style read as a wayfinding map (yellow highways, blue water, red POI icons); theirs read as a site survey. Architectural decisions start with the second mood. Positron uses the same OpenMapTiles schema so all our paint overrides keep working with no data-pipeline change.
- *Controls:* The wrapper-div draw handler captured every mousedown and let MapLibre's default right-button rotate fire underneath, so right-drag both rotated the camera *and* drew a bbox. Disabling MapLibre's `dragPan` / `dragRotate` and routing buttons by mode in a single dispatch handler resolves both issues and gives us conventional architectural-tool muscle memory (right-drag pans, left-drag rotates, draw mode is explicit).
- *3D preview:* Earlier the picker was strictly 2D. Once the user could rotate, they expected to see volumes — but we still want plan view to be visually identical to the pre-3D look so the picker reads as a 2D survey by default. A second `fill-extrusion` layer with pitch-driven opacity gives both: invisible at pitch 0 (plan view unchanged), volumes fade in once tilted.

**Alternatives considered:**
- *Custom MapLibre style JSON* (full local control over typography/colors). Rejected — would require self-hosting style + sprites; Positron + a few `setPaintProperty` calls gets us 95 % of the look for ~20 lines of code.
- *Replace the 2D `building` layer with the extrusion* instead of layering on top. Cleaner data model but in plan view extrusions render slightly differently from a `fill` (no hairline outline, different anti-aliasing); side-by-side breaks the 2D aesthetic.
- *MapLibre `["pitch"]` interpolate expression for opacity*. Runtime supports it; the TS types don't. We use a `pitch` event listener + `setPaintProperty` instead — survives type changes and keeps the policy in plain TS.
- *Style toggle UI* between Positron and Liberty. Rejected — the picker is a survey tool, not a basemap browser; one opinionated style is the right answer.

**Status:** Accepted. 2026-04-25. Implementation tracked as GitHub issue #20.

---

## ADR-014 — Import OSM multipolygon relations (buildings + landscape)

**Decision:** Extend the Overpass query and the OSM → scene parsers to handle **multipolygon relations** in addition to ways. For each `type=multipolygon` relation tagged `building` (or landscape: `landuse`/`leisure`/`natural`/`water`/`waterway`), gather its `outer` member ways, assemble them into closed rings via greedy head/tail joining, and emit one `Building` or `LandscapeArea` per outer ring. Inner rings (courtyards, water-in-park) are dropped for v1.

**Why:** Sultanahmet Mosque (Blue Mosque) showed up in the MapPicker (which renders OpenMapTiles vector tiles via Positron) but vanished from the imported Maquett scene. Diagnosis: the Overpass query only emitted `way[…]` clauses, and every parser loop opened with `if (el.type !== "way") continue;`. OSM tags major monuments — mosques, cathedrals, palaces, malls, stadia, large parks — as `type=relation` / `type=multipolygon` with geometry split across member ways. Net effect: every relation-mapped feature was silently dropped during import, while still being visible to the user in the picker. This was the single biggest accuracy gap remaining after ADR-012 — closing it restores monuments and large landscape features without touching downstream geometry, materials, or rendering.

The fix is local: one file (`osmImport.ts`), no schema change. Each outer ring still flows through the existing `polygonToBuilding` / `pushLandscapeRing` paths, so `Building.footprint` semantics, the `MIN_FOOTPRINT` filter, and the `MIN_LANDSCAPE_AREA` filter all continue to apply unchanged.

**Alternatives considered:**
- **Switch the import to OpenMapTiles vector tiles** (the picker's data source). Tempting because it would automatically inherit multipolygon flattening, but it introduces a hard dependency on a tile schema we don't control, makes property extraction (`building:levels`, `height`) lossier than raw OSM tags, and breaks the existing Overpass-driven pipeline that already handles roads/trees correctly. Rejected — too disruptive for the bug at hand.
- **`out geom;` instead of `>;` + `out skel qt;`.** Returns coordinates directly on relation members, simpler parser, but inflates the response payload (~3× for dense areas) because every node is duplicated per containing way. The recurse-down approach is fully sufficient: relation members → their child ways → child nodes all ride back inside `out skel qt;`.
- **Library route — turf-js / osmtogeojson / Overpass-to-GeoJSON.** Solves multipolygon assembly correctly but adds a 100 KB+ dependency for one helper function. Greedy head/tail joining is ~50 lines and handles real-world data; pull in a library only if/when we hit a multipolygon shape it can't.
- **Inner ring (hole) support.** Would require `Building.footprint` to grow `holes?: Array<Array<[x,z]>>` and `scene/buildings.ts` to feed them into `Shape.holes` for `ExtrudeGeometry`. Worth doing later for courtyards (Sultanahmet has one) but not the user's blocker — the mosque shell is what's missing.
- **`building:part` handling.** Modern OSM splits complex monuments into a parent `building=*` plus multiple `building:part` shapes that describe domes, minarets, rooflines. Adds visible richness but not required to fix the "missing entirely" symptom. Tracked as a follow-up on #22.

**Status:** Accepted. 2026-04-25. Implementation tracked as GitHub issue #22.

---

## ADR-015 — Import OSM `building:part` (Simple 3D Buildings) for monument-grade massing

**Decision:** Extend the import pipeline to consume OSM `building:part` features alongside `building` outlines. Each part becomes a separately extruded volume with `baseY` (from `min_height`), `height`, and an optional roof cap (`roof:shape` ∈ `pyramidal`/`conical`/`dome`/`onion`). When parts cover a parent footprint, the parent extrusion is suppressed to avoid z-fighting. The OSM `height` tag — top elevation above ground — is converted to part-local extrusion height (`height − min_height`) at the import boundary so the renderer's `Building.height` field stays "extrusion height in metres" for all sources.

**Why:** After ADR-014 closed the multipolygon gap, Sultanahmet still imported as a single orange slab. Diagnosis: live Overpass queries showed 88 `building:part` features in the bbox versus 94 `building` outlines, and we were filtering parts out at the Overpass query. The slab the user saw was the courtyard wall (the parent outline), with the dome / minarets / semi-domes all dropped. Three changes ride together:

1. **P1 — query and parse parts.** Add `way["building:part"]` + `relation["building:part"]` to the Overpass union; emit a `Building` per outer ring with `baseY` / `height` / `roofShape` / `roofHeight`. Per-floor outlines are suppressed for parts (`isPart` branch in `buildings.ts`) — striping a 64 m minaret with horizontal lines reads as Stripe tape.
2. **P2 — parent-coverage suppression.** Build a parent-bbox index, then for each parent run a bbox pre-filter and a point-in-polygon test against every part centroid. Marked parents are dropped from the output. O(B + P × log B), no spatial library.
3. **P3 — roof caps.** A small `buildRoofCap` helper picks 4 / 16-sided `ConeGeometry` for pyramidal / conical, and a top hemisphere `SphereGeometry` for dome / onion. Cap height resolved up-front via `resolveCapHeight` so the wall section equals `totalH − capH` — OSM's `height` includes the roof.

The fourth change is correctness, not feature scope: OSM's Simple-3D-Buildings spec says `height` is the absolute top above ground and `min_height` is the bottom. A part with `min_height=22, height=43` is 21 m tall (not 43 m). The original implementation passed the raw `height` through, so stacked parts (drum + dome on top) rendered as `min_height + height` tall — visible immediately on Sultanahmet because the great dome sat 22 m higher than the 64 m minarets. Fixing this at the import boundary keeps `Building.height` semantics consistent across OSM, Draw tool, and any future GIS source.

**Alternatives considered:**
- *Skip part rendering, fix only the fallback heights.* Would close the height-uniformity complaint but leave the silhouette gap — minarets, drums, and side domes are part-only data.
- *Push absolute-elevation semantics into the renderer.* Would propagate OSM convention into the Draw tool and any non-OSM source. Boundary conversion keeps `buildings.ts` agnostic.
- *Drop parts whose `min_height ≥ height` (broken edits).* Silently clamping to a minimum extrusion (0.1 m) renders something close to flat instead of leaving a visible gap in a mosque silhouette.
- *Library-driven part assembly (OSM2World, kendzi3d).* ~30 lines for parent-coverage detection beats a multi-hundred-KB dependency.
- *Inner-ring (courtyard) holes via `Shape.holes`.* Worth doing later for accurate footprints; the user's blocker was missing volumes, not missing holes.

**Status:** Accepted. 2026-04-25. Implementation tracked as GitHub issue #24.

---

## ADR-016 — Scale-aware fog and camera far plane on import

**Decision:** When an import effect resolves, scale `THREE.Fog` near/far and `PerspectiveCamera.far` as a function of the imported bbox's longest dimension. Restore procedural defaults (150 / 300 / 500) on init cleanup.

**Why:** The fog/far constants in `TopoModel.tsx` (`Fog(150, 300)`, `camera.far = 500`) were tuned for the 100 × 100 m procedural world from Phase 1. Once ADR-012 made imports metric, `controlsRef.current.setDistLimits(20, longest * 4)` started letting the camera travel up to ~560 m on a 140 m bbox — past the fog start (150 m) and approaching the far plane (500 m). Result: distant volumes got fogged before the user finished orbiting. The bug was latent before ADR-015 because the original Sultanahmet slab was only 9.6 m tall and didn't pull the user that far back; once minarets reached 64 m and the dome assembly read as a real silhouette, orbits naturally went wider.

The chosen scaling: `fog.near = max(150, longest × 1.5)`, `fog.far = max(300, longest × 5)`, `camera.far = max(500, longest × 8)`. The `× 8` factor on the far plane keeps a comfortable margin past `setDistLimits`' max (`× 4`) plus the model's own diagonal. The `× 5` on fog far gives a soft horizon fade without touching the body of the model. At the procedural 100 × 100 world the floors stay at 150 / 300 / 500 — byte-identical to today.

**Alternatives considered:**
- *Per-frame fog tied to live camera distance.* More robust under wide range changes, but visually flickery on rapid pans / zooms.
- *Disable fog entirely on imports.* Loses the soft horizon depth cue that gives large bboxes spatial scale.
- *Move the constants to `theme.ts`.* The policy here is bbox-driven, not theme-driven — a theme constant would mislead.

**Status:** Accepted. 2026-04-25.

---

## ADR-017 — Measure tool: 3D slant distance, click-twice, top-centre readout

**Decision:** Add a Measure tool to the toolbar that mirrors the click-twice rhythm of Draw. Click a starting point on terrain or a building, click an ending point, see the distance displayed as `4,23 m` (comma decimal, two decimals = cm precision). The tool stays active after each commit so consecutive measurements need no toolbar return; the next click on terrain restarts a fresh pair. Esc exits.

The distance is **3D Euclidean (slant)**, computed from the full `[x, y, z]` of each raycast hit — not 2D plan-XZ. Both points are picked off real surfaces (`raycaster.intersectObjects([terrainMesh, buildingsGroup], true)`), so Y comes free from the hit. Slant is the truthful answer to "what did the user click", and it reads identically to plan distance for nearly-horizontal pairs (most pairs at city-block scale). On hilly terrain or building-roof picks the difference becomes meaningful and slant is the right answer.

The tool slots cleanly into the existing tool architecture from ADR-009: a third value in the `EditMode` union, three new actions (`enterMeasureMode` / `cancelMeasure` / `addMeasurePoint`) on the reducer, a third branch in `useSceneInteraction.ts`, and a new top-centre `MeasureHint` overlay mirroring `DrawHint`. The line + endpoint markers live in a dedicated `THREE.Group` referenced by `measureGroupRef` (separate from `previewLineRef` so Draw and Measure can never collide). Overlay rendering is **state-driven**: the effect mirrors `state.measurePoints` to the scene so a click-without-mouse-move still produces an overlay, with mousemove overlaying live cursor preview while one point is placed.

Also moved the toolbar from `top-4 left-4` to `bottom-4 left-1/2 -translate-x-1/2` so it doesn't visually overlap the top-centre `MeasureHint` (and `DrawHint`). Top of viewport is now reserved for transient context (mode hints, compass), bottom centre for persistent controls — matches the muscle memory of architectural tools (Sketch, AutoCAD, Figma) where the primary toolbar lives along the bottom.

**Why:** Architecture students using Maquett need a spatial readout — between buildings, across courtyards, ground-to-rooftop. World units are already metric (1 unit = 1 m, ADR-012), so the distance math is trivial; the work is the click-routing, overlay lifecycle, and a hint vocabulary that follows the existing pattern. Picking off both terrain and buildings was a deliberate widening past `pickGroundPoint`'s terrain-only scope: the most useful measurements (rooftop spans, corner-to-corner, ground-to-roof) are the ones a terrain-only picker would block.

The "tool stays active, next click restarts" pattern matches how architectural CAD measure tools (AutoCAD, Rhino, Sketch) work — Draw exits to idle after one rectangle because you usually want to pick a different tool; Measure is a repeat-friendly survey activity, exiting after every commit would compound clicks for no benefit.

**Alternatives considered:**
- *2D plan-XZ distance only.* Simpler in one sense (no Y) but ignores the very signal the user clicked when picking a roof or hilly terrain point. Rejected as the default; a plan-distance toggle is a one-line follow-up if anyone asks.
- *Floating midpoint label in the scene* instead of a top-centre hint. Reads better visually, but requires per-frame projection from world to screen, plus a DOM positional update. Logged as the obvious follow-up; out of scope for the MVP.
- *Multi-segment / polyline chain measurement* (CAD-style). Worth doing later; click-twice covers the 95 % case for now.
- *Snap to building corners / edges.* Would meaningfully improve precision for architectural use; needs an edge index on the building geometry. Deferred.
- *Imperial unit toggle.* Comma-decimal-metres only for v1; add when a user asks.
- *Reuse `pickGroundPoint` (terrain-only).* Would block the most useful measurements (rooftop, corner) — a strict regression vs. user expectations.
- *Reuse `previewLineRef` for the measure overlay.* A single ref would prevent simultaneous Draw + Measure overlays, but they're already mutually exclusive by mode, so the only "saving" would be one fewer ref. The mental separation is worth keeping — the disposal lifecycle is clearer when each tool owns its own group.

**Status:** Accepted. 2026-04-25. Implementation tracked as GitHub issue #25.

---

## ADR-018 — Phase 2 prep cleanup (Tailwind v4 idioms + theme token consolidation)

**Decision:** Bundle five small Phase-2-prep cleanups into one change:

1. Delete `engineering/tailwind.config.ts`. Tailwind v4's `@tailwindcss/vite` Oxide scanner auto-detects sources; the `content` array is a v3 concept v4 silently ignores. Plugins move to `@plugin "..."` directives in CSS.
2. Remove `--color-warm-soft: rgba(212, 165, 116, 0.1)` from `@theme`. In Tailwind v4, opacity modifiers (`bg-x/N`) wrap the token via `color-mix(..., transparent)`; an `rgba()` token double-applies alpha and produces wrong results under `bg-warm-soft/N`. Replace `bg-warm-soft` with `bg-warm/10` at all four call sites: `ui/widgets/Toggle.tsx`, `ui/Toolbar.tsx`, and three uses in `ui/MapPicker.tsx` (the last file was added by PR #18 after issue #11 was filed and inherited the bug).
3. Add `--color-surface-raised: #2a2a38` to `@theme` (between `--color-panel` and `--color-stroke`). No call sites yet — reserved for Phase 2 property panels, tool palettes, floating inspectors. Without a dedicated token, ad-hoc `bg-black/10` modifiers will diverge from the token system as Phase 2 lands.
4. Adopt `clsx` for conditional className composition. The `ToolbarButton` className was already 6 conditional fragments concatenated via template literal interpolation; Phase 2 hover / focus-visible / active states would push it past readable. Refactor `ToolbarButton` (`ui/Toolbar.tsx`) and the four `${SECTION_LABEL} mb-N` template-literal usages in `ui/SceneControls.tsx`.
5. Drive `LEGEND_ITEMS` colors in `ui/SceneControls.tsx` from `theme.ts` constants instead of hardcoded hex strings. Add `themeHex(hex: number): string` helper to `theme.ts` that converts Three.js hex integers (`0xf5f2ed`) to CSS strings (`"#f5f2ed"`). The 5th legend entry (`var(--color-warm)`) was already correct.

**Why:** Each is small in isolation, but compounds as Phase 2 UI lands. Hover / focus / active states multiply the conditional-class problem; per-building color painting will require the legend to be dynamic; a third panel-surface token avoids ad-hoc `bg-black/10` spelunking. Doing this prep before Phase 2 features arrive is far cheaper than mid-feature.

**Alternatives considered:**
- *Five separate PRs.* Three of the five issues (#11, #13, #14) all touch `Toolbar.tsx` or `SceneControls.tsx`; splitting would force three back-to-back PRs against the same 30-line region, each rebasing on the last — pure churn for no reviewer benefit. The five issues are conceptually one decision ("clean up the v4 migration debt before Phase 2 starts").
- *Keep `tailwind.config.ts` as a stub with a comment.* Considered; deletion is cleaner. Anyone landing here later via grep finds the new ADR; a stub file invites the wrong mental model that v4 reads JS configs.
- *Update ADR-010's prose to reflect the deletion.* Considered; rejected on immutability grounds. ADR-018 explicitly carries the supersession note for ADR-010's `tailwind.config.ts` reference and `--color-warm-soft` mention.
- *Inline `themeHex` at each LEGEND_ITEMS site* instead of exporting a helper. Considered; helper wins on intent — six characters at the call site (`themeHex(theme.x)`) is more readable than `"#" + theme.x.toString(16).padStart(6, "0")` repeated four times, and a future scene-color export will likely want the same conversion.

**Status:** Accepted. 2026-04-25. Closes GitHub issues #10, #11, #12, #13, #14. Supersedes ADR-010's `tailwind.config.ts` reference and `--color-warm-soft` token.

---

## ADR-019 — Adopt the Maquett Editor design as Phase 3 production shell, with stubs for unbuilt features

> **Superseded in part by [ADR-053](#adr-053) (2026-05-22):** the stub-everything strategy this ADR established was reversed — the six dead rail tools (Extrude / Reshape / Roof / Paint / Terrain / Annotate), the 2D Plan placeholder, and every no-op control were removed, and the `design/handoff/editorPrototype/` hand-off folder was deleted. The shell structure this ADR introduced (workspace tabs, icon rail, contextual right panel, the surviving design tokens) remains.

**Decision:** Phase 3 restructures the editor UI to match the prototype delivered in `design/handoff/editorPrototype/project/` (top chrome with three workspace tabs, left icon rail with 9 tools, contextual right panel, status bar, viewport overlays, bottom hint). The phase wires only the **already-working** features through the new shell; every other control the design exposes renders visibly but is a no-op until the underlying feature lands in a later phase.

The full reality matrix and step plan live in `engineering/docs/PHASE_3/SPEC.md`. Headline grouping:

- **Real (rewired):** select / deselect / delete / draw rectangle / measure / import / sun / Buildings + Roads + Contours visibility / floor-count edit.
- **Real (new but in-stack):** PERSP / ORTHO camera swap, view presets (ISO / TOP / F / S), Frame-all, contextual hint per tool, status-bar readouts, name + floor-count edit on selected building (two new reducer actions: `renameBuilding`, `setBuildingFloors`).
- **Stub:** Undo / Redo, project picker, autosave indicator, every rail tool other than Draw + Measure (Extrude / Reshape / Roof / Paint / Terrain / Annotate / Section), polygon footprint, lock toggles, Trees / Annotations / Sections / Terrain layer rows, ground-grid + shadows env toggles, Selection panel roof / material / façade / duplicate controls, every Preferences input, 2D Plan workspace (placeholder), Export workspace (placeholder).

**Why:** Three reasons.

1. *Visual end state first, feature work second.* The user wants to inspect the production shell before sinking effort into the heavy editing infrastructure (CSG / face editing / editable heightmap / polygon footprints) the design implies. Stubbing lets the shell ship in one focused phase and exposes which features are unbuilt by their inertness, not by absence.
2. *De-risk the chrome.* The shell change is large — workspace tabs, contextual right panel routing, line-icon set, viewport overlays, top + bottom chrome. Doing it as one redesign phase, separate from any feature behavior change, keeps each PR's blast radius bounded and the verification flow concrete (the Phase 3 spec lists 14 numbered steps).
3. *Pick feature investment after the shell is real.* Once Phase 3 ships, the next question becomes "which stub do we replace first?" — informed by what the new chrome surfaces (e.g. seeing the empty Export workspace daily creates concrete pressure for the export pipeline). Phase 4+ candidates and their feasibility grades are catalogued in `design/handoff/editorPrototype/FEATURE_AUDIT.md` §8.

**Alternatives considered:**

- *Build features alongside the redesign.* Considered; rejected. Each unbuilt feature on the rail (Extrude, Reshape, Terrain sculpt, Roof generators, per-face Paint) is its own multi-week subsystem. Bundling any one of them with the chrome rewrite blows up scope and review surface; bundling several is unworkable.
- *Hide unbuilt features instead of stubbing.* Considered; rejected. Hiding loses the "visual end state" property the user asked for and means the rail / panels shift shape between Phase 3 and each follow-on phase. Stubbing keeps geometry stable so layout regressions in Phase 4+ are obvious.
- *Stub in a feature-flag-gated branch alongside the existing chrome.* Considered; rejected as overkill. The prototype design is the design; a kill-switch back to the old chrome doesn't earn its weight. Steps 1–10 of the Phase 3 plan are non-breaking additions (new files that nothing in `App.tsx` imports yet); Step 11 is the cutover; Step 12 deletes the obsolete files.
- *Redesign only the right panel first, defer top chrome + status bar + workspace tabs.* Considered; rejected. The workspace-tab routing structurally rearranges `App.tsx` — doing it once is cleaner than two passes. The stub-heavy 2D / Export workspace placeholders cost ~30 lines each.
- *Bundle one easy real feature (Section cut or glTF export) into Phase 3.* Considered; rejected. Both are B-grade per `FEATURE_AUDIT.md` §8 and would each be ~3 extra steps of pure-stack work. But each doubles the review surface of the chrome PR and weakens the verification story ("did the new shell work?" becomes "did the new shell + the new feature work?"). Phase 4 is right behind Phase 3 with Export as the first candidate, so the schedule cost of deferring is weeks, not months.

**Implications:**

- New directory structure under `src/ui/` (`shell/`, `panels/`, `icons/`, `workspaces/`) plus `src/ui/toolMode.ts` for the active-tool UI state. `src/ui/widgets/` (Slider + Toggle) is preserved.
- `engineering/src/index.css` `@theme` block gains six tokens the prototype uses but engineering doesn't have yet: `--color-panel-2`, `--color-stroke-soft`, `--color-dim-2`, `--color-warm-soft`, `--color-warm-edge`, `--color-danger`. Spec Step 0.5.
- `useEditState` reducer gains two actions (`renameBuilding`, `setBuildingFloors`); `Building` gains an optional `name?: string`. No other reducer surface changes.
- `cameraControls.ts` gains `setProjection(kind)` and `animateToView(view)` to back the viewport-overlay buttons. The projection swap widens camera ref types from `THREE.PerspectiveCamera` to a `PerspectiveCamera | OrthographicCamera` union across `cameraControls.ts`, `TopoModel.tsx`, `useSceneInteraction.ts`, and the three raycast helpers (`pickBuildingId` / `pickGroundPoint` / `pickPoint3D`). Spec Step 9 enumerates the file list.
- `Toolbar.tsx`, `SceneControls.tsx`, `DrawHint.tsx`, `MeasureHint.tsx` are deleted at Step 12 once their behavior has fully migrated.
- Activating a tool other than Draw or Measure sets UI state but does NOT enter an edit mode; the underlying `EditMode` reducer stays in `idle` and the scene continues to act like Select. This adapter rule is the single most important contract of the phase — see `toolMode.ts`. Help is the explicit exception that doesn't clear the current selection; every other stub tool dispatches `deselect` on activation. Re-clicking the active tool deactivates it.

**Review notes (2026-04-26, post-staging):**

A pre-implementation review of this ADR + the staged spec surfaced seven gaps that were folded back into `engineering/docs/PHASE_3/SPEC.md` and `ROADMAP.md` before Phase 3 began:

1. **Missing CSS tokens** — six prototype tokens weren't in engineering's `@theme` block. Added as Step 0.5.
2. **Step 9 underestimated** — the camera-projection swap widens types across six files, not just `cameraControls.ts`. Spec Step 9 now lists each file and recommends a type-only spike before building the UI.
3. **Cutover framing** — the original "non-breaking through Step 11" line implied a gradual transition; in fact Steps 1–10 are silent additions and Step 11 is a single big-bang cutover. Reworded to make this explicit.
4. **Adapter rule edges** — Step 4 didn't address the tool-toggle behavior, the Help exception, or the two-state-system split (`tool` is React state, `selectedId`/`mode` are reducer state). Now spelled out in the adapter rule table.
5. **fps source contradiction** — Step 3 said "useFps via RAF" while Risks said "reuse TopoModel's RAF, don't add a second one". Risks-side won; Step 3 now specifies a callback from TopoModel into StatusBar.
6. **Hotkey ambiguity** — Step 5 listed letter hotkeys without saying whether they're bound. They're display-only; actual key bindings ship with their respective tool implementations in Phase 4+.
7. **Order tweak** — added a note in Risks that Step 9 (camera swap, highest-risk) and Step 8 (tool panels, highest-volume) can be swapped to front-load risk. Either order is defensible; choice is documented in the implementer's first PR.

**Status:** Accepted (with revisions above). 2026-04-26. Detailed plan in `engineering/docs/PHASE_3/SPEC.md`; sequenced step list in `ROADMAP.md`.

---

## ADR-020 — Park polygon draping over rolling terrain (grid rasterization)

**Decision:** Park / forest landscape polygons drape over the imported terrain instead of sitting on a single flat slab. Rasterize each polygon against a global `PARK_GRID_M = 8` lattice; for each grid cell, clip the polygon by the cell with Sutherland–Hodgman, fan-triangulate the clipped sub-polygon, and sample `getHeight(x, z)` per vertex. Park triangles whose all three vertices fall inside a registered water ring are dropped — the park slab gets water-shaped holes so the underlying water mesh shows through. `polygonOffset: -1, -1` on `parkMat` resolves the depth-test tie at slope seams and the shoreline strip. Water keeps the centroid-snap path because a constant-elevation water surface is physically correct.

**Why:** `buildLandscapeGroup` rendered every park as a flat `ShapeGeometry` slab anchored at one elevation (the polygon centroid sampled via `getHeight`). On flat sites this looked correct; on imported real terrain it was systematic — big parks visibly floated above low spots and sank below hills. Issue #98.

Earcut on the whole polygon plus interior Steiner points was tried first and failed: earcut produces a fan radiating from one ring vertex, and once per-vertex heights kick in, every triangle gets its own face normal and the fan reads as radial creases across the park surface. Splitting existing earcut triangles 1→3 around Steiner points inherits the fan topology and doesn't fix it. Grid rasterization has no fan apex — interior cells are 2-triangle squares with corners on a global lattice, so adjacent cells share corners and the surface looks like a heightmap. Boundary cells inherit a tiny localized fan (≤ 6 triangles inside an 8 m cell), too small to read as a crease at world scale.

The water-rings subtraction on park triangles handles a separate OSM artifact: large parks (Central Park) are tagged as multipolygon relations with the lake/reservoir as an **inner** ring, but `relationOuterRings` only takes outer members. Without subtraction, the park polygon overlapped the reservoir entirely and park's per-vertex draping won the depth tie almost everywhere. The all-three-vertices-inside test keeps boundary triangles (the shoreline strip) so terrain doesn't peek through at the sawtooth fringe between green and blue.

A first sub-attempt to fix terrain peeking through water mid-basin was to **lift** the water surface to `max(getHeight)` over a 17×17 interior grid + perimeter, plus a small `WATER_EPSILON`. It worked but felt like a hack — water sat visibly higher than its source elevation grid in steep basins. Replaced by the carving approach in ADR-021.

**Alternatives considered:**
- *Earcut + Steiner points.* See above — inherits fan apex, visible creases.
- *Drop park triangles by centroid-in-water-ring.* The boundary triangles whose centroid sits inside water but whose corners straddle the shore would be dropped, exposing terrain underneath — a sawtooth fringe. The all-three-vertices test keeps the shore strip covered.
- *Lift water surface (the early hack)*. Visually OK but breaks the "water is at sea level" property and produces wrong contour-line topology near the basin. See ADR-021 for the replacement.

**Status:** Accepted. 2026-04-29. Implementation tracked as GitHub issue #98 (commit 86dfb36, then continued on `fix/landscapeTerrainConformance`).

---

## ADR-021 — Volumetric terrain mesh + water-polygon basin carving

**Decision:** Two coupled changes to `terrain.ts`. First, `buildTerrainMesh` emits a **closed solid** instead of a paper-thin sheet: heightmap top (N×N) + four vertical walls (2N each) + flat base (4 corners at `minH − baseDepth`). Wall top edges copy Y from the heightmap top edge directly (not re-sampled) so the seam is zero-gap. Per-wall winding flipped per face direction so all face normals point outward. `baseDepth = clamp(0.5 × (maxH − minH), 2 m, longest × 0.05)` — the cap prevents a ~150 m base on a dramatic 1300 m bbox; the floor handles flat-elevation procedural mode. Indices are `Uint32Array` (vertex count exceeds Uint16 on large bboxes).

Second, water polygons carve a basin into the terrain. New module-level `activeWaterCarvings` registry (mirrors the existing `activeGetHeight` / `activeTerrainW` pattern), populated by `setWaterCarvings(carvings)` before `buildTerrainMesh` runs. New internal `getCarvedHeight(x, z)` runs an AABB pre-filter then ray-cast point-in-polygon; returns `surfaceY − WATER_DEPTH` (1.5 m) inside any registered ring, else `activeGetHeight(x, z)`. `buildTerrainMesh` and `generateContourSegmentsRect` switched from `getHeight` to `getCarvedHeight`, so terrain mesh + contour lines both follow the basin. `landscape.ts`'s `prepareWaterCarvings` produces the registry input — clips water rings to the bbox and computes per-polygon `surfaceY` as the min of `getHeight` over a 17×17 interior grid (perimeter mean fallback for very narrow rings).

**Why:**
- *Volumetric block.* User reported imported terrain reading as a paper-thin sheet — buildings and trees apparently suspended at the bbox edge with nothing below them. Architectural-massing convention is a 3D-printed-style block. Closed solid is the smallest visual change that lands the convention. Tying wall top Y to the heightmap top edge directly (not re-sampling via `getCarvedHeight`) is what keeps the seam tight when water is carved at the bbox edge — re-sampling would dip the wall top into the basin and leave a visible seam.
- *Basin carving.* The earlier "lift water to local terrain max" hack from ADR-020 was visually wrong in steep basins. The fix is to make the terrain physically dip below the water surface inside any water polygon — flat water slab sits at its true `surfaceY + WATER_EPSILON`, terrain mesh underneath is `WATER_DEPTH` lower, no overlap. The `min`-over-interior-grid surface-Y picks the un-carved low point of the polygon, ignoring bilinear creep toward the embankment that would push the surface artificially high.

**Alternatives considered:**
- *Re-sample `getCarvedHeight` for wall tops.* Would dip the wall top edge into any basin that touches the bbox, leaving a visible seam between wall and top. Copying Y from the heightmap row keeps the wall top welded to the rendered terrain edge.
- *Static `baseDepth`.* A constant "looks fine on Eminönü" depth becomes either tooling-tape on flat sites or a 100m crate on dramatic sites. The clamp is two cheap math operations and adapts.
- *`setWaterCarvings` as orchestrator-passed argument instead of module-level state.* Considered for cleanliness; rejected because `terrain.ts` already uses module-level mutable state for `activeGetHeight` / `activeTerrainW` / `activeTerrainH` — adding a fourth registry kept the pattern consistent. The single-instance caveat documented inline.
- *Per-vertex water draping (like parks).* Wrong physically — water surfaces are constant-elevation, not following terrain. A river that "ripples" over a hill reads as visibly broken.

**Status:** Accepted. 2026-04-30. Branch `fix/landscapeTerrainConformance`, follow-up to issue #98.

---

## ADR-022 — OSM road bbox clipping + mitered ribbon rendering

**Decision:** Two related changes. First, road polylines are clipped to the bbox AABB before reaching the renderer. New `clipSegmentToBbox` (Liang–Barsky) + `clipPolylineToBbox` in `osmImport.ts`; `osmFeaturesToRoadPaths` walks each way's projected polyline, splits it into sub-paths at each bbox crossing, and emits one `RoadPath` per inside-interval. Each sub-path preserves the parent OSM `class` for downstream width selection.

Second, road rendering switches from per-segment `BoxGeometry` to mitered ribbons merged into a single `BufferGeometry` / `Mesh`. New helpers in `roads.ts`: `dedupeCoords` (drop consecutive duplicate coords; zero-length segments would NaN the miter math via div-by-zero) and `computeMiterOffsets` (endpoint perpendicular at first/last vertex; angle-bisector miter at internal vertices, length `halfW / dot(miter, n_in)`, clamped to `4 × halfW`; near-180° hairpins fall back to the outgoing normal directly when the bisector is degenerate). Two-pass build: count vertices/triangles in pass 1, allocate `Float32Array(positions)` and `Uint32Array(indices)`, fill in pass 2. Triangle winding `(a, c, b) / (b, c, d)` produces +Y face normals (the first implementation used `(a, b, c) / (c, b, d)` which gave -Y normals — every road was back-facing and culled, so the layer panel showed N roads but the scene rendered nothing).

**Why:**
- *Clipping.* Once ADR-021's volumetric terrain block made the bbox edge a real, visible boundary, roads bleeding past the edge read as visibly broken. The procedural-mode infinite plane masked this for months. Liang-Barsky per segment with sub-path emission is the standard answer; mirrors the same algorithm used for landscape clipping.
- *Mitered ribbons.* Per-segment `BoxGeometry` rotated about Y produces end caps perpendicular to each segment's own direction. At every internal vertex of a polyline these caps don't tile — outer edge gets a triangular gap, inner edge gets an overlapping notch. Long curves following a riverbank rendered as a scalloped chain of straight boxes. Single-mesh mitered ribbons eliminate every internal joint within a single path; junctions between distinct paths still have caps (deferred — needs shared-coord detection across paths). Net draw-call reduction on a 1000-road import: ~10 k → 1.

The triangle winding bug deserves a learning-pattern note: it compiles cleanly, lints cleanly, passes existing unit tests (which exercise the math, not the render pipeline). The visible symptom is "layer count > 0, scene shows nothing" — i.e. silent culling. Re-deriving face normals via cross product on test segments in each cardinal direction is the cheapest insurance.

**Alternatives considered:**
- *Bevel join at sharp turns (>150°).* The miter clamp at `4 × halfW` is acceptable for OSM data; bevel is polish.
- *Junction filler at shared road endpoints.* Where two distinct ribbons meet at an intersection, perpendicular caps still produce small visual seams. Phase B; needs shared-coord detection across paths and union polygons per junction. Out of scope for this branch.
- *Variable width along a road* (turn-lane taper). Not in OSM data structure; defer.
- *One mesh per `RoadPath` instead of one merged mesh.* Roads have no per-segment metadata or raycast targeting, so merging breaks no consumer. The draw-call win is meaningful at city scale.

**Status:** Accepted. 2026-04-30. Branch `fix/landscapeTerrainConformance`, follow-up to issue #98.

---

## ADR-023 — Synthesise sea polygons from OSM `natural=coastline`

**Decision:** Add `way["natural"="coastline"]` to the Overpass query, then synthesise sea polygons from the returned coastline ways. New `synthesiseSeaPolygons(resp, proj)` helper in `osmImport.ts`:

1. Concatenate coastline ways into longer chains by shared end nodes (mirrors `assembleRings` but does NOT force-close — open chains stay open; most coastlines extend well past our bbox).
2. Project each open chain to world `(x, z)` and clip to `[0, W] × [0, H]` via the existing `clipPolylineToBbox` helper. Closed chains entirely inside the bbox (islands) are skipped in v1.
3. Walk each open clipped arc forward (in OSM node order) and traverse the bbox boundary CW between arcs. CW around the bbox keeps the bbox interior — i.e. the sea — on math-right; OSM's "land-on-left, sea-on-right" rule under the `+lat → +z` projection puts sea on math-right of the arc direction. Both contributions are consistent, so the closed walk produces a CW polygon.
4. Emit one `LandscapeArea { kind: "water" }` per disconnected sea region. The existing `prepareWaterCarvings` → `setWaterCarvings` → `buildFlatSlab` pipeline (ADR-021) handles them unchanged.

A code-review pass caught a critical bug in the bbox-corner emission step: corners were being pushed in source-array order `[(0,0), (0,H), (W,H), (W,0)]` instead of the geometric CW order from the arc's exit point. Multi-corner walks (typical: Bosphorus + Golden Horn wraps three corners) produced self-intersecting rings. Fixed by sorting candidates by wrap-adjusted CW distance before pushing.

**Why:** User imported Eminönü, Istanbul (peninsula at the Bosphorus / Golden Horn / Sea of Marmara confluence). Buildings, roads, terrain, contour lines, trees, parks all imported correctly — but the sea was rendered as ordinary terrain. Investigation: the Overpass query asked only for `natural=water` / `water=*` / `waterway=riverbank|dock`. **OSM does not model the open sea as a polygon.** Sea is the implicit right-hand side of `natural=coastline` ways. Tools that need a sea polygon synthesise it; the global "water-polygons" shapefile from osmdata.openstreetmap.de is a precomputed product, not raw OSM.

This is a coastal-cities blocker: same defect for any Istanbul, Lisbon, Rio, San Francisco, Sydney, etc. import. Synthesising at the import-data boundary keeps the rendering pipeline unchanged — sea polygons enter the same `LandscapeArea`-based flow as inland water.

**Alternatives considered:**
- *Use osmdata's precomputed water-polygons shapefile.* Adds a CDN/static-asset dependency, no incremental import-time benefit at city-bbox scale, and requires shapefile parsing. The synthesis algorithm is O(coastline-segments × bbox-perimeter); even on a multi-arc bbox like Eminönü it runs in milliseconds. Not worth the dependency.
- *Render a flat blue plane covering the entire bbox at sea level.* Simpler — no synthesis. Cons: terrain mesh already covers the bbox, so the plane would either fight the terrain mesh on z (visible flicker) or sit just above it and "flood" any low-elevation land near the coast. The carving system that makes terrain a basin under water doesn't apply since the plane covers everything. Rejected.
- *Closed-loop coastlines as island cutouts.* Subtracting an island's interior from the sea polygon (so an island within the bbox renders as land surrounded by water) requires inner-ring support in `LandscapeArea` + `THREE.Shape.holes` plumbing. Real benefit small for typical city-scale bboxes; punted.
- *Add a separate "Water" layer toggle to `DefaultPanel.tsx`.* Today water rides under "Trees & Greenery" because both live in `landscapeGroup`. Fine for v1; users want sea visible by default, not toggle-able.
- *Detect "bbox entirely in sea"* (no coastlines crossing). Would need a probe query for adjacent coastlines outside the bbox. Defer — architecture-student bbox of "open sea with no land" is not a real use case.

**Status:** Accepted. 2026-04-30. Branch `fix/landscapeTerrainConformance`. Follow-up to user-reported coastal-cities import gap.

---

## ADR-024 — Section cut tool via global `renderer.clippingPlanes`

**Decision:** Wire the Phase 3 stub `SectionPanel` to a real Three.js section cut. State (`{axis, position, angle, showHatch, hideBack}`) lives in `Workspace3D` next to `vis` / `sun`, not in the `useEditState` reducer. `TopoModel` gets the section state as a prop (gated on `tool === "section"` so deactivating the tool clears the cut) and translates it to a single shared `THREE.Plane` it mutates in place; the renderer's `clippingPlanes` array points at that plane while the cut is active. When `hideBack` is off, clipping is disabled and a translucent ghost-plane mesh visualises where the cut would land.

**Why:**
- `useEditState` holds modal editing state — buildings, selection, in-progress draw / measure points. Section is non-modal scene-appearance state (orbit / pan / select still work while a cut is active), and shoehorning it into the reducer would couple it to the `state.buildings` rebuild effect for no benefit. `vis` and `sun` already establish the precedent for "scene parameters live in `Workspace3D` and flow down to `TopoModel`."
- Three.js applies the renderer's `clippingPlanes` to every built-in material (MeshStandardMaterial, LineBasicMaterial, MeshBasicMaterial) without per-material opt-in — the `clipping` boolean is a `ShaderMaterial` concept, not on `Material`. Confirmed in the Three.js r184 source: `Material.js` initialises `clipShadows`, `clippingPlanes`, `clipIntersection` but not `clipping`. Setting the global array is therefore the smallest possible touch — buildings, terrain, contours, roads, parks, water, and trees all clip together with no scene-module changes.
- One shared `THREE.Plane` mutated in place across slider drags keeps the array reference stable; Three.js's `WebGLClipping` re-projects the plane every frame, so mutation is picked up without forcing a program recompile.

**Filled cuts via DoubleSide-by-default (no runtime flip).**
Every scene `MeshStandardMaterial` (in `materialCache.ts` and inline in `terrain.ts` / `roads.ts` / `landscape.ts`) is created `side: DoubleSide` and `shadowSide: BackSide`. Visually identical to FrontSide for normal viewing — the depth test discards the back face of any solid the camera sits outside of — but when the section plane clips geometry away, the now-exposed back-facing interior wall renders correctly instead of being culled. The explicit `shadowSide: BackSide` pin is critical: Three.js's default auto-resolution for DoubleSide materials is *DoubleSide* shadow (`shadowSideTable[DoubleSide] = DoubleSide` in `WebGLShadowMap.js`), which writes the lit front face's own depth into the shadow map. Front fragments then shadow-test against their own recorded depth, biases slip on grazing angles, and the result is a cardboard-stripe self-shadow across every front-lit surface. Two earlier iterations both produced this stripe pattern — one pinned `shadowSide: FrontSide` (records front face = same problem); the other left `shadowSide: null` (auto-resolves to DoubleSide = same problem). Pinning `BackSide` records the *far* side of solids, so front fragments are always closer than the recorded depth and pass the test cleanly.

The earlier iteration toggled `.side` at runtime when the user flipped "Show cut hatch" — that worked but caused a perceptual brightness shift (the cut suddenly exposing dim interior surfaces) and required re-applying after every building rebuild because `materialCache` disposes a cached material when its ref count hits 0. Setting `DoubleSide` at construction sidesteps both issues.

**Limitations / explicit follow-ups:**
- **"Show cut hatch" toggle has no current visual effect.** Held as a UI placeholder for a future SketchUp-style flat cap (computed cross-section polygon per solid, optional diagonal hatch fill, exportable as 2D polylines for DXF/DWG section export). Real implementation needs a half-edge mesh or a CSG library (`three-bvh-csg` etc.) — that's a separate spike. Greying out vs removing the toggle was considered; kept to match the design handoff and signal the planned feature.
- **Slider range fixed at 0–100 m.** Matches the procedural world's full extent (and the design stub's defaults). Imported scenes larger than 100 m clamp the slider; v2 should scale the range to `getTerrainBounds()` along the chosen axis.
- **No keyboard nudge / "S" hotkey.** Phase 3 left rail hotkeys display-only across all tools; section follows that.
- **Single-plane only.** Multi-plane intersections, per-element clipping ("buildings only"), and animated reveal are deferred.

**Alternatives considered:**
- *Section state in the reducer.* Forces every parameter change through `dispatch` and couples the buildings rebuild effect to section state via `state` dependency. Rejected — section never changes the editing model.
- *Per-material `clippingPlanes` + `localClippingEnabled`.* Identical visual result, more invasive: requires assigning the plane array onto every material across `materialCache` / `terrain` / `roads` / `landscape`. Rejected as gratuitous indirection.
- *Stencil-based cap rendering for v1.* Materially larger surface (a stencil pass per clipped solid), the visual win is "filled cap" vs the current "open interior", and the rest of the section tool reads correctly without it. Deferred.
- *Auto-position the slider to the bbox centre on tool activation.* Considered; rejected for v1 to keep state behaviour predictable. The user can drag once; the value persists across tool toggles.

**Status:** Accepted. 2026-05-02. Branch `feature/section-tool`. Issue [#104](https://github.com/USerdarER/maquett/issues/104).

---

## ADR-025 — Boot to import landing (replace procedural-mode entry)

**Decision:** App's cold-start screen is the existing full-screen `MapPicker`. The editor chrome and Three.js scene only mount once `state.importedScene` is non-null. No seed buildings, no procedural terrain / contours / roads on initial load. After a successful import the editor renders for the first time; re-import from the editor (TopChrome `IMPORT` button → modal `MapPicker`) keeps working unchanged.

**Why:** Maquett's product direction is "user starts by importing or uploading a real-world site" (see Phase 4+ candidates: image upload → terrain generation, sibling of map-selection). Auto-loading a fictional procedural model on every cold start conflicted with that story and made the entry point ambiguous. Phase 5 makes the import flow the entry flow, reusing the map-import UI shipped in Phase 2 with no new geometry pipeline.

**Alternatives considered:**
- *Keep procedural model as a "demo" entry alongside import.* Adds a fork in the entry-flow story that we'd later have to remove. No real product value beyond a one-time first-load demo.
- *Render an empty-scene editor with no model and require IMPORT click.* Same UX as today's landing minus the chrome. The full-screen MapPicker is more discoverable than a tiny header button, and it removes the question "what is the user supposed to do here."
- *Wait for upload → terrain generation to land first.* That work is months out; meanwhile every demo of the app starts on a fictional model. Decoupling unblocks the entry-flow rework now, and the upload variant slots in alongside the map variant when it ships.

**Consequences:**
- `seedBuildings()`, `SEED_FOOTPRINTS` (`scene/buildings.ts`), `generateRoadPaths()`, `PROCEDURAL_ROAD_WIDTH` (`scene/roads.ts`), and the `PROCEDURAL` fallbacks in `StatusBar.tsx` + `DefaultPanel.tsx` are deleted as dead code.
- `MapPicker` is now eager-imported (no longer `lazy` + `Suspense`) — first paint shows the picker rather than a black flash. Cold bundle grows by maplibre-gl's chunk (~273 KB gzipped, still split out by Vite). Acceptable tradeoff for first-impression UX; revisit if perf regresses.
- The procedural Three.js builders (`buildTerrainMesh`, `buildContourGroup`, `buildRoadGroup`) remain — they are now invoked exclusively from `TopoModel`'s imported-scene effect, which already had null-safe dispose logic for the empty-refs case on first import.
- `ImportedScene.bbox` becomes required (was `BBox | undefined` for the procedural-mode case). All construction sites already pass it.
- `useKeybindings` accepts an `enabled: boolean` parameter and is gated on `state.importedScene !== null` so Esc / Delete / D / M cannot silently mutate reducer mode while no scene is mounted.
- `MapPicker.onCancel` becomes optional. The Cancel button only renders when `onCancel` is provided — the landing call site omits it, the modal re-import call site keeps it.
- `MapPicker.isImporting` is a new optional prop. Disables the Import button and shows `IMPORTING…` while the pipeline runs. Used by the landing flow only; the modal re-import path closes the picker on confirm and lets TopChrome surface the progress label.
- Persistence is still in-memory; refresh returns to landing. Out of scope for this ADR.

**Supersedes:** the in-app entry-point aspect of ADR-004 (Phase 1's procedural terrain on cold load). The procedural rendering primitives themselves remain available for the imported-scene effect; this ADR only changes how the cold-start screen is constituted.

**Status:** Accepted. 2026-05-02. Branch `feat/import-first-entry`. Issue [#107](https://github.com/USerdarER/maquett/issues/107).

---

## ADR-026 — Raise `PARK_EPSILON` above road `RAISE` to fix footway-through-park overlap

**Decision:** Raise `PARK_EPSILON` in `landscape.ts` from `0.05 m` to `0.20 m`. `RAISE` in `roads.ts` is `0.15 m`; keeping `PARK_EPSILON > RAISE` guarantees park slabs always sit above road ribbons at every sample point where both use the same `getHeight` function.

**Why:** PR #99 removed `footway`, `path`, `cycleway`, and `pedestrian` from `EXCLUDED_HIGHWAY_TAGS` in `osmImport.ts` so those way classes now render as mitered ribbons at `getHeight(x, z) + 0.15 m`. Parks drape at `getHeight(x, z) + 0.05 m`. On any footway that crosses a mapped park — Central Park's bridle path network, Bois de Boulogne's allées, Maçka Parkı's paths — the ribbon geometry sits `0.10 m` above the park slab and is visible as a raised green ribbon cutting through the park surface. A code-review comment on PR #99 identified this defect (https://github.com/USerdarER/maquett/pull/99#issuecomment-4355789887).

**Alternatives considered:**

- *`polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1` on the road material (push roads into depth).* Polygon offset shifts only the depth-test result, not the actual vertex Y. The ribbon geometry would still physically pierce the park surface: the 3D cross-section through any ribbon-over-park tile shows the ribbon 10 cm above the slab, which is visible from typical bird's-eye viewing angles. Rejected because it treats the symptom in the depth buffer while the geometry defect remains.

- *Filter out foot-class ways inside park polygons at import time.* Correct in principle — footways that serve as park paths are redundant with the park draped surface. Rejected for v1 because it requires a point-in-polygon query per road segment against every park ring at import time (significant O(R × P) cost on dense urban bboxes); the visual defect it fixes is minor compared to the pipeline complexity it adds. Keep as a future follow-up.

- *Lower `RAISE` on foot-class ways only.* Would reduce the gap but not eliminate it, and adds a conditional to `widthFor`/ribbon-build logic for one number change. No advantage over raising `PARK_EPSILON`.

**Note on `0.20 m` choice:** `0.20 m > RAISE (0.15 m)` with a `0.05 m` buffer. Park vertices lie on an 8 m lattice while road vertices are at arbitrary OSM coords; between vertices both surfaces interpolate linearly over potentially curved terrain, so a buffer above `RAISE` by at least the expected bilinear discrepancy is prudent. At `PARK_GRID_M = 8 m` and terrain relief of ~12 m over a 100 m site, worst-case mid-cell bilinear error is ~0.05 m — the buffer matches.

**Status:** Accepted. 2026-05-03. Branch `fix/pr99-followup`. Closes review comment on PR #99. **Superseded by ADR-028 on 2026-05-04** — the parks-cover-footways behavior was reversed; roads of every class now render above parks.

---

## ADR-027 — Route SketchUp export through Collada (.dae)

**Decision:** Implement the Export workspace's "SketchUp" format card by emitting Collada 1.4.1 (`.dae`) via a hand-rolled XML writer. The format-card id stays `"skp"` (matches the design's BIM-group card and the user's mental model) but its extension badge reads `.dae` and the produced file is a Collada document.

**Why:** Maquett's primary user is the architecture student, and SketchUp is part of that toolchain. Phase 4 slice 1's OBJ writer doesn't help that user — SketchUp Free / Web doesn't import OBJ. Collada **is** imported natively by every SketchUp tier (Free, Web, Pro), so a single `.dae` file lands the model where students need it. Collada also opens cleanly in Blender, 3ds Max, Cinema 4D, Rhino — picking it satisfies SketchUp without narrowing reach.

A native `.skp` writer is out-of-stack: SketchUp's binary format is closed and the SDK is C++. `design/handoff/editorPrototype/FEATURE_AUDIT.md §5b` rates SKP as tier-D (out-of-stack) for this reason. Routing through Collada reclassifies it from tier-D to tier-B (pure JS / Three.js, in-stack).

The writer is hand-rolled rather than library-based for three reasons. First, the OBJ slice already established the precedent (`objMtlWriter.ts`). Second, Collada output for our four scene families (buildings / terrain / roads / trees) is structurally repetitive — three or four template strings cover most of it. Third, avoiding a runtime dep keeps `vendor` chunks where they are and gives full control over edge cases SketchUp's importer cares about (specifically: `<up_axis>` ordering, `<unit>` formatting, `<triangles>` input semantics).

**Alternatives considered:**

- *Native .skp via SketchUp SDK / server-side conversion.* Out-of-stack — requires a C++ SDK and a server. No realistic path to ship in a client-side editor without a backend. Deferred indefinitely; Collada is the pragmatic substitute.
- *Three.js's old `ColladaExporter`.* Removed from upstream around r129. Would require vendoring + adapting an unmaintained module. Picking up dead code with a mismatched style was less clean than a fresh hand-roll against the same Collada 1.4.1 spec the old exporter targeted.
- *Third-party JS library (e.g., `xml-js`, `colladajs`).* Adds a runtime dep for output that's structurally repetitive. The OBJ slice's `objMtlWriter.ts` precedent argues for keeping the writer in one file we control end-to-end. `colladajs` is unmaintained; `xml-js` would save XML escaping but no other meaningful bytes.
- *Adding a separate `"dae"` format card alongside `"skp"`.* Would expose Collada as a first-class format in the 3D Mesh group. Rejected because users searching the format list for "SketchUp" wouldn't immediately see it — the card label drives discoverability. The internal file extension (`.dae`) is shown on the card's badge, so the format truth isn't hidden either.

**SketchUp-specific structural choices (recorded for future maintainers):**

- Collada **1.4.1** rather than 1.5. SketchUp's importer was authored against 1.4.1 and is the most reliable target. Blender / 3ds Max / Cinema 4D all read 1.4.1 without issue.
- One `<node>` per top-level scene family (buildings / terrain / roads / landscape) under the export root, with one child `<node>` per `THREE.Mesh` inside. SketchUp's importer maps each node to a selectable group / component, so per-building selectability comes "for free" because the live scene already has one mesh per building.
- Phong with `<diffuse><color>`; no specular, no textures (scene has none). Mirrors `objMtlWriter.ts`'s "carry colour faithfully" strategy. SketchUp reads diffuse for its front-face material.
- Same Y→Z up rotation OBJ does, plus an explicit `<up_axis>Z_UP</up_axis>` declaration in `<asset>`. Models exported as both `.obj` and `.dae` line up in the same place.
- Same canonical theme-keyed material names (`maquett_building`, `maquett_terrain`, …) so cross-format consistency holds.

**Status:** Accepted. 2026-05-04. Phase 4 slice 2.

---

## ADR-028 — Roads always render above parks via depth-bias chain (supersedes ADR-026)

**Decision:** Roads of every class render in front of park slabs. Achieved with a four-level `polygonOffset` chain plus a small redundant geometric lift:

| Layer | `polygonOffsetFactor / Units` | Y lift above terrain |
|---|---|---|
| Roads | `-4, -4` | `RAISE = 0.25 m` |
| Water | `-2, -2` | `surfaceY + WATER_EPSILON` |
| Parks | `-1, -1` | `PARK_EPSILON = 0.20 m` |
| Terrain | none | `getCarvedHeight` |

Each level is biased decisively closer to the camera than the one below. Roads' `RAISE` was raised from `0.15 m` to `0.25 m` to also clear `PARK_EPSILON` geometrically, so the result holds even if a future change weakens the bias chain.

**Why:** ADR-026 made parks beat road ribbons at coplanar pixels by lifting `PARK_EPSILON` above `RAISE` *and* keeping a `-1, -1` polygonOffset on the park material. The user-facing effect was that any road segment overlapping a park polygon — including major roads at park edges, not just footways inside parks — became invisible when the Greenery layer was on. Symptom and repro recorded in issue [#129](https://github.com/USerdarER/maquett/issues/129).

User intent expressed on 2026-05-04: **all roads always visible**, including footways through parks. ADR-026's footway-covering rationale ("Central Park bridle paths shouldn't show as raised ribbons through grass") is explicitly reversed — surface paths through parks are now visible by design.

**Alternatives considered:**

- *Extrude roads into 3D ribbons (give them physical thickness).* Mechanically resolves the depth contest because road geometry would poke through park surfaces. Rejected: it produces vertical "curb" walls at every park-road boundary and turns footways inside parks into raised strips through grass — visually worse than the bug it fixes. Adds ~2× triangles for no other benefit.
- *Subtract road footprints from park polygons during meshing in `landscape.ts`.* Cleanest visual result and would even let roads keep their old flat-coplanar treatment. Rejected for now: requires per-vertex polygon clipping inside the existing draped-grid pipeline, materially more code than the bias chain. Worth revisiting if future tile-based rendering or shader work makes per-pass depth offset less reliable.
- *Use `mesh.renderOrder` instead of `polygonOffset`.* Setting `road.renderOrder = 2`, `park.renderOrder = 1` controls draw order but not the depth comparison itself. At true coplanar pixels the depth test still ties; the result depends on whether `depthWrite` is true for the earlier-drawn surface. Combining `renderOrder` with `depthWrite: false` on parks would also work, but loses correct depth interaction with anything else parks should still occlude (terrain on slopes). Bias chain handles every case with one knob.

**Consequences:**

- Footways, paths, and cycleways crossing parks are visible at every zoom level — design choice, reversing ADR-026.
- Water still wins at shorelines (water `-2` vs park `-1`), so coastal park-water boundary triangles don't expose terrain.
- Parks still win against terrain on slopes (park `-1` vs terrain `0`), preserving the Phase 2 slope behavior ADR-020 set up.
- Any new flat-on-terrain surface added later (e.g. a paved plaza or public-space layer) must pick a bias level that fits this chain or risk z-fighting. Document the chain as the single source of truth here, not in scattered comments.

**Status:** Accepted. 2026-05-04. Branch `fix/roads-visible-above-parks`. Closes [#129](https://github.com/USerdarER/maquett/issues/129).

---

## ADR-029 — Split OSM water polygons into "large" (carve terrain) vs "small" (flat slab + 1.5 m basin walls)

**Decision:** Water polygons are classified at OSM ingest via a new optional `subKind: "small" | "large"` discriminator on `LandscapeArea`. Hybrid classification (`osmImport.ts:pushLandscapeRing`):

- *Always small:* `leisure=swimming_pool`, `amenity=fountain`, `man_made=reflecting_pool`.
- *Otherwise:* small if `polygonAreaXZ(ring) < SMALL_WATER_AREA_M2` (500 m²), else large.

Three new tag pairs (way + relation) are added to the Overpass query so pools, fountains, and reflecting pools actually appear in the model.

| | Large water | Small water |
|---|---|---|
| Carves terrain via `setWaterCarvings` | yes | **no** |
| Slab Y | `surfaceY + WATER_EPSILON` (`surfaceY` = MIN of interior heightmap samples, before carving) | `computeSmallWaterSurfaceY(ring) + PARK_EPSILON + SMALL_WATER_LIFT (0.05 m) + WATER_EPSILON` (MAX of interior samples) |
| Side walls | none — basin geometry comes from the carving | **`SMALL_WATER_WALL_HEIGHT = 1.5 m`** terrain-coloured walls dropped per ring edge |
| Punches holes in overlapping park polygons | yes | yes (rule unchanged) |

`prepareWaterCarvings` skips `subKind === "small"`. `buildAreaSlabs` runs a third mesh loop that renders small water as a flat slab + a side-wall mesh; both go into the same `waterMeshes` list so the water layer toggle hides them together. `subKind === undefined` is treated as "large" so any persisted scenes pre-dating this field keep their original carved-basin behaviour.

The 1.5 m wall depth deliberately mirrors `WATER_DEPTH` in `terrain.ts` so small and large water read as the same basin depth even though small water doesn't actually carve the heightmap. Wall material reuses the terrain colour/roughness recipe so the rim looks like an excavated cut into the soil, not a separate floating object. Walls are emitted as one quad per ring edge with vertices not shared between neighbouring edges, so corners stay sharp under `computeVertexNormals`.

**Why:** ADR-021's water-polygon basin carving is correct for genuinely large water bodies (seas, oceans, rivers, large ponds) but wrong for pools, fountains, and reflecting pools — dropping the terrain 1.5 m underneath a swimming pool sitting on flat ground makes no physical sense and looks broken in cross-section. The same change had to also pull pools/fountains into the import (Overpass wasn't asking for them), and the user followed up with a second observation: the un-carved flat slab on its own read as a decal because there was no rim showing depth.

The MAX-over-interior-samples surface-Y plus the additional `PARK_EPSILON + SMALL_WATER_LIFT (0.05 m)` lift solves a separate sloped-site problem: park slabs at the same XZ are draped per-vertex over `getHeight + PARK_EPSILON`, so a small-water slab using the same min-of-samples elevation as large water would dip below greenery on slopes and z-fight with it. MAX guarantees clearance over the highest interior heightmap sample; the extra lift keeps the slab visibly above any park slab covering the same patch.

**Alternatives considered:**

- *Keep one global "carve terrain under any water polygon" rule (status quo before this ADR).* Rejected: a swimming pool or fountain doesn't have a real basin in the elevation grid; carving 1.5 m under it produces wrong section views and surprises the user the first time they import a hotel block.
- *Pure area threshold for classification (no tag-based whitelist).* Simpler. Rejected because OSM area tagging is unreliable for pools and fountains — a hotel courtyard pool can be larger than 500 m² but still wants the "small" treatment, and a small artificial pond can be sub-500 m² but legitimately wants carving. Tags carry the user-meaningful intent; area is the safety net for un-tagged polygons.
- *Pure tag-based classification.* Rejected for the symmetric reason: many OSM water polygons (small ponds, residential reflecting basins) carry only `natural=water` with no semantic sub-tag — area is what we have for those.
- *Render small water without walls, at terrain elevation.* Status of the first PR (`#133`) before the wall follow-up. Looks fine top-down but reads as a decal at architectural-massing camera angles, where rim depth is the cue that says "this is a built thing".
- *Extrude small water as a closed solid (`ExtrudeGeometry`).* Mechanically equivalent to slab + walls, but produces a single mesh with one material — losing the terrain-coloured walls / blue water-surface split that makes the basin read as excavated soil with water inside.
- *Carve a small basin (e.g. 0.3 m) under small water instead of zero carving.* Rejected: any carving still produces a wrong cross-section (terrain dipping under a pool that sits on flat ground), with no visible benefit over the wall-mesh approach. The wall mesh fakes the depth where it matters (oblique camera angles) and stays out of the heightmap where it would lie about the site.

**Consequences:**

- Pools, fountains, and reflecting pools appear in imported scenes for the first time and look like proper basins from any angle.
- Park polygons containing a pool/fountain still get a clean hole punched (the park-hole rule from ADR-020 was extended to derive water rings from `areas` directly, capturing both small and large water — bbox-clipping doesn't affect the vertex-inside-ring test).
- *Limitation, accepted:* `leisure=swimming_pool` polygons mapped over a `building=*` polygon (rooftop pools) plant the slab at ground elevation; the pipeline has no z-resolution for stacked features. Rare enough that the wrong rooftop-pool elevation is not worth the multi-feature stacking machinery yet.
- *Limitation, accepted:* the 500 m² threshold is a heuristic. Misclassifications can be tuned by editing `SMALL_WATER_AREA_M2` next to `MIN_LANDSCAPE_AREA` in `osmImport.ts`.
- Wall geometry's bottom is intentionally allowed to bury inside the terrain solid on flat ground — the visible basin lip is exactly the part of the wall that sits above surrounding ground, which is what reads as "depth" at a glance.

**Status:** Accepted. 2026-05-04. Two PRs:
- Split + small-slab loop: PR [#133](https://github.com/USerdarER/maquett/pull/133), commit `2dc7ac4`, closes [#132](https://github.com/USerdarER/maquett/issues/132).
- Side-wall addendum: PR [#135](https://github.com/USerdarER/maquett/pull/135), closes [#134](https://github.com/USerdarER/maquett/issues/134).

---

## ADR-030 — Treat water rings as authoritative geometry at carved-water shorelines

**Decision:** Stop reconstructing water-polygon boundaries through uniform grids. Both the contour generator and the park rasterizer now honour water rings directly:

- *Contours.* `generateContourSegmentsRect` ([terrain.ts](engineering/src/scene/terrain.ts)) tests each marching-squares cell against `activeWaterCarvings` via 4-corner `pointInRingXZ`. Cells fully inside any ring (basin floor) or straddling any ring (artificial cliff) are skipped. No new dependency.
- *Parks.* `buildDrapedPolygon` ([landscape.ts](engineering/src/scene/landscape.ts)) runs `polygonClipping.difference(cellPark, waterRing)` for every water ring whose AABB overlaps the cell, after the existing per-cell Sutherland–Hodgman clip and before fan-triangulation. The all-three-vertices-inside-water filter from ADR-020 is removed — geometry no longer crosses the shoreline, so the test is dead. Water ring AABBs are precomputed once at the `buildAreaSlabs` call site and reused across all parks × all 8 m grid cells. Adds `polygon-clipping@^0.15.7` (~36 KB MIT) as a runtime dependency because Sutherland–Hodgman is convex-only and can't subtract a concave water ring from a concave park ring.

**Why:** At large water polygons (Central Park reservoir / lake at the user's reproduction) two artifacts surfaced:

1. Contour lines drifted away from the carved cliff in a parallel staircase along the shore. Cause: `buildTerrainMesh` ([terrain.ts:189](engineering/src/scene/terrain.ts)) uses ~`longest × 2` segments while `buildContourGroup` uses ~`longest × 1.5` — same `getCarvedHeight` step function, different cell sizes, so each sampler reconstructs the cliff at a different XZ. The contour generator also emitted useless flat-floor lines along the carved basin and spurious cliff lines that don't correspond to real isolines.
2. Park polygons emitted ~8 m green triangle fringes overshooting into the water. Cause: ADR-020's all-three-inside-water rule deliberately keeps any triangle with one vertex on land — a workaround for the symmetric "centroid-in-water" rule, which left a sawtooth gap of exposed terrain. Both keep/drop rules are wrong because the underlying problem isn't *which triangles to drop*, it's that triangles cross the shoreline at all.

Both stem from the same root: water rings are authoritative geometry, but uniform-grid samplers reconstruct them as a step function and disagree on where the boundary lands. Honouring the ring directly fixes both, and eliminates the sawtooth-vs-fringe trade-off ADR-020 was navigating between.

Scope-limited to contours and parks — the terrain mesh itself still uses the uniform grid. Its carved basin wall is now the only remaining staircase, but it isn't *misaligned* with anything once contours and parks honour the ring. CDT meshing of the terrain itself is the right long-term answer for true geometric accuracy and is left as a follow-up.

**Alternatives considered:**

- *Match contour and terrain-mesh resolutions.* One-line change. Aligns the staircases but doesn't kill the spurious cliff lines or the basin-floor lines, and doesn't help parks at all. Rejected as half-measure.
- *Per-triangle Sutherland–Hodgman of park triangles against the water ring.* Avoids the new dependency. Rejected: water rings are concave (Central Park reservoir), Sutherland–Hodgman requires a convex clipper, and reversing the roles (clip the cell against the water ring) doesn't generalise to ring-vs-ring subtraction. Doing it correctly requires a real polygon-Boolean library anyway.
- *Constrained Delaunay Triangulation (CDT) of the whole terrain mesh + parks + contours.* The geometrically correct fix — terrain triangles end exactly at the ring, parks share the same shoreline vertices, contours flow to the ring on the carved mesh. Rejected for this PR: significant refactor (rewrites every uniform-grid loop in `terrain.ts` and `landscape.ts`, requires choosing a CDT library, changes the predictable per-bbox vertex count the current code relies on for GPU sizing). Worth doing as a separate effort once exports (DAE / STL / OBJ — ADR-027 / Phase 4 slice 2) and the upcoming terrain-edit feature would benefit from clean shoreline geometry.
- *Keep small water in the carving registry.* Rejected: small water doesn't carve terrain, so contour cells under it follow the natural ground — there is no cliff to misrepresent. The contour fix only needs the large-water carving registry. Park subtraction does need both lists, and `buildAreaSlabs` already gathers them from `areas` directly (the rule from ADR-029).

**Consequences:**

- Contour lines stop cleanly at the lake edge with a small gap (one cell wide) instead of a parallel staircase that drifts off the cliff. Spurious basin-floor and cliff contours are gone.
- Park polygons end exactly at the OSM water ring with no fringe and no sawtooth. The numeric error is ≤ 1 mm (the existing vertex-dedup precision in `buildDrapedPolygon`).
- ADR-020's all-three-vertices-inside-water rule is superseded — the trade-off it was navigating (fringe vs. sawtooth gap) no longer exists because triangles can't cross the shoreline.
- New runtime dependency `polygon-clipping`. Rolled into the production bundle; tested via two new vitest specs (`terrain.contour.test.ts`, `landscape.test.ts`) covering the cell-rejection and the park-vs-water clipping invariants.
- Park-triangle count near shorelines increases modestly (the per-cell clip now produces multiple pieces where the ring snakes through). Parks far from water are unaffected — the AABB pre-filter early-outs.
- *Limitation, accepted:* CDT-grade accuracy at the terrain mesh itself is deferred. Visible as a uniform-grid staircase on the carved basin wall, but no longer misaligned with overlying contours or parks.
- *Limitation, accepted:* the per-cell `polygon-clipping.difference` produces a MultiPolygon whose holes (entire water polygons fitting inside a single 8 m cell) are dropped. Vanishingly rare in OSM data.

**Status:** Accepted. 2026-05-05. Branch `fix/contour-park-shoreline-alignment`. Closes [#136](https://github.com/USerdarER/maquett/issues/136).

---

## ADR-031 — Constrained Delaunay Triangulation for terrain mesh, contours, and water slabs

**Decision:** Replace the uniform-grid PlaneGeometry-style terrain mesh and the marching-squares contour generator with a single Constrained Delaunay Triangulation. Water carving rings are inserted as constraint edges, so the shoreline appears as exact triangle edges. Contours run on the same triangulation via marching triangles; water slabs triangulate via the same library.

- *Pure data layer.* New module [`terrainMesh.ts`](engineering/src/scene/terrainMesh.ts) builds the CDT from a PSLG (perimeter sample points + carving rings + interior grid points), runs `clean-pslg` to repair real-world OSM messiness (duplicate vertices, T-junctions, self-intersections), then `cdt2d(..., {exterior:false})` to drop triangles outside the perimeter and inside any carving in one step (parity rule).
- *Three.js wrapper.* [`buildTerrainMesh`](engineering/src/scene/terrain.ts) becomes a thin shell around `buildTerrainCdt` — it dumps CDT vertices/triangles into a BufferGeometry top, walks the per-side `perimeterIndices` arrays to quad-strip the four side walls (top Y copied from the matching CDT vertex so the seam is crack-free), and emits a 4-corner base. The CDT mesh is cached in `activeTerrainCdt` so contours read the exact same triangulation.
- *Contours.* [`buildContourGroup`](engineering/src/scene/terrain.ts) now runs marching triangles on the cached CDT — for each triangle, find the two edges crossed by each contour level and emit one segment. No `pointInRingXZ` filtering needed: triangles physically cannot straddle a constraint edge, so contours never cross a shoreline. The bbox-scaled `lift` heuristic is gone — contour endpoints lie exactly on the terrain mesh, so a fixed 0.05 m offset suffices.
- *Water slabs.* [`buildFlatSlab`](engineering/src/scene/landscape.ts) switches from `THREE.ShapeGeometry` to `cdt2d`. Vertex Y is baked at construction so there's no per-frame `position.y` translation.
- *Cell-size heuristic.* The prior `segs = min(2·RES, max(RES, 2·longest))` was tuned for free PlaneGeometry index-buffer setup. Under O(N log N) CDT, sampling a small bbox at 0.5 m cells (40 k+ grid points on 100×100) makes import slow without visible quality gain. Replaced with `cellSize = max(longest / TERRAIN_RES, 4)` — a 4 m floor that keeps small-bbox import fast and lets large bboxes scale to ~7-8 m cells naturally.

Two runtime deps added: `cdt2d@^1.0.0` (~30 KB MIT — the triangulator) and `clean-pslg@^1.1.2` (~20 KB MIT — PSLG sanitiser cdt2d's README explicitly recommends for real-world data). Plus `buffer@^6.0.3` (~10 KB) as a transitive browser polyfill: `clean-pslg → box-intersect → typedarray-pool → require('buffer')`. Without it, Vite externalises `buffer` and `pool.free()` throws on first use in the browser. The bundle grows by ~27 KB minified — acceptable.

ADR-031 supersedes ADR-030's contour cell-skip filter and most of its rationale. The polygon-Boolean park subtraction (the other half of ADR-030) is kept for now — see Out-of-scope below.

**Why:** ADR-030 fixed the *visible* artefacts (drifting contours, park fringes overshooting water) by *filtering* uniform-grid samplers. The underlying problem was that each sampler reconstructed the carving step function on its own grid, producing different staircases that didn't align with each other or the ring. CDT removes the reconstruction: the ring IS in the mesh, exactly. Three concrete consequences:

1. **Terrain shoreline is a sharp vertical edge.** No staircase cliff approximation — adjacent triangles share the constraint edge as their common edge, with one triangle's vertex at DEM height and the other's at basin-floor height.
2. **Contours align with terrain by construction.** Marching triangles emits segments that lie exactly on the same triangle planes the terrain mesh shows. The "two grids reconstructing the same step function differently" failure mode no longer exists.
3. **Basin floor is no longer triangulated by terrain.** `cdt2d` with `{exterior:false}` plus inner constraint loops drops those triangles automatically; the water mesh covers the area. Net mesh size shrinks at carved bboxes.

The "scope-limited to contours and parks" caveat from ADR-030 is now resolved for the terrain side. The terrain mesh's carved basin wall — flagged as the remaining staircase in ADR-030 — is gone.

**Alternatives considered:**

- *Status quo (ADR-030 alone).* Works visually but doesn't generalise: any future feature that samples carved height on a third grid (shadow projection, GIS overlay, contour labels) would inherit the same staircase. CDT solves it once at the geometry level. Rejected because we'll keep paying the alignment-by-filtering cost otherwise.
- *Increase grid resolution.* Staircase steps shrink but never vanish. Triangle count grows quadratically — raycasting and exports degrade. Doesn't help park alignment.
- *CDT for parks too in this ADR.* Cleanly removes the polygon-clipping-per-cell path and the 8 m grid altogether. Deferred: the migration mechanics differ (per-ring CDT with water as holes vs single CDT for the bbox) and ADR-030's polygon-clipping path is acceptable. See Out of scope.
- *Pick a different CDT library.* `poly2tri.js` is the main alternative — slightly larger API, no PSLG sanitiser. cdt2d wins on `{exterior:false}` (handles holes via the parity rule in one call) and a smaller dep tree.

**Consequences:**

- Visible: shoreline cliffs are sharp; contour lines stop exactly at the shore (no one-cell gap, no parallel staircase); basin-floor flat-line contours from ADR-030 are gone.
- The ADR-030 cell-skip filter and the bbox-scaled `lift` heuristic are removed. `getCarvedHeight` and `CONTOUR_RES` are deleted (unused after the contour rewrite).
- Three new runtime deps (`cdt2d`, `clean-pslg`, `buffer`). Bundle +27 KB minified, +5 KB gzipped. License: MIT.
- New unit-test file [`terrainMesh.test.ts`](engineering/src/scene/terrainMesh.test.ts) (18 tests) exercises the pure CDT builder. [`terrain.contour.test.ts`](engineering/src/scene/terrain.contour.test.ts) was retargeted to the new pipeline; the strict "no endpoints inside ring" assertion was relaxed to "on-ring or strictly outside" because contour endpoints in CDT can land EXACTLY on a constraint edge (where `pointInRingXZ`'s ray-cast tie-break reports them as inside). [`landscape.test.ts`](engineering/src/scene/landscape.test.ts) gained two face-normal regression tests covering the dark-rectangles bug (see Follow-up fixes below).
- *Limitation, accepted:* `cdt2d` is at v1.0.0 with no recent releases (2017). The package is small (~600 LoC core) and stable; can be forked if upstream goes dark. Not betting on future updates.
- *Limitation, accepted:* CDT runs on every import. Empirically <500 ms on a Central Park-scale bbox; acceptable for one-time import. Interactive terrain editing (Phase 4+) will need an incremental CDT or re-triangulation budget.
- *Limitation, accepted:* `cleanPSLG` may renumber points when it splits T-junctions, so `perimeterIndices` arrays are rebuilt from the cleaned point list (via `pickSide`) rather than tracked during construction.

**Out of scope (deferred):**

- Park rings via per-ring CDT with water rings as holes — removes the per-cell `polygon-clipping.difference` and the 8 m park grid. Independent change; ADR-030's behaviour is acceptable for now.
- Adaptive Steiner-point insertion (curvature-driven density). No evidence today that 4 m cells look polygonal where they shouldn't.
- Removing the residual `polygonOffset` biases on park/water materials now that geometry no longer overlaps. Verify visually first.
- Removing `polygon-clipping` once parks migrate (Phase 2 cleanup).

**Follow-up fixes (caught during integration on Central Park):**

1. *Sawtooth shoreline cliff coverage on large-water rings.* `pointInRingXZ` (PNPoly ray-cast) returns arbitrary inside/outside for points exactly on a ring edge — so ring vertices and `cleanPSLG`-inserted T-junction splits alternately landed at basin-floor or terrain height, producing intermittent cliff panels with flat-grass wedges between them. Fixed in [`terrainMesh.ts`](engineering/src/scene/terrainMesh.ts) by adding `pointOnRingSegmentXZ` (point-to-segment distance with `RING_EPS = 1e-3 m` slack for `cleanPSLG` numeric drift). Every ring-boundary point now deterministically classifies as "in carving", regardless of PNPoly's tie-break. Two new tests in [`terrainMesh.test.ts`](engineering/src/scene/terrainMesh.test.ts) cover slanted (non-axis-aligned) rings — the worst case for PNPoly tie-break.
2. *Dark axis-aligned rectangles around water in the greenery layer.* Per-cell `polygonClipping.difference` (PR #137) can return L-shaped (non-convex) pieces when a water ring nips a cell corner. The existing fan triangulation in `buildDrapedPolygon` is only valid for convex polygons — fanning an L produces triangles that lie outside the polygon AND have mixed winding (some +Y normals, some -Y), which under `DoubleSide`+`shadowSide` rendered dark on top, exactly outlining each water AABB. Fixed in [`landscape.ts`](engineering/src/scene/landscape.ts) by tracking `didSubtract` per cell; cells where water was subtracted route through a new `triangulateConcaveRing` (cdt2d-based with per-triangle signed-area sign normalization to keep `reverseIndices` consistent). Convex (no-subtraction) cells stay on the cheap fan path. Two regression tests in [`landscape.test.ts`](engineering/src/scene/landscape.test.ts) assert every park triangle's face normal Y > 0 for both CW and CCW input ring windings around water.

**Status:** Accepted. 2026-05-05. Follow-up fixes added 2026-05-05. Branch `feat/cdt-terrain-mesh`. Closes [#138](https://github.com/USerdarER/maquett/issues/138).

---

## ADR-032 — Module-boundary tidy-up: leaf `scene/`, dedicated `ui/import/`, polygon utils in `geometry.ts`

**Decision:** Crystalise three module-boundary conventions that recent vibe-coded work had drifted from:

1. *`scene/` is a leaf module.* It does not import from `ui/`. Files that are pure THREE-typed state or geometry but happen to live in `ui/` for legacy reasons get moved down. Specifically: `ui/sectionState.ts` → `scene/sectionPlane.ts`. The new name reflects what the file actually contains (plane math + state shape; no React).
2. *Import-flow components live in `ui/import/`.* Both `MapPicker.tsx` (662 LOC) and `ImportLanding.tsx` move out of the `ui/` root into `ui/import/`. The rest of `ui/` already lives in subfolders (`ui/panels/`, `ui/shell/`, `ui/workspaces/`, `ui/widgets/`, `ui/icons/`, `ui/export/`); the import flow is now consistent with that pattern.
3. *Pure 2D polygon utilities belong in `scene/geometry.ts`.* The module's docblock already promises React-free, THREE-free, dependency-light helpers. Moved in: `ringAabb`, `ringSignedAreaXZ`, `sutherlandHodgmanClip`, `triangulateConcaveRing`. Three hand-written AABB scans (in `landscape.ts:computeWaterSurfaceYExtremum`, `landscape.ts:buildDrapedPolygon`, and `terrain.ts:setWaterCarvings`) now go through the single `ringAabb` helper that already existed but wasn't reused.

**Why:** Audit (`~/.claude/plans/i-made-some-vibe-cozy-journal.md`) found localised drift after PRs #131–#139. None of these are decisions per se — they're re-statements of the conventions in `engineering/CLAUDE.md`. Logging here so the boundary is unambiguous next time someone asks "where does this go?"

**Out of scope (deferred):**

- Splitting `MapPicker.tsx`'s HTTP fetching and coordinate math into `geo/mapTiles.ts` — separate, larger refactor.
- Splitting `landscape.ts` (824 lines) into per-concern files — wait until the next feature pressures it.
- Tests for `buildings.ts` / `roads.ts` — separate PR, higher risk.
- Centralising the stub Paint palette into `theme.ts` — wait until the paint tool actually ships.

**Status:** Accepted. 2026-05-05. Branch `chore/tidy-up-pr-140`. Closes [#140](https://github.com/USerdarER/maquett/issues/140).

---

## ADR-033 — World convention `+Z = south` (origin at NW corner) so north-up matches the camera

**Decision:** Flip the data-layer convention from `+Z = north` to `+Z = south`. World origin (0, 0) moves from the bbox SW corner to the **NW corner**:

- [`coordinateConvert.ts:lonLatToWorld`](engineering/src/geo/coordinateConvert.ts) now computes `z = (proj.north − lat) * scaleZ`. `Projection.south` is renamed to `Projection.north`.
- [`elevationImport.ts:buildSampleGrid`](engineering/src/geo/elevationImport.ts) now seeds row 0 at the NORTH edge so the row-major grid lines up with `getHeightFromGrid`'s `fr = (z / H) * (rows − 1)` lookup (z=0 → row 0, which is now north).
- [`terrainMesh.ts:perimeterIndices`](engineering/src/scene/terrainMesh.ts) field labels `south` ↔ `north` are swapped so the geographic name still matches the bbox edge under the new convention (z=0 is now `north`, z=H is `south`). The CCW walk order around the bbox is unchanged; only the labels and the consumer's read order in [`terrain.ts`](engineering/src/scene/terrain.ts) flip.
- [`osmImport.ts:synthesiseSeaPolygons`](engineering/src/geo/osmImport.ts) reverses each projected coastline array before clipping. The new convention is a Z-axis reflection of the old, which flips left/right relative to the walk direction; reversing the walk direction flips them back, restoring "sea on math-right" so the CW-around-bbox traversal stays consistent.

The camera math, lighting code, building extrusion, raycasting, polygon-area helpers, point-in-ring, Sutherland–Hodgman clip, and `triangulateConcaveRing` were left untouched — they're either purely geometric (orientation-blind) or already self-normalize via signed-area sign.

**Why:** [Issue #142](https://github.com/USerdarER/maquett/issues/142). The data layer's `+Z = north` and the camera's default theta/phi (`up = (0, 1, 0)`, target leans toward `+Z`) put screen-up at world `−Z`. Net effect: north appeared at the **bottom** of the screen and south at the top — directly contradicting the static `N ↑` compass in the viewport and the Map Picker's "Reset view (north up, plan view)" tooltip. The bug existed since the very first map-import commit (PR #18 / `d289e50`); the procedural-mode terrain that preceded it had no inherent north so the inversion was invisible until real-world geography started flowing through the projection.

**Alternatives considered:**

- *Change the camera instead — move it to the −Z side of the target.* Sounds smaller (one-line change to `cameraControls.ts`) but isn't: with `up = (0, 1, 0)`, `up × look_back` flips sign, so east ends up on the left of the screen. Restoring east-on-right requires either flipping theta sign on every preset and the mouse-rotation handler, or using a non-standard `up` vector that breaks the orbit math at high pitch. Rejected — the data-side flip is contained and the resulting convention matches what's standard for top-down-camera Three.js scenes.
- *`scene.scale.z = −1` to mirror at the geometry layer.* Inverts every triangle's normal — lighting and shadow maps go inside-out. Rejected.
- *Wrap the scene in a Y-axis 180° rotation.* Mirrors east/west too. Rejected.
- *Make the on-screen compass dynamic so it tracks camera-forward instead.* (The `9bfc0dd` "compass trial" stash explored this.) Surfaces the orientation but doesn't fix it — the geographic top of the bbox would still render at the bottom of the model. Rejected as a workaround that hides the underlying convention bug.

**Consequences:**

- Imported scenes display the bbox in the same orientation as the Map Picker — north at the top, east on the right, matching every paper map and the static compass.
- The default sun (`az = 45, el = 55`) now visually casts from the south-east in geographic terms (it was casting from the north-east before — physically odd in the northern hemisphere). The shadow direction relative to the screen is unchanged (sun still appears in the bottom-right of the viewport, shadows still extend toward the upper-left); only the geographic *interpretation* shifted.
- `Projection.south` renamed to `Projection.north` — public-ish type. No external consumers exist (the type is local to `engineering/src/geo/`); internal call sites updated in the same change.
- [`coordinateConvert.test.ts`](engineering/src/geo/coordinateConvert.test.ts) and [`terrainMesh.test.ts`](engineering/src/scene/terrainMesh.test.ts) updated. Full vitest suite remains 78/78 green.
- Polygon winding flips sign across the projection (a CCW WGS84 ring becomes CW in projected `(x, z)`). Verified non-issue: every scene material is `THREE.DoubleSide` so building/landscape extrusion is winding-tolerant; [`buildDrapedPolygon`](engineering/src/scene/landscape.ts) was already self-normalizing via `ringSignedAreaXZ`. The single place that DID care — the coastline sea-polygon walker — is fixed via the per-chain `.reverse()`.
- *Limitation, accepted:* the lighting code's `az = 0` semantically points the sun toward `+Z = south` now (was `+Z = north`). No UI text references a cardinal direction, so no slider label changes. Worth a note if a future "morning / noon / evening" preset is added.

**Status:** Accepted. 2026-05-07. Branch `fix/north-up-orientation`. Closes [#142](https://github.com/USerdarER/maquett/issues/142).

---

## ADR-034 — Generation modes for imported scenes (3D / Flat, registry-extensible)

**Decision:** Imported scenes carry a `GenerationMode` literal (`"3d" | "flat"` today) chosen in MapPicker before clicking Import. The mode is stamped onto `ImportedScene.mode` by [`importOrchestrator.ts:importFromBbox`](engineering/src/geo/importOrchestrator.ts) and consumed once by [`TopoModel.tsx`](engineering/src/scene/TopoModel.tsx)'s import-rebuild effect, which branches on `scene.mode`:

- **3d**: existing behaviour. CDT terrain mesh, marching-triangles contours, large-water carving via [`prepareWaterCarvings`](engineering/src/scene/landscape.ts), height-driven buildings/roads/parks/trees.
- **flat**: `setHeightFn(() => 0)`, `setWaterCarvings([])`, [`buildFlatGroundMesh`](engineering/src/scene/terrain.ts) replaces `buildTerrainMesh`, contour group is empty, large-water flows through [`buildFlatLargeWaterCarvings`](engineering/src/scene/landscape.ts) so rivers and lakes still render as flat slabs at Y=0.

A single `GENERATION_MODES` registry in [`geo/types.ts`](engineering/src/geo/types.ts) is the source of truth for the picker UI — the MapPicker control iterates it, so adding a future mode is one entry in the registry plus one branch in TopoModel's import effect. No App.tsx, MapPicker, or orchestrator changes per new mode.

**Why:** Architecture students iterating on early massing studies frequently want to ignore site topography. There was no flat-mode escape hatch before — the import pipeline always returned 3D terrain. The cost to add it turned out to be very small because [ADR-031](#adr-031--constrained-delaunay-triangulation-for-terrain-mesh-contours-and-water-slabs)'s `setHeightFn(fn)` and `setWaterCarvings(carvings)` extension points already exist for the 3D case. Forcing height to `() => 0` makes every downstream consumer that calls `getHeight()` (buildings, roads, parks, trees) automatically render at Y=0 with zero per-consumer code change. Flat mode is mostly *configuration* of existing levers plus one new ground-quad builder.

**Alternatives considered:**

- *Runtime mode toggle on the existing scene.* The cached `ImportedScene` makes this cheap to add later — one extra dependency on the import effect, plus mode state in EditState. Rejected for V1: the user explicitly framed this as "how the model is **generated**" (import-time concern) and re-import is the simplest mental model. The data is there for a future toggle if demand emerges.
- *Per-mode scene builders / parallel pipelines.* Each mode would own its full `buildScene(mode, data)` function. Rejected: most stages are mode-agnostic (OSM fetch, coordinate transforms, camera/fog/sun rescaling) and would have to be duplicated or factored out anyway. Branching at the one effect that already orchestrates the rebuild is much smaller.
- *Skip the Open-Meteo elevation fetch in flat mode.* Saves ~300 ms. Rejected: not user-perceptible at current import durations, and keeping the path identical leaves cached `ImportedScene.elevationGrid` available if a runtime mode toggle is added later.
- *Auto-disable the Contours layer toggle in flat mode.* Rejected: the toggle visually flipping while the empty group's `.visible` no-ops is the same pattern as the always-empty Annotations and Sections toggles already in [`DefaultPanel.tsx`](engineering/src/ui/panels/DefaultPanel.tsx). Greying-out would require a new disabled-layer prop down the tree for one mode.

**Consequences:**

- New required field `ImportedScene.mode`. The TS compiler catches every missed call site; default-arg on `importFromBbox` keeps internal call sites backward-compatible without forcing every test to update at once.
- Flat mode does **not** generate contours (a plane has no isolines) and does **not** carve large-water basins; instead a per-mode `buildFlatLargeWaterCarvings` produces flat-Y=0 slabs so rivers/lakes still render. Without that helper they would vanish.
- `vis.contours` toggle in Flat mode flips visually but is a no-op (intentional, see above).
- No persistence: mode resets to `"3d"` on every page load. Re-mounting MapPicker (cold start, re-import) re-runs `useState(DEFAULT_GENERATION_MODE)`, so the segmented control always starts at "3D".
- Future modes (e.g., `"wireframe"`) are a one-entry-plus-one-branch addition; the registry guarantees the UI never goes out of sync with the type union.

**Status:** Accepted. 2026-05-07. Branch `feat/generation-modes-adr-034`. Closes [#148](https://github.com/USerdarER/maquett/issues/148). Spec at [`docs/generationModesSpec.md`](engineering/docs/generationModesSpec.md).

---

## ADR-035 — Run terrain CDT in a Web Worker

**Decision:** `buildTerrainCdt` ([`terrainMesh.ts`](engineering/src/scene/terrainMesh.ts)) moves into a dedicated Vite-managed Web Worker at `engineering/src/scene/terrainCdt.worker.ts` (new file). The `importedScene` effect in [`TopoModel.tsx`](engineering/src/scene/TopoModel.tsx) posts a `run` message with the inputs the in-process closure currently captures (elevation grid + carvings + basin depth) and `await`s a `done` message carrying the same `TerrainCdt` shape that exists today. Three.js geometry construction stays main-thread because it needs the GL context and the audit measured it at < 60 ms anyway.

Two conventions are introduced and recorded here for future workerised passes:

1. **Closures stay main-side.** The pre-worker `heightFn: (x, z) => number` is a closure over the imported elevation grid and carving descriptors; closures cannot cross a `postMessage` boundary. Instead of serialising functions, the worker receives the closure's *captured data* and reconstructs an equivalent function locally. This pattern generalises — any future worker port follows the same rule.
2. **Terminate-on-restart cancellation.** `cdt2d` is a single synchronous call inside the worker, so cooperative mid-call cancellation is impossible. The main thread tracks a `generation` counter; on a new import it calls `worker.terminate()` and spawns a fresh one. Stale messages from terminated workers are discarded by `generation` mismatch on the receive side.

**Why:** [`docs/importPerformanceAudit.md`](engineering/docs/importPerformanceAudit.md) measured `buildTerrainCdt` at 42 s on the 900 × 720 m Sultanahmet fixture, blocking the main thread for the entire duration. Even after [`docs/terrainCellSizeFloorSpec.md`](engineering/docs/terrainCellSizeFloorSpec.md) trims it to ~12 s, the freeze is long enough to be jarring and prevents progress UI from rendering. Wall-clock duration is unchanged by the worker port; perceived performance is dramatically better, and the cancel/progress affordances become possible. ADR-031 already declared `buildTerrainCdt` a "Pure data layer" — no Three.js, no DOM — so the port is mechanical.

**Alternatives considered:**

- *Cooperative cancellation via `requestIdleCallback`-style yields inside the CDT loop.* Not feasible — `cdt2d` is a black-box library call we don't own; there's nowhere to interleave a cancel check inside its inner loop. Rejected.
- *Pre-sample `heightFn` on the main thread and pass a `Float32Array` to the worker.* Forces the main thread to do the per-vertex sampling work the worker is supposed to take. Defeats the point. Rejected.
- *Spawn one worker per bbox tile and parallelise.* Premature — the audit attributes 97 % of cost to a single non-tileable `cdt2d` call, and tiling complicates the carving-ring constraint guarantee from ADR-031 (a ring may straddle tile boundaries). Worth revisiting only after a faster triangulator (future ADR-036) lands.
- *Defer the worker port until after the triangulator swap.* Rejected: the freeze is the user-visible problem and is independent of which triangulator runs. Shipping the worker first removes UX risk from the triangulator evaluation, which is exactly what [`docs/terrainTriangulatorReplacementSpec.md`](engineering/docs/terrainTriangulatorReplacementSpec.md) needs.

**Consequences:**

- New file `engineering/src/scene/terrainCdt.worker.ts` plus a Node-runnable equality test against the in-process baseline (worker output must be byte-identical on the same inputs).
- The `importedScene` effect in [`TopoModel.tsx`](engineering/src/scene/TopoModel.tsx) becomes async at the terrain step. The orchestrator's outer `Promise<ImportedScene>` shape from [`importOrchestrator.ts`](engineering/src/geo/importOrchestrator.ts) is unchanged.
- Worker chunk is bundled by Vite 8's native `?worker` machinery — no plugin or [`vite.config.ts`](engineering/vite.config.ts) change. Verify the chunk stays under ~200 KB gzipped.
- The `IMPORT_STEP_LABELS` map in [`TopChrome.tsx`](engineering/src/ui/shell/TopChrome.tsx) gains finer-grained sub-labels driven by worker `progress` events (`pslg`, `cleanPSLG`, `cdt2d`, `heights`).
- A user-visible cancel button is *not* part of this ADR but is now mechanically possible — the terminate-on-restart plumbing is the same plumbing a cancel button would call.
- Future workerised passes inherit the closures-stay-main + terminate-on-restart conventions established here.
- Workers that pull in `clean-pslg` / `cdt2d` boot independently of [`index.html`](engineering/index.html) and therefore miss its `globalThis.global = globalThis` shim (ADR-031). A separate `engineering/src/scene/workerGlobalShim.ts` mirrors the assignment and must be the FIRST import of any such worker — `typedarray-pool` reads `global.__TYPEDARRAY_POOL` at module-init, before any `onmessage` handler can run.

**Status:** Draft. 2026-05-08. Spec at [`docs/terrainCdtWorkerSpec.md`](engineering/docs/terrainCdtWorkerSpec.md).

---

## ADR-036 — Per-feature detail toggles in map import (registry + plumbing-first)

**Decision:** Map import gains a per-feature detail surface. A new `DETAIL_FLAGS` registry in [`geo/types.ts`](engineering/src/geo/types.ts) is the single source of truth for the toggles shown in MapPicker directly below `GENERATION MODE`; a `DetailFlags = Record<DetailFlagId, boolean>` object is plumbed through `MapPicker → ImportLanding → App.tsx → importFromBbox` via `ImportFromBboxOptions.detail`. The seven initial flags are `landmarks`, `monuments`, `walls`, `plazas`, `roofShapes`, `courtyards`, `terrainHugging`; `landmarks` and `monuments` default ON (the things the user explicitly asked for), the rest default OFF (opt-in to keep first imports fast and predictable).

The rollout is phased into three independently shippable PRs:

- **Phase A — plumbing + UI scaffold (this ADR's scope).** The registry, the `ImportFromBboxOptions.detail` field, the visual `DETAIL` block in MapPicker. Toggles render and toggle but produce no behaviour change. Locks in the type contract before fetchers or geometry move.
- **Phase B — wire fetched-feature toggles.** `landmarks` / `walls` / `monuments` / `plazas` start gating Overpass query segments and converters; new `osmFeaturesToWalls` / `osmFeaturesToMonumentMarkers`; new `walls.ts` / `monuments.ts` scene modules; `Building.kind` discriminator; `LandscapeArea.kind` widens with `"plaza"`.
- **Phase C — geometry richness.** `buildRoofCap` extends to `gabled | hipped | mansard | flat | skillion` and applies to parent buildings; multipolygon inner rings flow into `Building.holes` for courtyards; polygon extrusion samples `getHeight` per footprint vertex for terrain hugging.

**Why:** Today the OSM import treats every `building=*` feature identically (extruded prism + optional cone/dome roof on `building:part` only) and never queries `historic=*`, `barrier=wall`, `man_made=tower`, `tourism=attraction`, or plaza-style tags. In a city like Istanbul that means Topkapı walls, the Galata Tower, the Theodosian land walls, Sultanahmet Square, and dozens of historic ruins either come in as plain boxes or do not import at all. The right granularity is per-feature, not a single "low / medium / high" knob: each detail dimension has different cost, different OSM-tag coverage, and different user demand. A registry-driven array (mirroring [ADR-034](#adr-034--generation-modes-for-imported-scenes-3d--flat-registry-extensible)'s `GENERATION_MODES` pattern) is the cheapest way to encode that and keep the UI in lockstep with the type union.

Plumbing-first (Phase A) is a deliberate choice. The alternative — landing fetchers and geometry in the same PR — couples a type-system change with several converter rewrites and at least two new scene modules. Splitting the type contract from the behaviour means Phase B and C reviewers see only their phase's diff, not 700 + lines of mixed plumbing.

**Alternatives considered:**

- *Single low / medium / high "detail level" knob.* Simpler UI but blunter — a user who wants walls but not gabled roofs cannot express that. Rejected: each flag is independent and several flags differ in fetch cost or rendering cost. A coarse knob also forces an opinionated mapping (does "high" include terrain hugging?) that creates support questions.
- *Always-on flags with no UI control.* Cheapest to ship but defeats the goal — the user explicitly asked for a control on the map-import page, mirroring the existing generation-mode buttons. Defaults-only also forecloses opting out of expensive flags (terrain hugging) on slow connections.
- *Persist toggle state across sessions via `localStorage`.* Rejected for v1: matches `genMode`'s no-persistence contract (re-mounting MapPicker resets to defaults). Easy to add later as a one-line `useLocalStorage` swap once the toggles actually change scenes; adding it now would couple two unrelated concerns in the same PR.
- *One PR for all three phases.* Rejected: the resulting diff would touch eight files (types, orchestrator, two converters, two new scene modules, MapPicker, App), mixing type-system widening with geometry rewrites. Reviewer cognitive load goes up sharply; rollback granularity goes down. Phasing keeps each PR small enough to read in one sitting.
- *Skip the registry, hand-write a discriminated union.* Rejected: same trade-off ADR-034 already settled — a typo'd literal in MapPicker should surface as a TS error, not a silent UX hole. The registry guarantees this; a parallel union does not.

**Consequences:**

- New optional field `ImportFromBboxOptions.detail: DetailFlags`. The orchestrator does not destructure it in Phase A — the type widening is forward-compatible and Phase B will start reading it without a further signature change.
- `MapPicker.Props.onConfirm` and `ImportLanding.Props.onConfirm` widen to `(bbox, mode, detail) => void`. App.tsx's `handleConfirmBbox` accepts `detail` with a `DEFAULT_DETAIL_FLAGS` default so any future caller that omits the argument still type-checks. The compiler catches every existing call site.
- `MapPicker` re-mount resets toggles to defaults — same no-persistence contract as `genMode`. Persistence (if we want it) is a follow-on once toggles actually change scenes.
- Sidebar height grows by ~7 rows × ~26 px = ~180 px. The `overflow-y-auto` on the sidebar means viewports under ~700 px scroll the inner content; no layout regression.
- Each row carries `role="radio"` + `aria-checked`, wrapped in a `role="radiogroup"` with `aria-label={f.label}`. Keyboard navigation (Tab → arrow keys to swap state) works without further wiring.
- Phase B / C inherit a stable type contract — adding the eighth flag is one entry in the registry plus one branch in the consumer, exactly like the existing `GENERATION_MODES` pattern.

**Status:**

- Phase A accepted. 2026-05-09. Branch `feat/detail-flags-phase-a`. Tracks [#164](https://github.com/USerdarER/maquett/issues/164). Spec at [`docs/PHASE_3/detailFlagsSpec.md`](engineering/docs/PHASE_3/detailFlagsSpec.md).
- Phase B accepted. 2026-05-09. Branch `feat/detail-flags-phase-b`. Wires `landmarks` / `monuments` / `walls` / `plazas` end-to-end: parameterised `buildOverpassQuery` + `fetchOsmData`, `Building.kind` discriminator with `"landmark"` material role + `restRole` deselect-target, new `osmFeaturesToWalls` / `osmFeaturesToMonumentMarkers` converters, new `scene/walls.ts` + `scene/monuments.ts` modules, plaza branch in `landscape.ts buildAreaSlabs`, wall + monument groups wired into `TopoModel.tsx` (visibility piggybacks on `vis.buildings`; plazas piggyback on `vis.parks`).
- Phase C accepted. 2026-05-09. Branch `feat/detail-flags-phase-c`. Wires `roofShapes` / `courtyards` / `terrainHugging` end-to-end: extends `RoofShape` with `gabled | hipped | mansard | flat | skillion` and `buildRoofCap` with the matching geometry primitives (bbox-based, not polygon-aware — Phase D); sets `roofShape` / `roofDirection` on parent buildings under `detail.roofShapes`; renames `relationOuterRings` → `relationRings` to also collect `inner` members for `Building.holes` → `THREE.Shape.holes`; adds a per-vertex `getHeight` re-Y pass over `ExtrudeGeometry` for terrain-hugging walls. Floor lines emit on hole rings; terrain-hugged buildings skip floor lines. After Phase C, all 7 DETAIL toggles change the rendered scene end-to-end.
- See [ADR-037](#adr-037--phase-bc-implementation-decisions-for-adr-036-detail-flags) for the seven downstream design choices that landed across Phase B + C and the Phase-C-fix (single `landmark` material role; VisState piggyback; `userData.restRole`; `relationRings` rename; floor-line suppression on terrain-hugged buildings; `roof:direction` → `ridgeAngleDeg` conversion; `LEGACY_` / `PHASE_C_` roof-shape map split).

---

## ADR-037 — Phase B+C implementation decisions for ADR-036 detail flags

**Decision:** During the Phase A → B → C rollout of [ADR-036](#adr-036--per-feature-detail-toggles-in-map-import-registry--plumbing-first), seven implementation choices were made that shape the resulting code but were never logged as decision records — they live in PR descriptions ([#166](https://github.com/USerdarER/maquett/pull/166), [#167](https://github.com/USerdarER/maquett/pull/167), [#168](https://github.com/USerdarER/maquett/pull/168)) and as inline comments. This ADR backfills them so a future contributor doesn't need to read four merged PRs to understand the why.

Each sub-decision is small in isolation, so the format here is shortened (Decision / Why / Alternatives / Consequences in one paragraph each) rather than the full per-ADR scaffold.

### 1. Single `"landmark"` material role for all non-generic `BuildingKind` values

**Decision:** All non-generic kinds (`historic`, `religious`, `landmark`, `tower`) share one `"landmark"` material role in the role-keyed cache ([ADR-008](#adr-008--centralize-material-lifecycle-behind-a-ref-counted-cache)). [`buildings.ts:418-422`](engineering/src/scene/buildings.ts) routes every `kind !== "generic"` to the same warm-sandstone tint.

**Why:** The visual distinction the user actually asked for is generic vs landmark — "is this special" — not landmark-vs-mosque. One role keeps the cache footprint at two `MeshStandardMaterial`s + selected + edge instead of N + selected + edge.

**Alternatives:** Per-kind tints (sandstone for historic, cool-grey for religious, gold for tourism). Rejected for Phase B: bloats the cache, requires N theme tokens, and does not buy the user any affordance the binary tint already provides. The `kind` field is preserved verbatim on `Building` so per-kind tints can land in Phase D as a pure addition.

**Consequences:** `BuildingKind` today is a discriminator with no distinct render output beyond the binary generic-vs-landmark switch. Worth re-evaluating before Phase D adds new kinds — if `kind` will never drive distinct rendering, it should collapse to a boolean.

### 2. VisState piggyback for new feature classes

**Decision:** Wall + monument groups piggyback on `vis.buildings` for visibility; plazas mesh into the existing `parksGroup` and piggyback on `vis.parks`. No new `vis.walls` / `vis.monuments` / `vis.plazas` entries in `VisState`.

**Why:** Adding a new `vis.*` toggle costs touches across `DefaultPanel.tsx`, `StatusBar.tsx`, `App.tsx`, and the keybindings reducer — that's UI-shape work independent of the per-feature gating Phase B was supposed to deliver. Bundling it would have ballooned an already-dense Phase B PR.

**Alternatives:** Separate VisState entries per feature class. Rejected for Phase B scope. The right place for that decision is its own ADR once we have a usability signal that users want to hide buildings while showing fortifications.

**Consequences:** A user cannot toggle walls / monuments separately from buildings, or plazas separately from parks. Acceptable for v1; should be revisited when an issue surfaces ("read the city walls without the buildings").

### 3. `userData.restRole` deselect-target mechanism

**Decision:** Each building group stamps `userData.restRole: MatRole` at construction ([`buildings.ts:418-422`](engineering/src/scene/buildings.ts)) — `"default"` for generic, `"landmark"` for kinded buildings. [`selection.ts:63`](engineering/src/editing/selection.ts) reads this on deselect to swap back to the kind-appropriate role.

**Why:** Pre-Phase-B, the deselect path hard-coded `"default"`. After Phase B added the `"landmark"` role, every Hagia Sophia would have collapsed back to white on deselect — the kind discriminator's whole point is to survive the round-trip.

**Alternatives:** Re-derive kind from `Building` on deselect. Rejected: `kind` is a data-record field; `selection.ts` operates on `THREE.Group` and has no back-pointer.

**Consequences:** Every code path that creates a building group must set `restRole`. The Draw tool and seed-data paths predate the field and rely on the `?? "default"` fallback at the read site. Issue [#171](https://github.com/USerdarER/maquett/issues/171) tightens this so a future module forgetting `restRole` fails loudly instead of silently snapping back to white.

### 4. `relationOuterRings` → `relationRings` rename

**Decision:** Renamed [`relationOuterRings`](engineering/src/geo/osmImport.ts) to `relationRings`. Return shape widened from `Array<Array<[number, number]>>` to `{ outers, inners }`. Two call sites updated atomically.

**Why:** Phase C added the inner-ring pass for courtyards. Keeping the old name would have been a lie. Returning a discriminated record (rather than a tuple) keeps call sites self-documenting — `const { outers, inners } = relationRings(...)` reads as data, not as ordering trivia.

**Alternatives:** Add a parallel `relationInnerRings`. Rejected: would walk `rel.members` twice and split a single-purpose function into two for no upside.

**Consequences:** Landscape consumers continue using `outers` only ([`osmImport.ts:988`](engineering/src/geo/osmImport.ts)). Inner-ring landscape (water-in-park, park-with-pond) needs slab subtraction beyond `THREE.Shape.holes` since landscape renders as draped slabs, not extrusions — separate ADR if demand emerges.

### 5. Floor-line suppression on terrain-hugged buildings

**Decision:** When `b.terrainHug` is true, the floor-line builder at [`buildings.ts:553`](engineering/src/scene/buildings.ts) is skipped. Selecting a terrain-hugged building shows no horizontal floor outlines.

**Why:** Floor lines are horizontal slices at fixed Y intervals. On a sloped wall (where the base follows terrain and the top stays flat), a horizontal slice would intersect the wall at one corner and float outside it at the opposite corner. Slope-adapted slices need per-wall geometry, which is out of scope for a flag-gated import path.

**Alternatives:** Render slices anyway. Rejected: visibly broken on every sloped building — the worst kind of polish bug. Better to ship a known visual difference than a known visual bug.

**Consequences:** Selection still works (the wall material flips), users just don't see floor outlines on terrain-hugged buildings. Phase D may add slope-adapted slices.

### 6. OSM `roof:direction` → renderer `ridgeAngleDeg` conversion

**Decision:** [`roofDirectionFromTags`](engineering/src/geo/osmImport.ts) converts OSM compass bearing (degrees clockwise from north) to the renderer's `ridgeAngleDeg` (0 = ridge along world `+X`). Formula: `my = ((90 − osm) mod 360 + 360) mod 360`. Falls back to `roof:orientation` (`"along"` → 0, `"across"` → 90) when no direction is tagged.

**Why:** [ADR-033](#adr-033--world-convention-z--south-origin-at-nw-corner-so-north-up-matches-the-camera) sets `+X = east`, `+Z = south`. OSM's compass bearing isn't directly usable — `0°` (north) would point along `−Z`, not along any world axis. Ridges are bidirectional, so the mod-180 equivalence class is what matters at render time; the formula bakes this in implicitly via the mod-360 wrap.

**Alternatives:** Pass OSM bearing through and convert in the renderer. Rejected: per-shape primitives in `buildRoofCap` already speak `ridgeAngleDeg`. The conversion is an import-time concern (once per building), not a render-time one.

**Consequences:** A `roof:direction=270°` roof renders identically to a `90°` roof — correct for ridges. Asymmetric roof features (one-sided dormers, an entry-side overhang) would need a non-bidirectional convention; that's a Phase D concern.

### 7. `LEGACY_ROOF_SHAPE_MAP` / `PHASE_C_ROOF_SHAPE_MAP` split

**Decision:** Two maps in [`osmImport.ts:408-429`](engineering/src/geo/osmImport.ts). The legacy map carries cone-family shapes (`pyramidal` / `conical` / `dome` / `onion`); the Phase C map extends it with `gabled` / `hipped` / `mansard` / `flat` / `skillion` (and `shed` as a synonym for skillion). `roofShapeFromTags(tags, phaseC: boolean)` flips between maps based on the caller's gate.

**Why:** [PR #168](https://github.com/USerdarER/maquett/pull/168) fixed a regression where Phase C's new shapes leaked onto `building:part` extrusions because the resolver was widened in place and the part path called it unconditionally. The split keeps the gating semantics **local to the lookup** — pre-Phase-C surface area is permanently frozen by design rather than by post-filter.

**Alternatives:** One unified map plus a post-filter (`if (!phaseC && PHASE_C_ONLY.has(shape)) return undefined`). Rejected: the post-filter is an out-of-band gate the next reader has to know about. Two named maps with explicit time semantics — `LEGACY_*` for the pre-flag surface area, `PHASE_C_*` for the gated additions — is more readable and harder to break.

**Consequences:** Future gated shape additions extend `PHASE_C_ROOF_SHAPE_MAP` (or get their own map if they live behind a different toggle). New entries must NOT go into `LEGACY_*` — the legacy map is closed for additions by convention. The pattern generalises: any tag-mapping helper that gets a new gated branch should split rather than widen.

**Status:** Accepted. 2026-05-09. Backfills design choices already shipped in [#166](https://github.com/USerdarER/maquett/pull/166), [#167](https://github.com/USerdarER/maquett/pull/167), [#168](https://github.com/USerdarER/maquett/pull/168). Closes [#170](https://github.com/USerdarER/maquett/issues/170). No code changes — pure documentation.

---

## ADR-038 — Promote ADR-036 detail features to first-class layers

**Decision:** The four [ADR-036](#adr-036--per-feature-detail-toggles-in-map-import-registry--plumbing-first) detail-flag features that produce separable scene objects — Landmarks, Monuments, Walls, Plazas — graduate from import-only flags to first-class entries in `LayerId`, `VisState`, `LockState`, and the right-panel layer rows ([`DefaultPanel.tsx`](engineering/src/ui/panels/DefaultPanel.tsx)). Each owns a dedicated visibility effect in [`TopoModel.tsx`](engineering/src/scene/TopoModel.tsx) so it can hide independently of Buildings (for landmarks/monuments/walls) and Greenery (for plazas). The three modifier flags (`roofShapes`, `courtyards`, `terrainHugging`) stay import-only — they bake into building geometry and have no separable scene object to attach a visibility toggle to. The new layer order is `buildings, landmarks, monuments, walls, roads, plazas, terrain, contours, trees, parks, water` — structural cluster, transport, surfaces on terrain, ground systems, planted/natural, water last.

Buildings split across three sibling parent groups in the scene tree:

- `buildingsGroupRef` — `Building.kind === "generic"` (and Draw-tool buildings, which omit `kind`)
- `landmarksGroupRef` — `Building.kind ∈ {"historic", "religious", "landmark"}`
- `towerBuildingsGroupRef` — `Building.kind === "tower"`, joined to the Monuments layer alongside `monumentsGroupRef` markers

Routing predicates (`isLandmarkKind`, `isTowerKind`) are exported from [`buildings.ts`](engineering/src/scene/buildings.ts) and shared by `DefaultPanel.tsx`'s count computation and the `TopoModel.tsx` rebuild partition so a regression in either consumer would surface against a single source of truth. The per-building builder `buildBuildingGroup(b)` is unchanged — partitioning happens at the rebuild orchestration boundary, so each parent's children look identical to the pre-ADR-038 single-parent case.

Plazas split out of `parksGroup` into a new sibling `plazasGroup` inside [`buildLandscapeGroup`](engineering/src/scene/landscape.ts). Plaza meshes carry the same warm-stone material as before; only the parent changes.

Selection / measure raycasting widens to accept the array of building parents. [`pickBuildingId`](engineering/src/editing/selection.ts) and [`applySelectionHighlight`](engineering/src/editing/selection.ts) now take `buildingGroups: readonly THREE.Group[]`, and `useSceneInteraction.SceneInteractionRefs.buildingGroups` is a ref to that array. Without this widening, every landmark-kind and tower-kind building would silently become unselectable as soon as its parent moved off `buildingsGroupRef`.

The export pipeline ([`cloneForExport.ts`](engineering/src/export/cloneForExport.ts), `ExportSceneRefs`, `GeometryFlags`) gains the four newly-promoted families as top-level export groups (`grp_landmarks`, `grp_monuments` + `grp_monument_towers`, `grp_walls`, `grp_plazas`). Walls and monuments never reached export at all pre-ADR-038 — that gap closes here as a bonus. The "trees" flag still drives the landscape clone, but a filtered-clone helper drops the plazas subgroup so a Trees+Plazas export doesn't ship plazas twice (and a Trees-only export doesn't smuggle plazas in).

**Why:** [ADR-037 §2](#adr-037--phase-bc-implementation-decisions-for-adr-036-detail-flags) explicitly deferred this work: *"A user cannot toggle walls / monuments separately from buildings, or plazas separately from parks. Acceptable for v1; should be revisited when an issue surfaces ('read the city walls without the buildings')."* The user signal arrived — the editor imports rich data via the DETAIL toggles but the layer panel rendered seven rows, missing the very content that the import flags promise to bring in. Toggling Buildings off hid Theodosian walls; toggling Greenery off hid Sultanahmet Square. ADR-038 closes that deferred decision.

The split is sized to the user's mental model: same checkbox in (import), same checkbox out (layer panel). Tower-kind buildings ride with the Monuments layer because the Monuments import flag is what brings them in (`man_made=tower` is gated on `detail.monuments`). Bundling them with Landmarks would leave a "why does turning off Monuments hide the obelisk markers but not the OSM towers" debugging trap.

**Alternatives considered:**

- *Keep the single buildingsGroup; flip per-mesh visibility by `userData.kind` on toggle.* Rejected: every visibility flip would walk all `state.buildings.length` mesh groups (potentially 700 +) instead of one parent's `.visible`, and the selection / raycast traversal would still need to filter by kind. Splitting the parents costs three refs and a partition loop at rebuild time; the runtime cost of every visibility flip and raycast goes down, not up.

- *Promote roofShapes / courtyards / terrainHugging too.* Rejected: those flags don't produce separable scene objects. A "Roof shapes" visibility toggle would either need to rebuild every building geometry on flip (heavy) or do nothing visible (misleading UI). Better to leave them as import-time-only options and document the trade-off.

- *Replace `LayerId` with a registry / array of metadata.* Tempting but premature. The eleven-entry literal union still type-checks every consumer and a future expansion to a registry is mechanical (mirror the [ADR-034](#adr-034--generation-modes-for-imported-scenes-3d--flat-registry-extensible) `GENERATION_MODES` pattern). Doing it now bundles two unrelated changes in one PR.

- *Pull plazasGroup out of landscapeGroup so it's a top-level scene child.* Cleanest from an export standpoint (no need for the filtered clone), but moves disposal complexity to TopoModel. The landscape root is the disposal anchor for parks / trees / water already; orphaning plazas to top-level would require a parallel disposal call. The filtered-clone helper is small and confined to the export pipeline.

- *Tower-kind on the Landmarks layer.* Coherent with the `BuildingKind` data-model bucket (every non-generic kind shares the `"landmark"` material role). Rejected on UX grounds — see "Why" above.

**Consequences:**

- Layer panel grows from 7 to 11 rows. With 26 px per row, sidebar height grows by ≈ 105 px. The existing `overflow-y-auto` handles narrow viewports.
- `INITIAL_LOCKED` and `ALL_VISIBLE` widen to 11 entries each. Locks remain stubs in this phase (no consumer reads `LockState`).
- `buildBuildingGroup` and the per-building selection / measure code paths are untouched — all the ADR-038 work happens at the orchestration boundary.
- Building rebuild now calls `rebuildBuildingsGroup` three times instead of once. Rebuild cost scales with `state.buildings.length` either way (the per-building work is unchanged); the three calls add three array filters and a small constant overhead. Sultanahmet's 766 buildings rebuild in < 50 ms today; the partition adds three array passes and is well under the rebuild budget.
- `selection.ts` API change is breaking for any other module that called `pickBuildingId(...,group)` or `applySelectionHighlight(group, id)`. Both are internal to the editing module; `useSceneInteraction.ts` is the only call site and is updated atomically.
- Export pipeline ships walls + monuments + landmarks + plazas as named top-level Collada `<node>`s / OBJ groups, so DCC tools (SketchUp, Rhino, AutoCAD, Blender) import them as separately-hideable layers. Pre-ADR-038 the `vis.parks`-merged plazas exported alongside trees; that's still the case when the user keeps Plazas off but Trees on, but is gated by an explicit toggle now.
- ADR-037 §2's `Consequences:` line ("A user cannot toggle walls / monuments separately from buildings...") is closed by this ADR. The deferred-decision note in TopoModel.tsx's old piggyback effect is removed; the new effect comments reference ADR-038 instead.
- Roof shapes / Courtyards / Terrain hug remain import-time options. If a future user signal demands toggling them post-import, a separate ADR can add them — but that would require a building-geometry rebuild path on each toggle, not a visibility flip.

**Status:** Accepted. 2026-05-10. Closes the deferred decision in ADR-037 §2. The four newly-promoted layers default ON in `ALL_VISIBLE`; export defaults are Landmarks/Monuments/Walls ON, Plazas OFF (mirrors Trees & greenery's existing default).

## ADR-039 — Always generate courtyards (drop the import-time toggle)

**Decision:** Remove `courtyards` from [`DETAIL_FLAGS`](engineering/src/geo/types.ts) so multipolygon inner rings always flow through to `Building.holes` and cut donut holes through the extruded geometry. The MapPicker DETAIL section drops from seven rows to six. The single gate at `osmFeaturesToBuildings` (`if (detail.courtyards && relationInners.length > 0) opts.holes = relationInners`) becomes `if (relationInners.length > 0) opts.holes = relationInners`. JSDoc on `Building.holes` and `BuildingOptions.holes` drops the "when `detail.courtyards` is on" clause; the [Phase-3 spec](engineering/docs/PHASE_3/detailFlagsSpec.md) drops the courtyards row from the toggle table, the registry example, and the defaults table; ADR-036 / ADR-037 / ADR-038 prose stays intact (they remain accurate at the time they were written).

**Why:** Courtyards landed in [ADR-036](#adr-036--per-feature-detail-toggles-in-map-import-registry--plumbing-first) / [ADR-037](#adr-037--phase-bc-implementation-decisions-for-adr-036-detail-flags) as an opt-in flag (default OFF). Field use revealed the OFF state never produced useful output: an architectural massing model that renders a courtyard building as a filled box visibly misrepresents the structure. The toggle's purpose was to gate Phase-C geometry behind explicit user opt-in until the implementation had been validated against several Sultanahmet bboxes; that caution is no longer warranted now that the implementation has shipped and survived the [ADR-038](#adr-038--promote-adr-036-detail-features-to-first-class-layers) layer-promotion review. ADR-038 already promoted the four "produces separable scene objects" flags into first-class layers; this ADR closes the symmetric "always wanted" question for the courtyards modifier flag.
[#184](https://github.com/USerdarER/maquett/issues/184) is the tracking issue.

**Alternatives considered:**

- *Keep the toggle, flip the default to ON.* Rejected — the toggle still occupies a row in the panel and invites the user to flip it OFF, which has no useful outcome. Defaulting ON only delays the cleanup and clutters the DETAIL section.

- *Promote `courtyards` to a visibility layer, mirroring ADR-038.* Rejected — [ADR-038 §Alternatives](#adr-038--promote-adr-036-detail-features-to-first-class-layers) already considered and rejected this for `courtyards` / `roofShapes` / `terrainHugging`: a visibility toggle on courtyards would either need to rebuild every multipolygon building's geometry on flip (heavy) or do nothing visible (misleading UI). Courtyards modify the building's own geometry; they have no separable scene object to attach a `.visible` to. That reasoning still holds.

- *Add a per-building override on `Building.holes` so users can clear holes for individual structures.* Out of scope — the user signal is "always on as a default," not "selectively suppress for some buildings." If demand surfaces later, a separate ADR can introduce an editing affordance without touching the import path.

**Consequences:**

- DETAIL section drops to six toggles (`landmarks`, `monuments`, `walls`, `plazas`, `roofShapes`, `terrainHugging`). The remaining six continue to behave as documented in ADR-036 / ADR-037.
- `DetailFlags` type narrows. TypeScript surfaces every removed-key reference as a build error during the refactor — the registry-driven pattern (ADR-034) does its job. The single Phase-C gate in `osmImport.ts` becomes one fewer conditional.
- `DEFAULT_DETAIL_FLAGS` parity in [`detailFlagsOffInvariant.test.ts`](engineering/src/geo/detailFlagsOffInvariant.test.ts) updates: the assertion that defaults produce no holes flips to "defaults produce holes for any multipolygon-with-inners fixture." The per-flag OFF invariant test for courtyards is deleted — there is no OFF state to invariant against.
- `osmImport.test.ts`'s "Phase C — courtyards" describe loses its OFF case; the ON path becomes the unconditional behaviour assertion.
- No persistence migration. `DEFAULT_DETAIL_FLAGS` is computed in-memory each import (ADR-025); no stored user setting carries the old `{ courtyards: false }` value.
- ADR-038 §Consequences's deferred line ("Roof shapes / Courtyards / Terrain hug remain import-time options. If a future user signal demands toggling them post-import, a separate ADR can add them...") is partially closed by this ADR — for `courtyards` specifically. The user signal arrived as "the OFF state has no use case" rather than "we want to toggle post-import," so the resolution is removal rather than promotion. `roofShapes` and `terrainHugging` remain import-time options.
- Rollback is two one-line reverts: re-add the registry entry in `types.ts` and restore the gate condition in `osmImport.ts`. Nothing else hangs off the flag, so the change is mechanically reversible.

**Status:** Accepted. 2026-05-10. Closes [#184](https://github.com/USerdarER/maquett/issues/184).

## ADR-040 — Fold Landmarks and Monuments back into the Buildings layer

**Decision:** Reverse the [ADR-038](#adr-038--promote-adr-036-detail-features-to-first-class-layers) split for the Landmarks and Monuments families only. `LayerId` shrinks from eleven entries to nine — `landmarks` and `monuments` are removed; Buildings is again a single layer covering generic / historic / religious / landmark / tower buildings plus the standalone monument-marker meshes (memorials / obelisks / node-tagged towers). The matching MapPicker DETAIL toggles are removed from [`DETAIL_FLAGS`](engineering/src/geo/types.ts) — both segments of the Overpass query and both branches of `osmFeaturesToBuildings` / `osmFeaturesToMonumentMarkers` become unconditional, mirroring the always-on pattern from [ADR-039](#adr-039--always-generate-courtyards-drop-the-import-time-toggle). Walls and Plazas remain first-class layers and keep their import toggles — ADR-038 is only partially reversed.

`Building.kind` and the routing helpers (`buildingKindLayer`, `isLandmarkKind`, `isTowerKind`, `BuildingLayer`) drop out of [`scene/buildings.ts`](engineering/src/scene/buildings.ts) — every building in the data model is generic now. The `"landmark"` material role disappears from [`materialCache.ts`](engineering/src/scene/materialCache.ts) and `theme.landmarkTint` from [`theme.ts`](engineering/src/theme.ts): mosques, palaces, towers, and monument markers all render in the default white `theme.building` material instead of the warm sandstone tint that ADR-036 introduced. `restRole` collapses to a constant `"default"` on every building group; the field is preserved in `userData` so a future feature can reintroduce per-kind rest tints without re-plumbing.

[`TopoModel.tsx`](engineering/src/scene/TopoModel.tsx) collapses three sibling building parents (`buildingsGroupRef` / `landmarksGroupRef` / `towerBuildingsGroupRef`) into one `buildingsGroupRef`, with the monument-marker subgroup re-parented as its child so `vis.buildings` cascades through every building family in a single `useEffect`. `buildingGroupsRef.current` becomes a single-element array — the `pickBuildingId` / `applySelectionHighlight` widening from ADR-038 is preserved at the API level (no breakage), it's just exercised with one parent today. The `rebuildBuildingsGroup` rebuild boundary calls the helper once with the full `state.buildings` array and re-attaches the marker subgroup defensively so a future change to the helper's child-disposal logic doesn't sweep markers away.

The export pipeline mirrors the layer collapse: [`cloneForExport.ts`](engineering/src/export/cloneForExport.ts)'s `ExportSceneRefs` drops `landmarksGroup`, `towerBuildingsGroup`, and `monumentsGroup`; [`types.ts`](engineering/src/export/types.ts)'s `GeometryFlags` drops the `landmarks` / `monuments` flags. The OBJ / DAE writers emit one `grp_buildings` family covering everything — `grp_walls` and `grp_plazas` continue to ship as separate, named, hideable layers for DCC tools (Rhino, AutoCAD, SketchUp).

**Why:** ADR-038 promoted Landmarks and Monuments alongside Walls and Plazas because each family produced a distinguishable scene object that a user might want to toggle independently. The signal that arrived after the split shipped was the opposite for the first two: students authoring topographic massing models in Maquett don't think of Hagia Sophia and a residential block as separate layers — they think of "buildings." Eleven layer rows in the right panel were doing more harm than good for the primary user; the fine-grained control was overhead, not an affordance. Walls and Plazas don't share the same fate (a city wall is meaningfully different from a building, and a public plaza is meaningfully different from a park), so they stay promoted.

The MapPicker DETAIL section follows the layer panel: if a feature can't be hidden separately, it doesn't need a separate import toggle. Removing the `landmarks` and `monuments` toggles also removes the OFF state — there is no mode in which an architect imports Sultanahmet and *doesn't* want the mosques and obelisks. ADR-039 made the same simplification for Courtyards on the same grounds.

**Alternatives considered:**

- *Drop landmark / monument data fetching entirely.* Rejected — historic buildings and standalone monument markers are part of what a topographic city model should show. Removing the layer is correct; removing the data is not.

- *Keep `Building.kind` as a passive metadata field.* Rejected — with no consumer left (no layer routing, no tint), the field would be a hibernating concept guaranteed to drift. Removing it follows the project rule "Don't add features beyond what the task requires." A future per-kind tint feature can re-introduce the field cleanly without inheriting today's plumbing.

- *Keep the warm sandstone tint within the unified Buildings layer.* Considered and rejected during planning. Tint-without-layer is technically coherent, but the tint signalled "this is something the import toggle brought in"; with the import toggle gone, the tint no longer carries the same UX message. Keeping it would also require keeping the `kind` field, which the previous bullet rules out. Future per-kind tints remain reachable via a fresh ADR.

- *Drop monument markers (plinth + cone) entirely along with the layer.* Rejected — the synthetic meshes are how OSM nodes (memorials, obelisks, point-tagged towers) reach the scene at all. Dropping them would silently delete features from the import.

- *Promote a "landmarks count" badge inside the unified Buildings row.* Rejected as scope creep. The single number on the Buildings row already tells the user how many buildings are in the scene; the disaggregation can be added in a follow-up if users ask for it.

**Consequences:**

- Layer panel shrinks from 11 to 9 rows (Buildings, Walls, Roads, Plazas, Terrain, Contours, Trees, Greenery, Water). Sidebar height drops by ~52 px (two 26 px rows). `INITIAL_LOCKED` and `ALL_VISIBLE` narrow accordingly.
- MapPicker DETAIL section drops from six toggles to four (Walls, Plazas, Roof shapes, Terrain hug). The `"on" | "off"` toggle UI is registry-driven, so no JSX changes were needed beyond the registry shrink.
- `osmFeaturesToBuildings` always runs on the full set of historic / tourism / man_made-tower tags. Way-tagged towers / obelisks / chimneys (`man_made=tower|obelisk|chimney`) admit as ordinary buildings via the `isTowerWay` branch — same admission path as before, no `kind` stamp.
- `osmFeaturesToMonumentMarkers` always runs. The marker meshes use the cached `"default"` MeshStandardMaterial, matching the warm-grey building palette.
- `materialCache.MatRole` narrows from `"default" | "selected" | "edge" | "landmark" | "wall"` to `"default" | "selected" | "edge" | "wall"`. `theme.landmarkTint` is removed; `theme.building` is the only building colour now.
- `applySelectionHighlight` / `pickBuildingId` keep their `readonly THREE.Group[]` parameter shape. The single-element array used in production today is a degenerate case of the same API; no breaking change for any current or hypothetical caller.
- Export pipeline: `ExportSceneRefs` and `GeometryFlags` narrow. OBJ / DAE files emit a single `grp_buildings` for every building family plus marker meshes. DCC users who relied on separately-hideable Landmarks / Monuments groups in their imported model lose that affordance; Walls and Plazas remain hideable.
- `selection.test.ts`'s "landmark restRole" assertions collapse into "default restRole round-trip" assertions; the multi-parent path still exercises the array API. `layerVisibility.test.ts` is rewritten as a `VisState` key contract instead of a kind-routing contract — the kind helpers it tested no longer exist.
- ADR-038 §Consequences's "Layer panel grows from 7 to 11 rows" line is partially superseded — it still grew, just from 7 to 9 net.
- Rollback is mechanical: re-add the two `DETAIL_FLAGS` entries, re-add `BuildingKind` / `BuildingLayer` and the routing helpers, re-introduce the three sibling parents and their visibility effects, re-add the `landmarksGroup` / `towerBuildingsGroup` / `monumentsGroup` refs in `ExportSceneRefs` and the corresponding export append calls. The change touches ~15 files; an automated revert-PR would surface every spot via a single `git revert`.

**Status:** Accepted. 2026-05-10. Partially reverses [ADR-038](#adr-038--promote-adr-036-detail-features-to-first-class-layers); follows the [ADR-039](#adr-039--always-generate-courtyards-drop-the-import-time-toggle) "drop the toggle" pattern.

## ADR-041 — Retire `roofShapes` map-picker toggle (rollback ADR-036 Phase C)

**Decision:** Remove `roofShapes` from [`DETAIL_FLAGS`](engineering/src/geo/types.ts) and rip out the Phase-C roof-cap surface area it gated. The MapPicker DETAIL section drops from four rows to three (Walls, Plazas, Terrain hug). The [`RoofShape`](engineering/src/scene/buildings.ts) union narrows from nine variants to four (`pyramidal | conical | dome | onion`); the `gabled | hipped | mansard | flat | skillion` variants and their bbox-based geometry helpers (`buildPitchedRoofGeometry`, `buildMansardGeometry`, `buildSkillionGeometry`) are deleted. `Building.roofDirection`, `BuildingOptions.roofDirection`, the OSM `roof:direction` / `roof:orientation` tag readers (`roofDirectionFromTags`), and the dual `LEGACY_ROOF_SHAPE_MAP` / `PHASE_C_ROOF_SHAPE_MAP` split in [`osmImport.ts`](engineering/src/geo/osmImport.ts) all collapse to a single cone-family `ROOF_SHAPE_MAP`. The `osmFeaturesToBuildings` parent path loses the `if (detail.roofShapes) { ... }` branch entirely; parts now resolve `roof:shape=*` against the cone-family map unconditionally, matching the pre-Phase-A surface area.

**Why:** Phase C ([ADR-036](#adr-036--per-feature-detail-toggles-in-map-import-registry--plumbing-first) §"roof shapes" / [ADR-037](#adr-037--phase-bc-implementation-decisions-for-adr-036-detail-flags) §7) extended roof caps from `building:part` onto parent `building=*` features using rectangular-bbox shapes. The implementation already acknowledged the core limitation in the [`buildRoofCap` doc](engineering/src/scene/buildings.ts) ("On non-rectangular footprints the cap may overhang or undercover the actual outline by up to a metre — Phase D problem"). Field use confirmed this is not a tail-edge case but the dominant outcome: OSM parent buildings rarely have axis-aligned rectangular footprints, so pitched / mansard / skillion caps generated from `b.w × b.d` typically miss the wall by enough to read as broken geometry. The bbox-based approximation reads worse than leaving parents cap-less, and the right fix (footprint-aware capping) is the deferred "Phase D" project. ADR-041 retires the partial implementation rather than carrying it as a non-default opt-in: the OFF state is already the better visual default, so the toggle was an invitation to a regression, not a feature.

Cone-family caps on `building:part` features (`pyramidal | conical | dome | onion`) are preserved unchanged — they pre-date Phase A, are radius-driven so they cap the part centroid cleanly regardless of footprint shape, and supply the characteristic silhouettes of mosques, churches, and minarets that an architectural massing model needs to read correctly.

**Alternatives considered:**

- *Keep the toggle, flip the default to OFF.* It already was — the issue is that ON produces worse output for most parents, so the toggle is an invitation to a regression rather than an opt-in to a feature. Removing it eliminates the foot-gun and the dead code that supports the OFF-by-default branch.
- *Replace the bbox approximation with footprint-aware capping (Phase D).* Out of scope for this ADR. Footprint-aware capping needs a per-edge slope / ridge inference (likely straight-skeleton or a heuristic that picks ridge axes from footprint principal axes), substantially more geometry code, and its own visual regression suite. When demand justifies it, a fresh ADR can reintroduce parent caps under the new approach without inheriting the bbox-only assumption.
- *Keep the Phase-C geometry helpers but remove only the import-time toggle.* Rejected — the helpers exist solely for the parent path and the `gabled | hipped | mansard | flat | skillion` resolver entries that are now gone. Carrying them as dead code adds maintenance surface and invites accidental re-wiring; the right move is to delete them with the toggle and let `git` archive the implementation if Phase D wants a starting point.

**Consequences:**

- DETAIL section drops to three toggles (`walls`, `plazas`, `terrainHugging`). The remaining three continue to behave as documented in ADR-036 / ADR-037 / ADR-038.
- `DetailFlags` narrows. TypeScript flags every removed-key reference as a build error — the registry-driven pattern (ADR-034) does its job here too.
- `Building.roofShape` is now populated only on `building:part` features, and only for cone-family tags. Parents are uniformly cap-less from the OSM import path. `Building.roofDirection` is removed entirely.
- [`osmImport.test.ts`](engineering/src/geo/osmImport.test.ts)'s "Phase C — roof shapes" describe block is deleted: it covered the parent gabled case, the #168 part-flat regression, the cone-family-on-part survival, and `roof:direction` parsing — all four exercise code that no longer exists.
- [`detailFlagsOffInvariant.test.ts`](engineering/src/geo/detailFlagsOffInvariant.test.ts) drops the gabled / flat / dome fixture entries, the `PHASE_C_ROOF_SHAPES` constant, the `roofShapes: true` key in `ALL_ON`, and the per-flag OFF invariant test — there is no OFF state left to invariant against. The DEFAULT_DETAIL_FLAGS parity test drops its roof-shape loop.
- [`engineering/docs/PHASE_3/detailFlagsSpec.md`](engineering/docs/PHASE_3/detailFlagsSpec.md) drops the `roofShapes` row from the toggle table and any Phase-C explanatory text. ADR-036 / ADR-037 prose stays intact (each was accurate when written); ADR-038's deferred-line list narrows by one (`terrainHugging` is now the only Phase-C modifier that remains import-time).
- No persistence migration. `DEFAULT_DETAIL_FLAGS` is computed in-memory each import (ADR-025); no stored user setting carries the old `{ roofShapes: false }` value.
- Rollback is a `git revert` of the change set: re-add the registry entry, the helpers, the parent-path branch, the type fields, and the tests. Phase D would be a fresh ADR rather than a revert.

**Status:** Accepted. 2026-05-12. Reverses Phase C of [ADR-036](#adr-036--per-feature-detail-toggles-in-map-import-registry--plumbing-first) and supersedes [ADR-037 §6 / §7](#adr-037--phase-bc-implementation-decisions-for-adr-036-detail-flags). Follows the [ADR-039](#adr-039--always-generate-courtyards-drop-the-import-time-toggle) / [ADR-040](#adr-040--fold-landmarks-and-monuments-back-into-the-buildings-layer) "drop the toggle" pattern.

---

## ADR-042 — Explicit `select` mode; `idle` becomes the no-op default

**Decision:** Add a `Select` tool at the top of the icon rail and a fourth value (`"select"`) to [`EditMode`](engineering/src/editing/useEditState.ts). Building selection only fires while `mode === "select"`. The `"idle"` mode is now a true no-op — canvas clicks do nothing, no selection, no deselection. The `select` reducer guard at [useEditState.ts:49](engineering/src/editing/useEditState.ts) flips from `mode !== "idle"` to `mode !== "select"`. The click gate in [useSceneInteraction.ts:54](engineering/src/editing/useSceneInteraction.ts) flips the same way. `enterSelectMode` / `cancelSelect` mirror the draw / measure entry-exit pair, and `cancelSelect` **clears `selectedId`** on exit — selection only exists while `mode === "select"`, so leaving Select mode resets the right panel to the Default (Site / Layers) view.

**Why:** Implicit selection (clicks-always-select when no tool is active) surprised users once the Phase 3 rail of explicit tools shipped: the rail invited the mental model "pick an intent before clicking", which the always-on selection contradicted. Future tools (Move, Multi-select, Reshape) all assume an explicit selection step anyway, so gating now avoids re-plumbing later. The `Icons.Cursor` glyph and the `select` hint copy were already in the codebase as Phase 3 scaffolding — the prior design implicitly treated "no tool" as "select tool" — so this ADR finishes that thought by making the two states distinct.

Clearing selection on Select-mode exit (rather than persisting it) keeps the model coherent: the only way to *create* a selection is to be in Select mode, so the only state where one can exist is Select mode. The right panel's behaviour follows directly from that — leaving Select returns to Site / Layers, no clinging stale highlight.

**Alternatives considered:**

- *Gate by `ActiveTool === "select"` in the click handler, no `EditMode` change.* Would force threading `ActiveTool` down into `TopoModel` / `useSceneInteraction`, duplicating mode state. The existing `EditMode` + `applyToolTransition` bridge ([toolMode.ts:66](engineering/src/ui/toolMode.ts)) is the established pattern for Draw and Measure — extending it is one new enum value and one new transition row, vs. inventing a second mode-state plumbing.
- *Boot in select mode (preserve current first-launch UX).* Contradicts the user intent ("clicks should do nothing until you pick an intent") and visually noisy — the Select button would glow from page load.
- *Persist selection when leaving Select mode (Figma / SketchUp parity).* Initially shipped this way; reversed on user feedback. Leaving Select with a building still highlighted made the right panel stick on `SelectionPanel` after the tool was deactivated, which felt like a stale state. Snapping the panel back to Site / Layers on exit reads as a cleaner end-of-action signal. Delete remains available — but only while the user is in Select mode, which is when they can see the selection in the first place.

**Consequences:**

- [useEditState.ts](engineering/src/editing/useEditState.ts) gains `EditAction` variants `enterSelectMode` and `cancelSelect`; the `EditMode` union widens to include `"select"`; the `select` action's reducer guard inverts. Initial state is unchanged: `mode: "idle"`, `selectedId: null` — the app boots into the no-op state.
- [useSceneInteraction.ts](engineering/src/editing/useSceneInteraction.ts)'s `onClick` reads the `select` branch where it used to read `idle`. The `idle` branch is implicit (no `else`) — clicks fall through silently.
- [toolMode.ts](engineering/src/ui/toolMode.ts) adds `"select"` to `ActiveTool`, widens `ToolDispatch`, and adds matching `prev === "select" → cancelSelect` and `next === "select" → enterSelectMode` rows to `applyToolTransition`. The SPEC table comment is updated to document them.
- [ContextHint.tsx](engineering/src/ui/shell/ContextHint.tsx)'s key fallback flips from `tool ?? "select"` to `tool ?? "idle"`. A new `idle` entry covers the "no tool active" state with "Pick a tool from the rail to start". The `SELECTED_MSG` override fires whenever `selectedId` is non-null — in practice only inside Select mode, since `cancelSelect` clears the selection on exit.
- [IconRail.tsx](engineering/src/ui/shell/IconRail.tsx) prepends a `Select` entry + divider to `RAIL_TOOLS`. Uses the existing `Icons.Cursor` glyph and the conventional `V` keybinding label (display-only, matching the rest of the rail).
- [keybindings.ts](engineering/src/editing/keybindings.ts)'s Esc handler is rewritten as an early-return chain (Esc handles one thing at a time). In Select mode, Esc is two-step: first Esc clears the selection, second Esc exits Select. Matches the layered-undo intuition users already have for Esc.
- [TopoModel.tsx:895](engineering/src/scene/TopoModel.tsx) — the "NO BUILDINGS · Use Draw to add one" overlay was gated on `mode === "idle"`; it's now gated on `mode !== "draw" && mode !== "measure"` so it appears in both Idle and Select (it's about scene contents, not the active tool). The cursor logic at [TopoModel.tsx:780](engineering/src/scene/TopoModel.tsx) adds a `"default"` arrow cursor for Select mode (other modes unchanged: crosshair for draw / measure, grab elsewhere).
- [useEditState.test.ts](engineering/src/editing/useEditState.test.ts) — the existing `select` test moves from `mode: "idle"` to `mode: "select"`; new `describe` blocks for `enterSelectMode` and `cancelSelect` mirror the draw / measure pair. Full vitest suite green.
- No persistence or migration concerns. The reducer state is in-memory; everything reinitialises from `initialState` on reload.

**Status:** Accepted. 2026-05-12.

---

## ADR-043 — Capture OSM `name` tag onto buildings and propagate parent → parts via bbox containment

**Decision:** [`polygonToBuilding`](engineering/src/geo/coordinateConvert.ts) now reads `tags["name"]` and copies it onto `Building.name` (the field has existed as `name?: string` since Phase 3 Step 7 for user renames; this just makes the import path populate it too). In [`osmFeaturesToBuildings`](engineering/src/geo/osmImport.ts) the cover-test loop additionally propagates the parent envelope's `name` down to its `building:part` children when the parent is dropped — using **bounding-box containment**, not polygon containment, to decide which parts inherit. The strict `pointInRing` test still determines *whether* a parent is dropped (so an unrelated neighbour's part can't accidentally claim a parent's name); once the parent is confirmed covered, every part inside its bbox inherits the name unless it carries its own OSM `name`.

**Why:** Two coordinated user-visible gaps:

1. **OSM `name` was discarded at import.** Simple-building names ("Galata Tower", "Madame Brasserie", "Dolmabahçe Sarayı") never reached the Selection panel; every building rendered as `Building #N` (the index-based fallback at [SelectionPanel.tsx:76-77](engineering/src/ui/panels/SelectionPanel.tsx)). The data was already in the Overpass response — the import just dropped it. Monument markers already captured the name ([osmImport.ts:1351](engineering/src/geo/osmImport.ts)); buildings inherited the same treatment in this ADR.

2. **Polygon-only propagation misses landmarks with hollow-centre envelopes.** Simple-3D-Buildings landmarks (Eiffel Tower, Blue Mosque, Topkapı) carry the `name` once on the parent `building:part=no` envelope and leave child `building:part` features unnamed by OSM convention. The cover test drops the parent (to avoid z-fighting) — without propagation, every selectable part shows `Building #N`. A first-pass polygon-containment propagation fixed most landmarks but still missed parts whose centroid lies in a polygon "hole". The Tour Eiffel envelope (way `5013364`) is a 129-vertex outline hugging the 4 legs with the central span between them outside the polygon, and an OSM tag on the parent makes the modelling intent explicit: `note:building:part = "no areas of this need to be visibly rendered in 3d except those covered by the other detailed building:parts"`. Verified empirically via Overpass: lower-body skirts (ways `308689164`–`308689167`, `building:part=roof`, mh=4, h=57.63) report `in_polygon=False, in_bbox=True`. Bbox containment is more permissive and correctly covers them.

**Alternatives considered:**

- *Keep polygon-only propagation; accept that hollow-centre landmarks show `Building #N` on some parts.* Rejected — the user observed this on the Eiffel Tower (the canonical landmark for the feature) and the gap is visible on every comparable structure (cathedrals with central naves, mosques with court-spanning skirts, etc.). Partial coverage reads as broken.

- *Use polygon containment but expand the polygon (buffer / Minkowski sum) to catch hollow-centre parts.* Adds geometry code (robust polygon offset is non-trivial) and an extra tunable (the buffer radius). Bbox containment is the natural upper bound of any such expansion — once a part is in the parent's bbox it's unambiguously associated with this building, and the polygon test on the *cover gate* keeps the false-positive risk to overlapping-bbox neighbours (rare in practice because building bboxes are tight around their own footprints).

- *Build a parent → part index from OSM `type=building` relations.* OSM supports these relations to group parents and parts, but they're rare in practice — the Eiffel Tower doesn't use one (the parent-part link is purely spatial). Spatial inference covers the common case; a relation-based fallback would not change the outcome on real-world data.

- *Read localised variants (`name:en`, `name:tr`, `int_name`, `alt_name`, `loc_name`).* Out of scope. Read only the unqualified `name` tag, matching how monument markers already work. A future feature can add locale-aware preference without changing the propagation logic.

- *Add a separate `Building.osmName` field with display priority `user-name → osm-name → Building #N`.* More precise — clearing the rename input wouldn't lose the OSM name — but doubles the field surface and the panel logic. The simpler model (one `name` field, OSM pre-fills it, user edits overwrite, clearing reverts to index fallback) was explicitly accepted during planning. Recovering the OSM name after a user clear is a non-goal.

**Consequences:**

- [`polygonToBuilding`](engineering/src/geo/coordinateConvert.ts) gains one line: `if (tags["name"]) out.name = tags["name"];`, placed next to the other optional-field assignments (`baseY`, `height`, `roofShape`, `roofHeight`). The empty-string check is implicit — `if ("")` is falsy, so we never overwrite the fallback with `""`.
- The cover-test loop in [`osmFeaturesToBuildings`](engineering/src/geo/osmImport.ts) tracks two things per parent: a `bboxIndices` list (every part whose centroid is in the parent's bbox) and a `coveredByPolygon` flag (set the first time a bbox part passes `pointInRing`). The flag gates drop/keep; the list governs name propagation once the parent is dropped. Asymptotic cost is unchanged — the polygon test already ran on every bbox-included part.
- Parts with their own OSM `name` are preserved via `if (parts[i].name === undefined)` — `Pilier Nord`, `Madame Brasserie`, `Pavillon Ferrié`, `Pavillon Eiffel` all keep their per-feature names.
- First-parent wins for overlapping bboxes (consistent with the existing break-on-first-cover semantics).
- `Building` type, `useEditState` reducer, and [`SelectionPanel`](engineering/src/ui/panels/SelectionPanel.tsx) are unchanged — the panel already does `b.name ?? Building #${idx + 1}`, so once `Building.name` is set anywhere the rendering falls into place.
- Draw-tool buildings continue to fall back to `Building #N` (no OSM tags to draw from).
- Four new unit tests in [`osmImport.test.ts`](engineering/src/geo/osmImport.test.ts) lock in the contract:
  - `captures tags.name onto Building.name when present` — happy path + Turkish Unicode.
  - `propagates parent name down to covering parts when the parent is dropped` — Eiffel-pattern with a covered parent.
  - `does not overwrite a part's own name with the parent's name` — precedence rule.
  - `propagates parent name to parts inside its bbox even when they fall outside its polygon` — C-shape parent fixture pinning the Eiffel-skirt regression specifically.
- The pre-existing happy-path test now also asserts `b.name === undefined` on the no-name fixture, locking in that we don't spuriously set empty strings.
- Rollback is mechanical: revert the one-liner in `coordinateConvert.ts` and the cover-test-loop rewrite in `osmImport.ts`. The four tests delete cleanly with the production code.

**Status:** Accepted. 2026-05-13. Closes [#201](https://github.com/USerdarER/maquett/issues/201); PR [#202](https://github.com/USerdarER/maquett/pull/202).

---

## ADR-044 — Undo/redo via a higher-order reducer with snapshot history

**Decision:** Wrap the existing `EditState` reducer in a higher-order reducer (`undoableReducer` in `engineering/src/editing/useUndoableEditState.ts`) that maintains `past` and `future` stacks of `{ buildings, selectedId }` snapshots. Push a snapshot only when the action changes the `buildings` reference. Coalesce rapid bursts of `renameBuilding` / `setBuildingFloors` on the same target within a 500 ms window into a single undo step. Cap the past stack at 50 entries with FIFO eviction. `importScene` clears both stacks rather than becoming an entry. Cmd+Z mid-draw (one corner placed, no commit) dispatches `cancelDraw` instead of popping history. Supersedes ADR-007.

**Why:** Users have no way to recover from accidental delete / rename / floor-count edits today. The `TopChrome` Undo/Redo buttons have shipped since Phase 3 with `() => {}` handlers and ⌘Z / ⌘⇧Z tooltips, so the UI was already designed assuming this would land. The existing reducer is the only mutation point in the app (every component dispatches through `useEditState`), which makes a snapshot-based history both small and unintrusive to add.

**Why a wrapper and not modify the existing reducer:**
- The existing `reducer` in `useEditState.ts` is a pure switch on `EditAction`. Adding `undo`/`redo` cases and history bookkeeping fields inline doubles its complexity and forces every case to think about snapshotting. The 387-line `useEditState.test.ts` would need rewriting for the new state shape.
- A wrapper is one file (~110 lines incl. types) testable as a pure function. The base reducer and its tests stay untouched.
- Single `useReducer` in the wrapper means `past` / `present` / `future` update atomically. Parallel `useState`s would tear.

**Why snapshot `{ buildings, selectedId }` only:**
- `buildings` is the document.
- `selectedId` rides along so undoing a delete restores the building with selection intact ("I see what came back" rather than "I see what came back deselected").
- `mode`, `drawPoints`, `floorCount`, `measurePoints`, `measureDistance`, `isImporting`, `importedScene` are deliberately excluded — restoring tool / view state on undo would yank the user out of their current gesture.
- The reducer is already immutable (`.filter`, `.map`, spread), so snapshots capture array references rather than deep-cloning. Memory is O(touched buildings) per snapshot.

**Coalescing rules:**
- `renameBuilding` action ⇒ key `rename:${id}`. `setBuildingFloors` action ⇒ key `floors:${id}`. Everything else ⇒ key `null` (never coalesces).
- If the new edit's key equals `lastCoalesceKey` and `now - lastCoalesceAt < 500`, apply the edit to `present` but do not push to `past`. Otherwise, push the pre-action snapshot, clear `future`, set `lastCoalesceKey` and `lastCoalesceAt`.
- 500 ms is the standard typing-coalesce window (VS Code, Figma). Switching to a different building's input or from rename to floor-count starts a new entry.
- `now` is passed into the reducer rather than read from `Date.now()` so pure-function tests are deterministic.

**Why import clears history:** A new scene is a hard discontinuity. Cmd+Z resurrecting a previous city would be surprising and arguably destructive (the user might overwrite the new scene to get the old back). Clearing is the safest default. The import itself is not a history entry.

**Why mid-draw Cmd+Z cancels the draw:** Without this, Cmd+Z mid-stroke would either be a no-op (confusing) or pop a previous committed edit (also confusing because the user's active gesture stays half-drawn). Cancelling matches what Esc already does in `keybindings.ts` and gives the keyboard shortcut a useful local effect when there's no committed history to roll back.

**Alternatives considered:**
- **Inline history in the existing reducer.** Rejected — see above. Mixes domain logic with bookkeeping; forces every reducer case to participate; breaks the existing test file.
- **Parallel `useState`s for past/present/future.** Rejected — torn updates if past and present don't transition atomically.
- **Patch/event sourcing (e.g. immer + history of patches).** Rejected as over-engineering for a single mutable array. Snapshots are smaller in code and easier to reason about, and the buildings array is already immutable so snapshots are nearly free.
- **Per-action whitelist of undoable types.** Considered, but the "buildings reference changed" rule is more robust — it handles future reducer cases automatically without needing to update the whitelist.

**Status:** Accepted. 2026-05-14. PR 1 of 2: introduces the wrapper and rewires the provider. PR 2 wires the existing TopChrome buttons and Cmd+Z / Cmd+Shift+Z (and Ctrl+Y on Windows) on top of this.

---

## ADR-045 — Preview mode via canvas-spans-AppShell + chrome-as-absolute-overlay layout

**Decision:** Add a preview-mode toggle (P key, Esc to exit, eye-icon button next to *Frame all*) that slides every editor chrome surface — TopChrome, IconRail, the right panel, StatusBar — off-screen, leaving only the 3D canvas visible. To make the transition flicker-free, restructure the editor layout so the canvas spans the full AppShell as a base layer (`absolute inset-0`) and the chrome surfaces sit on top as absolute overlays anchored to each edge. Preview toggle then animates only the overlays' `transform` (slide off / on) — the canvas dimensions never change.

The previous (flex-based) layout produced a visible re-render hitch: collapsing flex slots to `h-0` / `w-0` released space for the viewport's `flex-1` to claim, which grew the canvas mid-animation. Three.js's `setSize` + camera-aspect recompute fired on every container resize from the ResizeObserver (this codebase ships its canvas via a raw renderer + container mount, not React-Three-Fiber), so the WebGL surface re-allocated and the model briefly disappeared / re-framed during the 400 ms slide. The new layout side-steps the resize entirely — the canvas already has the dimensions it will need before, during, and after the slide.

**Why:** Two coupled needs in one decision:

1. **User-visible affordance.** Walking through a design or capturing a portfolio shot requires temporarily hiding the editor scaffolding. The chrome surfaces are themselves the affordance for editing; a clean "look at the model alone" state has no entry point in the existing UI. The eye-icon button next to *Frame all* gives the action a discoverable home, and the **P** keyboard shortcut + **Esc**-to-exit pair matches the rest of the rail's letter-key tooltips (display-only since ADR-019).

2. **Architectural unlock — canvas dimensions decoupled from chrome layout.** With the canvas as a sibling of the chrome overlays rather than a flex peer, future layout work (resizable panels, side-by-side dual-view, 3D / 2D split) won't have to re-trigger WebGL resizes on every drag tick. The ResizeObserver path stays (defensive) but is no longer the primary mechanism — window resize is what changes the canvas size now, exactly what a fullscreen WebGL surface wants.

**Alternatives considered:**

- *Keep the flex layout; hide chrome via `visibility: hidden` or `opacity: 0` only.* Rejected. `visibility: hidden` keeps the element in flow, so the canvas wouldn't grow to fill the freed space — only the visual chrome would disappear, leaving a chrome-shaped gap of `bg-bg`. This matched an earlier iteration the user explicitly rejected: "to prevent canvas getting resized canvas should always have size of full screen and shell parts should be on top of the canvas."

- *Keep the flex layout; collapse chrome slots to zero alongside the slide; resize the canvas with the flex grow.* Rejected after user feedback on revision 2. Cleaner conceptually (chrome really does free space) but produced the visible canvas-resize flicker described in the **Decision** section — the renderer's `setSize` and the GPU surface re-allocation cost a frame, and the camera aspect change re-frames the model mid-slide.

- *Resize the canvas eagerly when preview toggles, before the slide starts.* Could mask the flicker, but trades it for a visible model "jump" at the start of the transition. Less natural than the canvas simply not changing.

- *Use Tailwind's `-translate-x-full` / `-translate-y-full` utilities for the slide.* The default choice, and the one revision 1 tried. Doesn't transition reliably under Tailwind v4. Tailwind v4 writes translate via the modern individual `translate` CSS property using a `var(--tw-translate-x) var(--tw-translate-y)` indirection. The CSS variables are declared with `@property syntax: "*"; initial-value: 0`, and when only one axis utility class is present the resulting `translate` doesn't animate to the intended target — it stays at the initial value while `--tw-translate-y` correctly reads as `-100%`. Verified empirically (CSS variable inspection vs computed `translate`). The workaround used here writes the slide as an inline `style.transform = "translateY(-100%)"` while keeping `transition-transform duration-[400ms]` on the class. The legacy `transform` property has no var indirection and transitions cleanly. Other elsewhere-in-the-codebase usages of `-translate-x-1/2` etc. work because they're applied on mount without a transition — the indirection only breaks for transitioned translates.

- *Move IconRail / right panel out of `Workspace3D` and up to App-level, alongside TopChrome / StatusBar.* Would unify the four overlays under one component and make the offsets symmetric. Rejected — IconRail and the right panel are only meaningful in the 3D workspace (2D / Export have neither), so they belong inside `Workspace3D`. The four wrappers don't need to live next to each other; only their visual positions matter. Each workspace gets to decide what overlays it composes on top of its canvas.

**Consequences:**

- [App.tsx](engineering/src/App.tsx) — `AppShell` root flips from `flex h-screen w-full flex-col overflow-hidden` to `relative h-screen w-full overflow-hidden`. The three workspace tab wrappers become `absolute inset-0` when active (with `flex` added on the 2D / Export wrappers so their `flex-1` roots still grow). TopChrome and StatusBar become single-layer absolute overlays with inline `style.transform`; the prior two-layer (height-collapse + translate) wrapper is retired. New `previewMode` state lives at App scope; passed to `Workspace3D` and to `useKeybindings` (which yields Esc to `usePreviewKeybindings` when preview is on so the two window listeners cooperate).

- [Workspace3D.tsx](engineering/src/ui/workspaces/Workspace3D.tsx) — root flips from `flex flex-1 overflow-hidden` to `relative h-full w-full overflow-hidden`. TopoModel renders at the base (its own root is already `absolute inset-0`). IconRail and the right panel become absolute overlays at `top-[44px] bottom-[26px]` so they clear TopChrome / StatusBar. ViewportControls + ContextHint sit inside a `pointer-events-none` "visible canvas-area" wrapper at `top-[44px] right-[296px] bottom-[26px] left-[52px]` so they stay positioned in the chrome-free region of the canvas (their relative `top-3.5 right-3.5` / `bottom-4 left-1/2` positions resolve against the wrapper, not the full window).

- [TopoModel.tsx](engineering/src/scene/TopoModel.tsx) — scale legend and dev compass overlays move from `bottom-4 left-4` / `bottom-4 right-4` to `bottom-[42px] left-[68px]` / `bottom-[42px] right-[312px]` so they sit in the visible canvas region rather than behind the chrome they now share a stacking context with. Both fade out in preview mode via the new optional `previewMode` prop (defaults `false`). The pre-existing `ResizeObserver` on the mount container stays (defensive against future layout drivers) but in the steady state only the window-resize path fires — the container size now changes only with the window.

- [ViewportControls.tsx](engineering/src/ui/shell/ViewportControls.tsx) — adds the eye-icon `PreviewBtn` in a `flex gap-1` row with the existing `FrameAllBtn`. New `previewMode` + `onTogglePreview` props. The whole cluster fades to opacity 0 + `pointer-events-none` in preview mode; explicit `pointer-events-auto` on the cluster when preview is off so the chrome-area wrapper's `pointer-events-none` doesn't block button clicks.

- [ContextHint.tsx](engineering/src/ui/shell/ContextHint.tsx) — new optional `hidden` prop that drives a 400 ms opacity fade, mirroring ViewportControls' behaviour.

- [previewKeybindings.ts](engineering/src/editing/previewKeybindings.ts) (new) — pure `handlePreviewHotkey` + `usePreviewKeybindings` hook. Mirrors the [toolHotkeys.ts](engineering/src/editing/toolHotkeys.ts) pattern (pure handler + thin hook + window-level keydown listener with the existing `isEditableTarget` guard). 11-case test file at [previewKeybindings.test.ts](engineering/src/editing/previewKeybindings.test.ts) covers P toggle on / off, Shift+P, Cmd / Ctrl / Alt+P ignored, editable-target guards, Esc-when-on exits, Esc-when-off pass-through.

- [keybindings.ts](engineering/src/editing/keybindings.ts) — `useKeybindings` gains a `previewMode` parameter and yields Esc when preview is on. Existing pure tests still pass (the `previewMode` argument has a callsite-only effect; the reducer-facing handlers are unchanged).

- [toolHotkeys.ts](engineering/src/editing/toolHotkeys.ts) — comment update only: P is now reserved by `usePreviewKeybindings`, not by Paint (which has no real binding yet).

- Tailwind v4 quirk **avoided**, not fixed. The four chrome wrappers each use inline `style={{ transform: previewMode ? "translateY(-100%)" : "translateY(0)" }}` (etc.) rather than the `-translate-y-full` / `translate-x-full` Tailwind utilities. The `transition-transform duration-[400ms]` class still drives the animation; the inline `transform` property is what's transitioned. Future transitioned-translate work should follow the same pattern until the Tailwind v4 / `@property syntax:"*"` interaction with transitions is fixed upstream.

- **No reducer / state changes.** Preview mode lives entirely in App-level UI state (`useState<boolean>`); no `EditState` action, no scene-graph change, no GPU resource churn. Toggling preview is cheap (one state update + one effect on each chrome wrapper) and orthogonal to the editing model.

- Rollback is mechanical: revert the App / Workspace3D layout restructure (one commit), delete the `previewKeybindings.ts` + `.test.ts` files, drop the `previewMode` parameter from `useKeybindings`, remove the `PreviewBtn` from `ViewportControls`, remove the `hidden` prop from `ContextHint`, remove the `previewMode` prop + scale / compass position adjustments from `TopoModel`. The 11 preview-keybinding tests + the in-place layout assertions delete cleanly with the production code.

**Status:** Accepted. 2026-05-14. Closes [#208](https://github.com/USerdarER/maquett/issues/208).

---

## ADR-046 — Chrome dimension CSS custom properties + reduced-motion + a11y for preview mode

**Decision:** Promote the editor chrome dimensions (TopChrome height, StatusBar height, IconRail width, right panel width, the gutter between chrome and floating overlays) and the preview-mode slide / fade duration from per-call-site magic numbers to a single set of CSS custom properties declared in `index.css`. All call sites — [App.tsx](engineering/src/App.tsx) (TopChrome / StatusBar wrappers), [Workspace3D.tsx](engineering/src/ui/workspaces/Workspace3D.tsx) (IconRail / right panel / visible-canvas wrappers), [TopoModel.tsx](engineering/src/scene/TopoModel.tsx) (scale bar + compass), [ViewportControls.tsx](engineering/src/ui/shell/ViewportControls.tsx) (fade), [ContextHint.tsx](engineering/src/ui/shell/ContextHint.tsx) (fade) — reference the variables via Tailwind arbitrary values (`h-[var(--chrome-top)]`, `duration-[var(--chrome-slide-duration)]`) and `calc()` for derived offsets (`bottom-[calc(var(--chrome-bottom)+var(--chrome-gutter))]`). The slide duration is overridden to `0ms` in a `@media (prefers-reduced-motion: reduce)` block, so toggling preview snaps for users who've opted out of motion. Each slid-off chrome wrapper additionally gains `aria-hidden={previewMode}` + `inert={previewMode}` so keyboard / screen-reader users can't reach invisible buttons.

**Why:** ADR-045 (preview mode) introduced four chrome wrappers + two floating overlays whose positions are mutually derived (scale bar at `--chrome-left + --chrome-gutter`, compass at `--chrome-right + --chrome-gutter`, IconRail / right panel offsets matching TopChrome / StatusBar heights). Six files held copies of those numbers as Tailwind arbitrary values (`h-11`, `h-[26px]`, `w-[52px]`, `w-[296px]`, `top-[44px]`, `bottom-[26px]`, `bottom-[42px]`, `left-[68px]`, `right-[312px]`). Bumping any chrome dimension required hunting through all six. ADR-045's review (PR [#209](https://github.com/USerdarER/maquett/pull/209)) called this out explicitly as the biggest maintenance trap of the design.

The same review flagged two real a11y items: motion-sensitive users get the full 400 ms slide / fade with no opt-out, and keyboard users can Tab into off-screen chrome buttons because the slid-off wrappers stay in the focus order. Both are easy to address once the dimensions / duration are centralised.

**Why CSS custom properties (and not a TypeScript constants module):**

- All consumers are CSS contexts (Tailwind class strings, inline `style.transform` doesn't depend on these). No JS arithmetic on the numbers exists or is planned.
- The `prefers-reduced-motion` override is a one-line media-query swap when the duration lives in CSS. A TS constant would need a `useReducedMotion` hook + a re-renderer to flip it.
- Tailwind v4 accepts `var(--name)` in arbitrary values directly (`h-[var(--chrome-top)]`), and `calc()` for derivations — no helper layer needed.
- Single source of truth: bump `--chrome-top` from 44 px to 48 px and every consumer follows.

A TS module would be warranted if any JS code needed to read the dimensions (e.g. measuring layout for a snap-to-grid feature). When that happens, the right migration is to publish the same values via `getComputedStyle(document.documentElement).getPropertyValue("--chrome-top")` — still one source, just a thin reader on top.

**Alternatives considered:**

- *TypeScript constants module (`chromeDimensions.ts`) imported by every consumer.* Rejected for the reasons above — duplicates the source of truth (TS values must mirror what Tailwind outputs) and forces a hook + state for the reduced-motion override.

- *Tailwind v4 `@theme` spacing tokens (`--spacing-chrome-top: 44px`).* Considered. Generates utilities like `h-chrome-top`, which reads nicely. Rejected because (a) these dimensions are not "spacing" — naming them `--spacing-*` is semantically wrong and pollutes the theme spacing scale, and (b) `calc()` against theme tokens is more awkward than against plain custom properties. The arbitrary-value `[var(--name)]` syntax with plain custom properties is just as terse.

- *Per-component constants (`const TOP_CHROME_PX = 44` at the top of each file).* Same six-files problem, with a marginally better find-replace experience. Doesn't solve the underlying duplication.

- *Wrap all four sliding wrappers in a single `<SlideOverlay>` component that takes a direction prop.* Considered for the duplication but rejected for this ADR — TopChrome / StatusBar live in App.tsx while IconRail / right panel live in Workspace3D, so a shared component would either need to be component-scoped (still duplicates the surrounding JSX) or lifted (introduces an awkward parent-of-everything wrapper). Worth revisiting if a fifth sliding surface lands. Tracked as polish.

**Consequences:**

- [index.css](engineering/src/index.css) — declares `--chrome-top: 44px`, `--chrome-bottom: 26px`, `--chrome-left: 52px`, `--chrome-right: 296px`, `--chrome-gutter: 16px`, and `--chrome-slide-duration: 400ms` in `:root`. A `@media (prefers-reduced-motion: reduce)` block overrides the duration to `0ms`. All six values colocated; comments describe the consumers.

- [App.tsx](engineering/src/App.tsx) — TopChrome / StatusBar wrappers use `h-[var(--chrome-top)]` / `h-[var(--chrome-bottom)]` and `duration-[var(--chrome-slide-duration)]`. Both wrappers gain `aria-hidden={previewMode}` + `inert={previewMode}` so the slid-off buttons leave the AT tree and the focus order.

- [Workspace3D.tsx](engineering/src/ui/workspaces/Workspace3D.tsx) — IconRail / right panel / visible-canvas wrappers use `top-[var(--chrome-top)] bottom-[var(--chrome-bottom)] left-[var(--chrome-left)] right-[var(--chrome-right)] w-[var(--chrome-left)] w-[var(--chrome-right)]`. The shared `slideTransition` const reads from the duration variable. All three wrappers gain `aria-hidden` + `inert` while preview is on. The visible-canvas wrapper also goes inert so the faded eye button doesn't catch focus; users exit via P / Esc when preview is on.

- [TopoModel.tsx](engineering/src/scene/TopoModel.tsx) — scale bar and compass positions become `bottom-[calc(var(--chrome-bottom)+var(--chrome-gutter))]`, `left-[calc(var(--chrome-left)+var(--chrome-gutter))]`, and `right-[calc(var(--chrome-right)+var(--chrome-gutter))]`. Fade duration uses the shared variable; both overlays gain `aria-hidden={previewMode}` (they're already `pointer-events-none` / non-focusable, so `inert` isn't required).

- [ViewportControls.tsx](engineering/src/ui/shell/ViewportControls.tsx), [ContextHint.tsx](engineering/src/ui/shell/ContextHint.tsx) — fade durations use the shared variable.

- **A11y improvements:**
  - **`prefers-reduced-motion`:** slide + fade snap (duration 0) for users who've opted out. The chrome still appears / disappears — only the motion is removed.
  - **`aria-hidden` + `inert`:** the four slid-off chrome wrappers and the visible-canvas wrapper are removed from the accessibility tree and the tab order while preview is on. Keyboard users no longer hit invisible focus targets; screen readers no longer announce off-screen UI. `inert` is React-19-native and gives focus / pointer / contenteditable removal in one boolean; `aria-hidden` is the screen-reader-targeted fallback for older AT.

- **Rollback** is mechanical: revert the six CSS-var insertions in `index.css`, restore the six magic-number constants at each call site, drop the `aria-hidden` / `inert` attributes. No JS API surface changed.

**Status:** Accepted. 2026-05-14.

---

## ADR-047 — Sun position from (time + date + location), not (azimuth + elevation)

**Decision:** Replace the two raw [`Slider`](engineering/src/ui/widgets/Slider.tsx) rows (Azimuth 0–360°, Elevation 5–85°) in [`DefaultPanel`](engineering/src/ui/panels/DefaultPanel.tsx) with the Time-of-Day + Season bars in [`SunControls`](engineering/src/ui/widgets/SunControls.tsx) (visual placeholder shipped in ADR-undocumented PRs [#233](https://github.com/USerdarER/maquett/pull/233) / [#235](https://github.com/USerdarER/maquett/pull/235), wired up here). App-level state `SunState = { az, el }` retires in favour of `SunInput = { timeOfDay: number; dayOfYear: number }`; the cartesian `(az, el)` becomes a derivation owned by [`Workspace3D`](engineering/src/ui/workspaces/Workspace3D.tsx), computed inside a `useMemo` from `(sun, importedScene.bbox)` via a new pure module [`scene/sunPosition.ts`](engineering/src/scene/sunPosition.ts) that wraps the `suncalc` npm package. [`scene/lighting.ts::updateSun`](engineering/src/scene/lighting.ts) keeps its `(azDeg, elDeg)` API unchanged.

`SunControls` becomes a controlled component (`{ timeOfDay, dayOfYear, onTimeChange, onDayChange }`). Each `TickBar` overlays a transparent, full-extent `<input type="range">` on top of the existing visual track + thumb so keyboard, touch, screen-reader, and pointer drag all work through the native input; the vermilion thumb is `pointer-events-none` and reads its position from the controlled value.

**Why:** Architects think *"what does the shadow look like at 3 PM in winter on this site"*, not *"what azimuth + elevation pair is that"*. The Phase 3 panel surfaced the raw spherical inputs because the lighting code consumed them directly; the bars in PR #233 / #235 surfaced the right mental model but stayed inert. This ADR finishes the conversion — the bars are now the input, lighting math reads derived values from `(site lat/lng, calendar date, local mean time)`, and the user never sees a degree number for the sun again. Defaults match the post-#235 placeholder (`timeOfDay: 720` = noon LMT, `dayOfYear: 0` = 1 Dec), so the panel boots in the same visual state it did inert.

**Why a library** (suncalc, ~5 KB MIT) rather than inline NOAA algorithm: getting the SPA / equation-of-time math right is non-trivial, the library is single-file and battle-tested across architectural-shadow tools, and the cost is a single dep with its own DefinitelyTyped definitions. The dependency boundary is fully contained — only `scene/sunPosition.ts` imports `suncalc`; the rest of the codebase sees a pure `computeSunPosition(input, lat, lng) → { az, el }` function.

**Why Local Mean Time, not civil clock time:** LMT means "12:00 = solar noon at this longitude" — the sun is roughly south at noon in the Northern Hemisphere regardless of which timezone the site sits in or whether it's currently on DST. Civil time would require shipping IANA timezone data + DST rules and resolving `(lat, lng) → tz`, which is ~50 KB of dependency for accuracy that shadow studies don't need. The plan question asked the user to confirm LMT; they did.

**Why a fixed reference year (anchor: 1 December 2024):** PR #235 anchored the Season bar at December so each visual quarter maps to a meteorological season. `dayOfYear = 0` therefore means "1 Dec" and we anchor at `Date.UTC(2024, 11, 1)`, rolling forward via `setUTCDate(1 + dayOfYear)`. Year fixed means the same `(timeOfDay, dayOfYear)` always produces the same sun position — shadow studies are reproducible. `setUTCDate` handles the crossing into 2025 transparently for `dayOfYear ≥ 31`.

**Why derive in `Workspace3D`, not `App.tsx`:** [`App.tsx`](engineering/src/App.tsx) is a layout component — it owns `vis` / `sun` / `locked` because all three need to flow into `Workspace3D`. App never *consumes* `(az, el)`. Putting the derivation in App would force the layout component to import scene math, which is the wrong direction of dependency. [`Workspace3D`](engineering/src/ui/workspaces/Workspace3D.tsx) is the only consumer (it forwards to `TopoModel.lightAngle` / `lightElevation`); co-locating the derivation with the consumer also means a hypothetical Workspace2D shadow preview could derive differently from the same `SunInput` without forcing App to know.

**Azimuth convention conversion** (load-bearing detail, written down so it survives a future refactor): SunCalc's README defines `getPosition` azimuth as *radians from south, measured westward* (south = 0, west = π/2, north = π, east = 3π/2). [`lighting.ts::updateSun`](engineering/src/scene/lighting.ts) uses *degrees from north, measured eastward* (north = 0, east = 90, south = 180, west = 270). Both sweep clockwise on a standard top-down compass — they just start from opposite cardinals — so the correct mapping is `azLighting = (suncalcAzDeg + 180) mod 360`. The original plan claimed `(180 − suncalcAzDeg)`; that's wrong, and the morning-sun unit test (London 06:00 22 Jun ⇒ `az < 90°`) caught it on the first run before the dev server saw the bug. Pinned by [`sunPosition.test.ts`](engineering/src/scene/sunPosition.test.ts): future sign flips fail there first.

**Why a transparent native range input overlaid on the visual track:** Native `<input type="range">` gives keyboard arrows / Home / End / Page Up-Down / Tab focus / `aria-label` / VoiceOver / TalkBack / touch drag for free. Re-implementing those by hand on the existing `<div>`-based `TickBar` would be a lot of code that the platform already ships. The visible thumb stays as-is (pointer-events-none div, position driven by the controlled value); the input sits underneath at `opacity-0 absolute inset-0` and absorbs all interaction. Touch hit zone is 12 px tall — borderline for tablet (iOS recommends ≥44 px); flagged as a polish follow-up but not blocking for desktop.

**Why clamp `el` at 0° (no proper night handling yet):** Below-horizon sun would make the directional light's vector cross the ground plane, producing weird upward shadows. Hiding the light entirely at night is a bigger change (renderer goes flat-ambient) and easy to get wrong in a hurry. Clamping at the horizon preserves a valid `(az, el)` pair, makes shadows go very long at dawn/dusk (which is pedagogically correct), and the old slider's `min=5°` floor means the panel literally cannot reach a regression case. A `// TODO` in `sunPosition.ts` marks where proper night handling will land.

**Alternatives considered:**

- *Inline solar-position algorithm (no dependency).* ~60 lines of trig (NOAA SPA / Reda-Andreas). Rejected: single-purpose dep is small, the math is non-obvious, and one library upgrade is cheaper to audit than locally-maintained astronomy code.

- *Keep `SunState = { az, el }` and only swap the UI.* Would force a one-shot conversion at the panel boundary or two parallel pieces of state. Cleaner to make `SunInput` the new source of truth and treat `(az, el)` as purely derived — the lighting layer never gains a "where did this come from" coupling.

- *Civil clock time with IANA timezone lookup* (e.g. `tz-lookup`). Rejected for the dependency cost + the DST complexity (a Mar / Nov "12:00" doesn't actually shift the sun's position; only the user's wall clock). Architects do shadow studies in solar time anyway.

- *Year drifts with `new Date()` (current year as anchor).* Rejected: today's June 22 ≠ next year's June 22 (leap years; the sun is in *almost* the same place, but the bar value → render mapping would silently change across years). Pin the year, document why, move on.

- *Derive `(az, el)` in `App.tsx` instead of `Workspace3D`.* Considered briefly so the App-level prop staying called `sun` could keep its computed shape. Rejected per the dependency-direction argument above.

- *Persist `SunInput` in [`useEditState`](engineering/src/editing/useEditState.ts) so undo/redo includes time-of-day changes.* Rejected for v1: sun is *view state* (like the camera position or active tab), not *scene state*. Persisting it would put a slider drag onto the undo stack, which is not the affordance users expect from undo. Worth revisiting if "compare two suns" becomes a feature.

**Consequences:**

- [package.json](engineering/package.json) gains `suncalc: ^1.9.0` (runtime) and `@types/suncalc: ^1.9.2` (devDependencies). Single new transitive: none — suncalc has zero deps.

- New [scene/sunPosition.ts](engineering/src/scene/sunPosition.ts) — ~60 lines. Exports `SunInput`, `DEFAULT_SUN_INPUT`, `computeSunPosition`. Single dependency on `suncalc`; pure function, no React.

- New [scene/sunPosition.test.ts](engineering/src/scene/sunPosition.test.ts) — 3 convention-pinning cases. London noon June 22 (sun south + high, anchors the conversion sign), London noon Dec 21 (low elevation, anchors seasonal swing), London 06:00 June 22 (sun east, anchors morning direction). Tolerance ±3° — shadow study, not navigation.

- [ui/widgets/SunControls.tsx](engineering/src/ui/widgets/SunControls.tsx) — `TIME` / `SEASON` constants removed; component takes `{ timeOfDay, dayOfYear, onTimeChange, onDayChange }`. Inner `TickBar` grows `{ value, min, max, step, onChange, ariaLabel }` and renders a transparent `<input type="range" className="absolute inset-0 opacity-0">` underneath the visual thumb. The 5-tick / split-icons structure from PR #235 is preserved as-is.

- [ui/panels/DefaultPanel.tsx](engineering/src/ui/panels/DefaultPanel.tsx) — `Slider` import dropped; `SunState` type export dropped (replaced by re-using `SunInput` from `scene/sunPosition`). The `<SectionLabel>Sun Position</SectionLabel>` plus both `<Slider>` rows are gone; `<SunControls />` is wired with the four props. The divider between Sun and Layers stays.

- [ui/workspaces/Workspace3D.tsx](engineering/src/ui/workspaces/Workspace3D.tsx) — imports `computeSunPosition` and `SunInput` from `scene/sunPosition`. A new `useMemo` reads `state.importedScene?.bbox`, computes the centre, calls `computeSunPosition`, and feeds the result to `TopoModel.lightAngle` / `lightElevation`. Memo dependencies: `[sun, bbox]` (object identity; bbox is a stable reference for the lifetime of the import). The fallback `{ az: 0, el: 45 }` is unreachable in practice — Workspace3D only mounts when `state.importedScene !== null` — but keeps the type honest.

- [App.tsx](engineering/src/App.tsx) — imports `DEFAULT_SUN_INPUT` + `SunInput` from `scene/sunPosition`; `useState<SunInput>(DEFAULT_SUN_INPUT)` replaces the `{ az: 45, el: 55 }` literal. State comment block updated.

- [scene/lighting.ts](engineering/src/scene/lighting.ts), [scene/TopoModel.tsx](engineering/src/scene/TopoModel.tsx) — **untouched**. `updateSun(light, azDeg, elDeg)` continues to be the single conversion from spherical to cartesian; `TopoModel`'s `lightAngle` / `lightElevation` props keep the same shape.

- **No migration / persistence concerns.** Nothing on disk or in URL params held the old `{ az, el }`. The state lives only in `useState`, so a hard reload re-initialises from `DEFAULT_SUN_INPUT` cleanly.

- **A11y:** the hidden range inputs receive `aria-label="Time of day"` / `aria-label="Day of year"`, take focus, and respond to arrow keys, Home / End, Page Up / Down. VoiceOver and TalkBack announce the value with the label. Touch hit zone (12 px tall) is sub-optimal for tablet — flagged as polish.

- **Rollback** is mechanical: revert the six modified files, drop `sunPosition.ts` + its test, `npm uninstall suncalc @types/suncalc`. No data is in flight.

**Status:** Accepted. 2026-05-15.

## ADR-048 — Right panel becomes Site + Tool tabs (PanelShell context-suppressed for nested calls)

**Decision:** Replace the four-way exclusive panel swap in [`Workspace3D`](engineering/src/ui/workspaces/Workspace3D.tsx) (Default → Selection → Tool → Help) with a tab-based shell when no building is selected. A new [`TabbedRightPanel`](engineering/src/ui/panels/TabbedRightPanel.tsx) owns the outer 296 px aside and renders two tabs: **Site** (always present — the renamed Site / Layers content with sun controls, layers list, environment toggles) and an optional **Tool** tab (label = active tool, content = the tool's existing per-tool panel) that appears whenever a non-`select` icon is active on the rail. Building selection (`selectedId != null` with no tool active) still does a full-panel swap to [`SelectionPanel`](engineering/src/ui/panels/SelectionPanel.tsx) — the tabs do not apply to that path. Tool-wins-over-selection precedence is preserved: with a tool active, tabs render even if a building is also selected.

To avoid refactoring 12 leaf panel components (DefaultPanel + 11 tool panels), each of which renders its own `<PanelShell title=... subtitle=...>` wrapper, [`PanelShell`](engineering/src/ui/panels/PanelShell.tsx) gains a React context (`PanelShellContext`). When `bare === true` (set by `<PanelShellProvider bare={true}>` inside `TabbedRightPanel`), `PanelShell` renders only its `children` — no aside, no header, no scroll container. The leaf panels stay untouched; their inner `PanelShell` wrappers collapse to transparent passthroughs whenever they're nested inside a tab. The outer `TabbedRightPanel` provides the single shell and scroll container.

Tool labels move to a shared [`toolMode.ts`](engineering/src/ui/toolMode.ts) source: `TOOL_LABELS` (long form, used by [`IconRail`](engineering/src/ui/shell/IconRail.tsx) tooltips) + `TOOL_TAB_LABELS` (short form, used by the tab strip — "Help" instead of "Controls & keys", "Settings" instead of "Preferences", etc.). The location-info subtitle (`bboxLabel · WxHm · area m²`) extracts from `DefaultPanel` to a `formatSiteSubtitle(scene)` helper in [`ui/format.ts`](engineering/src/ui/format.ts) so `TabbedRightPanel` can render it on the Site tab without re-importing the leaf panel's internals.

Active-tab state is local to `TabbedRightPanel` (`useState<"site" | "tool">`). Auto-focus on tool transition uses the React-recommended render-time state-adjustment pattern (track `prevTool`, compare against current `activeTool`, call `setActiveTab` during render if they differ) instead of a `useEffect` — sidesteps the `react-hooks/set-state-in-effect` lint rule and the cascading-render warning. Manual tab clicks via the strip are honored between transitions; the user can open Site while a tool is active without losing the tool's scene side-effects (Draw mode, Measure mode all stay live).

**Why:** Selecting a rail tool today *replaces* the entire Site / Layers panel — a Draw or Measure session loses visibility of the layer toggles and the time / season sliders. Architecture students iterating on a massing model often want to dim a layer or shift the sun while a tool is mid-use; today they have to deactivate the tool, do the layer/sun adjustment, then reactivate. Tabs keep both panels reachable in one click.

**Why context suppression instead of refactoring leaf panels:** The alternative — strip `<PanelShell>` from each of the 12 leaf panels and push wrapping into callers — would touch every tool panel for a structural change unrelated to its content. Context-based suppression touches only `PanelShell` itself + the new container; the leaf panels remain a one-line change away from being usable in either tabbed or standalone contexts (e.g. SelectionPanel still calls `PanelShell` directly and gets the full chrome). The "magic" is contained in one file with documentation in the header comment.

**Why a render-time state-adjustment for auto-focus:** A `useEffect(() => setActiveTab(...), [activeTool])` triggers the [`react-hooks/set-state-in-effect`](https://react.dev/learn/you-might-not-need-an-effect#adjusting-some-state-when-a-prop-changes) lint rule and produces a brief visible state where the tab strip has updated but content hasn't. Tracking `prevTool` in state and re-syncing during render runs in the same React commit — no double render, no lint disable. Pattern lifted directly from React docs.

**Why short labels for tabs:** The rail's tooltip can be three words ("Draw volume", "Terrain sculpt", "Controls & keys"); a tab strip in a 296 px panel cannot. `TOOL_TAB_LABELS` provides one-word equivalents that fit the strip without truncation. Two parallel maps is preferable to a single label that's awkwardly long for tabs or awkwardly terse for tooltips.

**Why building selection stays a full swap:** SelectionPanel surfaces building-specific edit controls (rename, floor count, material) — content that doesn't compete with site-level information. The user picked the building to act on it, so promoting it to full panel space matches intent. A future ADR can revisit promoting selection to a third tab if multi-context editing surfaces a need; v1 keeps the existing behavior intact.

**Alternatives considered:**

- *Refactor every leaf panel to be body-only, push `PanelShell` wrapping to callers.* Rejected for scope: 12 file edits for a structural cleanup that the context approach gets for free. If a future panel grows a custom shell shape, the refactor becomes worth doing — but not today.

- *Make tabs always show (Site + Layers as separate tabs by default, Tool as third).* Considered during planning. Rejected after asking the user — they preferred a single Site tab containing the full SITE/LAYERS content (location, sun, layers, environment) with the Tool tab as the only conditional addition. Two parallel "always present" tabs would split content the user already navigates as one.

- *Keep ToolPanel rendering Tool's own `PanelShell` and stack it visually below tabs.* Would skip the context plumbing but produces double headers (tab strip + tool panel's own title bar). Confusing visual hierarchy.

- *Use `useEffect` with `eslint-disable react-hooks/set-state-in-effect`.* The codebase has one prior precedent ([`Workspace3D` siteRequest effect](engineering/src/ui/workspaces/Workspace3D.tsx)) so the pattern isn't novel. Rejected because the render-time alternative is the React-documented "you might not need an effect" pattern and avoids both the lint disable and the cascading-render warning.

- *Promote SelectionPanel to a third tab too, so selection never swaps the panel.* Rejected for v1 — adds tab complexity without a confirmed user need. The current swap reads as a clear "you're acting on a building now" affordance; tabs would dilute that signal.

**Consequences:**

- New [ui/widgets/Tabs.tsx](engineering/src/ui/widgets/Tabs.tsx) — controlled tab-strip primitive. Mono-cap labels matching `SectionLabel`'s typography (`font-mono text-[10px] uppercase tracking-[2px]`); active tab gets `text-hi` + `border-warm-edge` underline; inactive `text-dim` with hover transition to `text-accent`. Reuses existing tokens — no new design tokens or Tailwind config.

- New [ui/panels/TabbedRightPanel.tsx](engineering/src/ui/panels/TabbedRightPanel.tsx) — owns the outer `PanelShell` + `Tabs` strip + active-tab state. Reads `activeTool` (the `ActiveTool` minus `null` and `"select"`) and the existing prop bundles for `DefaultPanel` and `ToolPanel`. The `effectiveTab` derivation clamps `"tool"` back to `"site"` if `activeTool` is null (defensive — handles the one-frame window where a tool was just deactivated but render hasn't re-fired).

- [ui/panels/PanelShell.tsx](engineering/src/ui/panels/PanelShell.tsx) — `PanelShellContext` + `PanelShellProvider` exported alongside the existing `PanelShell`. Three new optional props on `PanelShell`: `tabs`, `activeTab`, `onTabChange`. When `tabs` is non-empty, the header renders the `<Tabs>` strip in place of the title text. When the context's `bare === true`, the component returns its `children` directly — no aside, no header, no scroll container.

- [ui/toolMode.ts](engineering/src/ui/toolMode.ts) — new exported `ToolId = NonNullable<ActiveTool>` type alias, `TOOL_LABELS` (long form), `TOOL_TAB_LABELS` (short form). Both maps are `Record<ToolId, string>` — adding a new tool to the `ActiveTool` union forces a TS error in both maps until labels exist.

- [ui/shell/IconRail.tsx](engineering/src/ui/shell/IconRail.tsx) — `RailTool.label` field deleted; `RailButton` reads `TOOL_LABELS[item.id]` instead. Behavior unchanged; eliminates one source of label drift.

- [ui/format.ts](engineering/src/ui/format.ts) — new `formatSiteSubtitle(scene)` helper takes the location-string composition out of `DefaultPanel`. Imports `ImportedScene` from `geo/types`. Self-contained pure function.

- [ui/panels/DefaultPanel.tsx](engineering/src/ui/panels/DefaultPanel.tsx) — uses the helper instead of inline composition. The component still calls `<PanelShell title="Site / Layers" subtitle={subtitle}>...</PanelShell>` because the context suppresses that wrapper when nested inside `TabbedRightPanel`. The literal title `"Site / Layers"` is no longer surfaced to the user — the tab label "Site" supersedes it — but the prop is kept for any standalone-rendering path (none today).

- [ui/workspaces/Workspace3D.tsx](engineering/src/ui/workspaces/Workspace3D.tsx) — the four-branch ternary panel router collapses to a two-branch one: `selectedId != null && toolForTab == null` → `SelectionPanel` (full swap); else → `TabbedRightPanel`. `DefaultPanel` and `ToolPanel` direct imports drop in favor of `TabbedRightPanel`. Routing comment updated.

- All 11 per-tool panel files (`tools/DrawPanel.tsx` … `tools/SettingsPanel.tsx`) — **untouched**. Their inner `PanelShell` calls now collapse to passthroughs when rendered inside the Tool tab.

- `SelectionPanel.tsx` — **untouched**. Building-selection flow unchanged.

- **Type-check / lint / build all clean.** The render-time state-adjustment pattern passed `react-hooks/set-state-in-effect`. `formatSiteSubtitle` lives in `format.ts` (not `DefaultPanel.tsx`) to satisfy `react-refresh/only-export-components` — files in the components folder must export only components.

- **A11y:** tab buttons get `aria-pressed={active}`, the rail's pre-existing `aria-label` flow continues. No new ARIA roles needed (`role="tablist"` / `role="tab"` would require also implementing keyboard arrow-navigation per the WAI-ARIA tabs pattern; current pressed-button strip works for v1, can graduate to a full ARIA tabs widget in a follow-up if needed).

- **Verification flow** (manual, via dev server + sample import): single Site tab on cold load → click Draw rail icon → "Draw" tab appears + auto-focuses with warm underline → click Site tab → switches view, Draw rail icon stays highlighted, sun controls still work → click Draw icon to deselect → tab disappears, Site reactivates → click Measure → "Measure" replaces previous Tool tab content/label → click Help → tab labelled "Help" (shortened from "Controls & keys"). All checks pass.

- **Rollback** is mechanical: revert the six modified files, delete `Tabs.tsx` + `TabbedRightPanel.tsx`. No data or state migration involved.

**Status:** Accepted. 2026-05-15.

## ADR-049 — Select tool gets its own tab; SelectPanel switches between cheat-sheet and SelectionPanel

**Decision:** [`select`](engineering/src/ui/toolMode.ts) joins the other rail tools as a fully-tabbed mode. The `toolForTab = tool != null && tool !== "select" ? tool : null` filter from [ADR-048](#adr-048--right-panel-becomes-site--tool-tabs-panelshell-context-suppressed-for-nested-calls) drops; [`Workspace3D`](engineering/src/ui/workspaces/Workspace3D.tsx) now passes the raw `tool` to [`TabbedRightPanel`](engineering/src/ui/panels/TabbedRightPanel.tsx). A new [`SelectPanel`](engineering/src/ui/panels/tools/SelectPanel.tsx) takes the Select tab body and switches on `state.selectedId`:

- `selectedId === null` → renders a cheat-sheet card (`Select building [Click]`, `Clear selection [Esc]`, `Delete selected [Del]`) using the existing [`KeybindingCard`](engineering/src/ui/widgets/KeybindingCard.tsx) widget.
- `selectedId !== null` → delegates to [`SelectionPanel`](engineering/src/ui/panels/SelectionPanel.tsx) (`<SelectionPanel key={selectedId} id={selectedId} />`), which keeps its `key`-on-id re-mount semantics so its stub `useState` fields (roof picker, material picker, window-ratio slider) re-init when the user picks a different building.

The full-panel `SelectionPanel` swap branch in `Workspace3D` (`selectedId != null && toolForTab == null`) deletes — under the new routing it is unreachable. Selection only exists while `mode === "select"` ([`useSceneInteraction.ts:64`](engineering/src/editing/useSceneInteraction.ts#L64)), and `mode === "select"` only becomes true under the `select` tool, which now always routes through `TabbedRightPanel → SelectPanel`.

**Why:** ADR-048 made every rail tool open a tab so the user keeps the Site / Layers panel reachable mid-action — except `select`, which kept the legacy "click a building → entire panel becomes SelectionPanel" full-swap. That gap was confusing for two reasons: (1) activating Select with no building yet picked left the panel in Site mode with no signal that a tool was even live, and (2) once a building was picked, the Site tab vanished — the very lossy-context problem ADR-048 fixed for every other tool. Both states now live inside the Select tab; the Site tab stays reachable in either.

The empty-state cheat-sheet is the affordance the prototype already used in [`HelpPanel`](engineering/src/ui/panels/tools/HelpPanel.tsx) (`SELECTION_KEYS`); pulling it into the Select tab gives the user an inline "what does this tool do" hint without forcing a trip to Help.

**Why one tab body that switches, not a third tab for the selected building:** A "Select" tab plus a separate "Building" tab would force an extra click to reach building info after picking and would lose the selection's tight coupling to the tool itself. The user is in Select mode *because* they want to pick something — making the picked-result body share the slot keeps the flow one-step.

**Why delegate to `SelectionPanel` rather than inline its content:** `SelectionPanel` already handles the full geometry / roof / material / façade / footer surface with its `useState` stubs and `useEditState` dispatch wiring. Re-rendering it under the bare `PanelShellProvider` (ADR-048) collapses its internal `<PanelShell>` to a passthrough — same context-suppression mechanism that lets the other tool panels nest cleanly. Zero changes to `SelectionPanel.tsx`.

**Why drop the `Workspace3D` fallback rather than keep it as defensive dead code:** Dead branches read as live ones to future readers and grow stale. The invariant ("selection ⇒ select mode") is enforced by [`useSceneInteraction`](engineering/src/editing/useSceneInteraction.ts#L64) and the `enterSelectMode` / `cancelSelect` reducer cases — if a future change ever broke that invariant, an explicit fallback would mask the regression instead of surfacing it. Better to let the unreachable case crash loud than to hide it.

**Alternatives considered:**

- *Keep the full-panel `SelectionPanel` swap when a building is selected; only show the cheat-sheet inside the Select tab when nothing is picked.* Rejected — it would re-introduce the "tabs vanish mid-edit" lossy-context problem ADR-048 fixed for every other tool. The user explicitly described the swap as the desired behavior in the request ("when something is selected it should show the info about it" — inside the Select tab).

- *Promote SelectionPanel to its own third tab* ("Site / Select / Building"). Rejected for adding tab-strip width pressure and a redundant click. The Selection tab already exists for the act of selecting; the picked building belongs there.

- *Inline the SELECTION rows in `SelectPanel` directly.* Worked, but `KeybindingCard` is the existing primitive for exactly this pattern (used by HelpPanel + every other tool's bottom-of-panel cheat sheet). Reusing it keeps typography and spacing in lockstep with the rest of the UI.

- *De-duplicate `SELECTION_KEYS` between [`HelpPanel`](engineering/src/ui/panels/tools/HelpPanel.tsx) and `SelectPanel`.* Considered — they're literal duplicates of three rows. Rejected because exporting the array from `HelpPanel` would trip `react-refresh/only-export-components` (component files must export only components), and a shared constants file for three lines is more indirection than the duplication. If a third caller appears, promote then.

**Consequences:**

- New [ui/panels/tools/SelectPanel.tsx](engineering/src/ui/panels/tools/SelectPanel.tsx) — under 30 lines including the header comment. Reads `state.selectedId` via `useEditState`; renders either `KeybindingCard rows={SELECTION_KEYS}` under a `SectionLabel` "Selection" or `<SelectionPanel key={selectedId} id={selectedId} />`. Wraps in `<PanelShell title="Selection">` for parity with the other tool panels (the wrapper collapses to a passthrough under the bare context).

- [ui/panels/ToolPanel.tsx](engineering/src/ui/panels/ToolPanel.tsx) — `case "select": return <SelectPanel />;` added at the top of the switch. Header comment trimmed: the legacy "Step 11 mounts via Default → Selection routing" callout is replaced by a one-line note that Select has its own panel which switches internally. No prop changes — `SelectPanel` reads selection via `useEditState`, no plumbing through `ToolPanel`.

- [ui/workspaces/Workspace3D.tsx](engineering/src/ui/workspaces/Workspace3D.tsx) — `toolForTab` derivation deletes; the panel becomes a single expression `<TabbedRightPanel activeTool={tool} ... />`. The `selectedId != null && toolForTab == null` branch and the `SelectionPanel` import drop. Routing comment rewritten to match: Site tab always; second tab whenever a tool is active; Select swaps internally.

- `SelectionPanel.tsx`, `TabbedRightPanel.tsx`, `PanelShell.tsx`, all 10 other tool panels — **untouched**. Same context-suppression mechanism as ADR-048; no new wiring.

- **Type-check / lint / build all clean.** `SelectPanel` lives under `panels/tools/` so `react-refresh/only-export-components` is satisfied (only the component is exported).

- **Verification flow** (end-to-end on a Beyoğlu import via the dev server): activate Select → Site + Select tabs appear, Select auto-focused, body shows "SELECTION" `SectionLabel` + cheat-sheet card with Click / Esc / Del rows. Click a building (raycast lands on Building #204) → tabs stay (Site + Select), body swaps to the full SelectionPanel surface (name input, GEOMETRY with Floors / Height / Footprint / Volume / Vertices, ROOF, MATERIAL, FAÇADE, DELETE / DUPLICATE). Site tab still reachable in both states. All checks pass; production build clean.

- **Rollback** is mechanical: delete `SelectPanel.tsx`, revert `ToolPanel.tsx` (drop the `case "select"`), restore the `toolForTab` filter + `SelectionPanel` fallback in `Workspace3D.tsx`. No state, persistence, or reducer changes involved.

**Status:** Accepted. 2026-05-15. Extends [ADR-048](#adr-048--right-panel-becomes-site--tool-tabs-panelshell-context-suppressed-for-nested-calls).

---

## ADR-050 — Site panel header shows a reverse-geocoded place name; raw coords / dimensions / area live only in the status bar

**Decision:** The right-panel **Site** tab subtitle stops echoing `coords · W×H` and instead shows a human place name. The bottom [`StatusBar`](engineering/src/ui/shell/StatusBar.tsx) becomes the single home for raw site metadata: the total area `m²` that used to trail `formatSiteSubtitle` moves into the status bar (a new segment immediately after `…m × …m site`), and `formatSiteSubtitle` is deleted entirely ([`formatBboxCenter`](engineering/src/ui/format.ts) stays — the status bar still uses it). The name is obtained by reverse-geocoding the bbox centre on import via a new best-effort module [`geo/reverseGeocode.ts`](engineering/src/geo/reverseGeocode.ts), called from [`App.tsx`](engineering/src/App.tsx)'s `handleConfirmBbox` in parallel with the OSM/elevation fetches and merged onto the dispatched `ImportedScene` (new optional `name?: string` in [`geo/types.ts`](engineering/src/geo/types.ts)). [`TabbedRightPanel`](engineering/src/ui/panels/TabbedRightPanel.tsx) renders `scene.name ?? "Untitled Site"`; [`DefaultPanel`](engineering/src/ui/panels/DefaultPanel.tsx)'s now-orphaned `subtitle` (already suppressed by ADR-048's bare `PanelShell`) is removed.

**Why:** The status bar already carries `● <coords>` and `<W>m × <H>m site`, so repeating them in the panel header is dead pixels. Consolidating *all* raw figures (coords, dimensions, total m²) into the status bar lets the panel header carry the one thing it didn't before — *where this site actually is* — which is the question a user looking at a massing model actually has.

**Why reverse-geocode (not the map-picker search text, an editable field, or the project name):** The user chose this when asked. The Nominatim search text is discarded at import (`onConfirm` never carried it) and can be stale relative to a hand-drawn bbox; an editable name is a different UX (and "show the name" reads as display, not data entry); the project name is a hardcoded, project-level concept shown in TopChrome. Reverse-geocoding the actual drawn centre is always accurate to the imported area regardless of how the user got there.

**Why granularity scales with the imported area:** First implementation always took the *narrowest* address key, so a ~1.9 km central-Istanbul import was labelled `Cankurtaran Mahallesi` — a single neighbourhood, misleading for an area spanning many. Imports cap at 2 km × 2 km, so the label must coarsen with size. We keep the full Nominatim `address` breadcrumb (default reverse zoom returns the whole hierarchy up to country) and pick the level matching the bbox's larger side: **≤ 500 m** → neighbourhood, **≤ 1 km** → suburb, **> 1 km** → district / city. The reported case now reads `Fatih, Türkiye`. Choosing the tier ourselves from the full response (rather than tuning Nominatim's `zoom` param) keeps the logic pure, deterministic, and unit-testable without a network round-trip.

**Why run it in `App.tsx` in parallel, not inside `importFromBbox`:** [`importOrchestrator.test.ts`](engineering/src/geo/importOrchestrator.test.ts) installs a strict `globalThis.fetch` router that throws on any unrouted URL — adding the geocode fetch inside the orchestrator would destabilise that well-tested module and force test churn. `handleConfirmBbox` is the single production call site (both the cold-start `ImportLanding` and the modal `MapPicker` route through it), so doing it there covers every path. The lookup is kicked off *before* the import `await` so the Nominatim round-trip overlaps the OSM/elevation fetches — ~zero added wall-clock.

**Why best-effort with a neutral fallback:** Geocoding is purely cosmetic; the import must never block or fail on it. Every failure path (non-OK response, Nominatim `"unable to geocode"`, parse error, timeout, abort) resolves to `undefined`; `reverseGeocodeName` never throws, and the header falls back to `"Untitled Site"` (mirrors the app's existing "Untitled Project" wording — deliberately *not* coords, since removing the redundant coords is the whole point).

**Alternatives considered:**

- *Keep coords/dims in the panel and just append the name.* Rejected — the redundancy with the status bar is exactly what the user flagged; the panel header has little vertical room and a long breadcrumb already risks wrapping.
- *Reverse-geocode inside `importFromBbox`.* Conceptually cleaner (scene "complete" from the orchestrator) but breaks the strict fetch-router tests and adds orchestrator test churn for a cosmetic field. Not worth it.
- *Drive granularity via Nominatim's `zoom` parameter.* Works, but the returned `address` content then varies by request and the behaviour can't be unit-tested without mocking the network per tier. Self-selecting from the full breadcrumb is deterministic and covered by pure tests.
- *Searched-place-name / editable-name / project-name sources.* See "Why reverse-geocode" above.

**Consequences:**

- New [`geo/reverseGeocode.ts`](engineering/src/geo/reverseGeocode.ts) — `reverseGeocodeName(bbox)` + pure, exported `estimateMaxSideMeters` / `pickPlaceName`. Reuses [`httpClient`](engineering/src/geo/httpClient.ts)'s `fetchWithTimeout` + `MAQUETT_USER_AGENT`, matching the OSM/elevation fetchers.
- New [`geo/reverseGeocode.test.ts`](engineering/src/geo/reverseGeocode.test.ts) — 15 vitest cases pinning the size→tier selection (incl. the exact reported Istanbul case → `Fatih, Türkiye`), region/dedupe/`display_name` fallbacks, and the never-throws contract (non-OK / network error / `error` payload via stubbed `fetch`).
- [`geo/types.ts`](engineering/src/geo/types.ts) `ImportedScene` gains optional `name?: string` (same "optional — older scenes lack it" convention as `landscape?`/`trees?`/`walls?`). No reducer change — the name is spread onto the scene before `importScene` dispatches.
- [`App.tsx`](engineering/src/App.tsx) lazy-imports `reverseGeocode` alongside `importOrchestrator` on the same dynamic-import boundary; geocode promise started pre-`await`, merged post-`await`.
- [`StatusBar`](engineering/src/ui/shell/StatusBar.tsx) gains `area = sideW * sideH` and a `Math.round(area).toLocaleString()` `m²` segment after the site-dimensions span (rounded — the old subtitle showed an ugly float; matches the adjacent `.toFixed(0)` dimensions).
- [`ui/format.ts`](engineering/src/ui/format.ts) — `formatSiteSubtitle` and its now-unused `ImportedScene` import deleted; `formatBboxCenter` untouched.
- [`TabbedRightPanel`](engineering/src/ui/panels/TabbedRightPanel.tsx) / [`DefaultPanel`](engineering/src/ui/panels/DefaultPanel.tsx) — `formatSiteSubtitle` imports removed; the only behavioural change is the subtitle string.
- **Type-check / lint clean; full vitest suite 336 green (27 files; +1 file, +15 tests).** The geo suite incl. `importOrchestrator.test.ts` stays untouched and green — the design's explicit goal.
- **Verification limit:** the preview sandbox (fixed 384×414 viewport, ~84 px map, live map-draw + OSM/elevation/Nominatim round-trip) can't be driven here, so the size→granularity behaviour is verified by the new deterministic unit tests rather than an in-preview screenshot. End-to-end manual check: `npm run dev` → import a large area → header reads district/city, status bar carries coords + dims + m².
- **Rollback** is mechanical: delete `reverseGeocode.ts` + its test, drop `name?` from `ImportedScene`, revert the `App.tsx` import block, restore `formatSiteSubtitle` + its two call sites, drop the status-bar `m²` segment.

**Status:** Accepted. 2026-05-16. Builds on [ADR-048](#adr-048--right-panel-becomes-site--tool-tabs-panelshell-context-suppressed-for-nested-calls) (the visible subtitle is `TabbedRightPanel`'s; `DefaultPanel`'s is bare-suppressed).

---

## ADR-051 — Elevation grid density is adaptive (~30 m spacing) instead of a fixed 10×10; AWS Terrain Tiles becomes the default provider

**Decision:** The elevation grid is no longer a fixed 10×10. [`importFromBbox`](engineering/src/geo/importOrchestrator.ts) computes `cols`/`rows` from the bbox's real-world metres (the already-derived `proj.worldWidth`/`worldHeight`) via a new pure helper [`adaptiveGridSize`](engineering/src/geo/elevationImport.ts) so sample spacing tracks `TARGET_SPACING_M = 30` m regardless of area, clamped to `[MIN_GRID = 10, MAX_GRID = 70]`. The `ELEVATION_FETCHERS` dispatcher signature changes from `(bbox)` to `(bbox, cols, rows)`. [`DEFAULT_ELEVATION_PROVIDER`](engineering/src/geo/types.ts) flips from `"open-meteo"` to `"aws-terrain-tiles"`, and Open-Meteo's grid is capped lower (`OPEN_METEO_MAX_GRID = 25`). Flat mode is untouched (still a 2×2 zero grid). The terrain mesh `cellSize`/`TERRAIN_RES` are deliberately **not** changed. Full rationale and verification in [`adaptiveElevationGridSpec.md`](engineering/docs/adaptiveElevationGridSpec.md).

**Why:** A fixed 10×10 under-samples large imports badly — ~220 m spacing at the 2 km `BBOX_HARD_CAP_METRES` ceiling, smoothing real ridgelines/valleys flat. The source DEM is ~30 m globally, so a large site genuinely *has* that detail and the old grid threw it away. Sizing from the bbox keeps spacing ≈ the source resolution at any area; small sites are unchanged because `MIN_GRID` matches the historical grid.

**Why ~30 m and not finer:** The DEM has no real data below ~30 m (Copernicus GLO-30 / Joerd zoom-12 mosaic). A denser grid is pure interpolation at extra memory and `cdt2d` cost — fake detail. User-confirmed.

**Why AWS becomes the default:** [`fetchAwsTerrainElevationGrid`](engineering/src/geo/awsTerrainImport.ts) already downloads the full-res mosaic and discarded ~99.7% of it resampling to 10×10 — scaling the output grid is free, keyless, no quota, commercial-OK. It is the only provider that can deliver true full resolution cheaply, so it should be what users get by default. User-confirmed.

**Why Open-Meteo stays but is grid-capped:** Open-Meteo is a serial GET API capped at 25 coords/request. A ~30 m grid on a 2 km site is ~180 sequential requests (~30 s, rate-limit abuse). `OPEN_METEO_MAX_GRID = 25` → 25 serial GETs (a few seconds) — still ~3× finer than the old fixed 10×10 on a 2 km site. Parallelising Open-Meteo was rejected as out of scope (it stays the fallback, not the default).

**Why the mesh is left alone:** The rendered mesh tessellates at `cellSize = max(longest / 200, 8)` — 10 m at the 2 km cap, already finer than the new ~30 m grid, so the added grid detail is fully expressed. The 8 m floor is a deliberate cdt2d-perf decision ([`terrainCellSizeFloorSpec.md`](engineering/docs/terrainCellSizeFloorSpec.md)); scaling it would add triangles for zero real detail. The mesh-fidelity question was explicitly checked, not skipped.

**Alternatives considered:**

- *Keep the fixed grid, just raise the constant (e.g. 25×25).* Rejected — still wrong at both ends (wasteful on tiny sites, coarse on huge ones); spacing should track area, not be a single magic number.
- *Adaptive grid for both providers; parallelise Open-Meteo.* More code and retained rate-limit risk for a non-default provider. AWS already delivers the goal for free, so Open-Meteo only needs to stay usable, not optimal.
- *Sample finer than 30 m for a smoother look.* Rejected — no real data there; it only inflates `cdt2d` input and memory.
- *Scale the mesh `cellSize` too.* Unnecessary (mesh is already finer than the grid) and would regress the audited cdt2d perf budget.

**Consequences:**

- New exported pure `adaptiveGridSize` + constants (`TARGET_SPACING_M`, `MIN_GRID`, `MAX_GRID`, `OPEN_METEO_MAX_GRID`) in [`geo/elevationImport.ts`](engineering/src/geo/elevationImport.ts); both fetchers keep their `cols/rows` defaults for direct/unit-test callers.
- `ELEVATION_FETCHERS` dispatcher type widened to `(bbox, cols, rows)`; the call site threads the per-provider-capped dimensions. `type-check` enforces the new signature at every call site.
- [`geo/types.ts`](engineering/src/geo/types.ts) default provider flipped; `ELEVATION_PROVIDERS` copy and the provider doc-block de-staled (AWS no longer "lower resolution"; Open-Meteo noted as coarser on large areas). [`App.tsx`](engineering/src/App.tsx) and [`MapPicker.tsx`](engineering/src/ui/import/MapPicker.tsx) auto-flip via the constant — only now-stale comments were corrected; no new UI control (adaptive sizing is automatic).
- Stale "10×10 / ~99.7% thrown away" doc comments in [`geo/awsTerrainImport.ts`](engineering/src/geo/awsTerrainImport.ts) corrected.
- [`importOrchestrator.test.ts`](engineering/src/geo/importOrchestrator.test.ts): the default swap reroutes no-explicit-provider calls to AWS (unmocked by the Open-Meteo/Overpass router), so `elevationProvider: "open-meteo"` was added to the 8 legacy call sites that exercise the Open-Meteo mock (the flat-mode test is safe — it short-circuits elevation). Added shared `stubAwsDecode`/`installAwsFetchRouter` helpers and 3 new tests: AWS-is-default routing, AWS adaptive scale-up on a ~2 km bbox, and Open-Meteo capped at `OPEN_METEO_MAX_GRID`. New `adaptiveGridSize` suite in [`elevationImport.test.ts`](engineering/src/geo/elevationImport.test.ts) (clamps, ~30 m spacing, per-provider cap). Existing `fetchElevationGrid`/`fetchAwsTerrainElevationGrid` tests pass explicit dimensions → unchanged.
- New [`adaptiveElevationGridSpec.md`](engineering/docs/adaptiveElevationGridSpec.md).
- **Rollback** is mechanical: restore `DEFAULT_ELEVATION_PROVIDER = "open-meteo"`, revert the dispatcher signature to `(bbox)`, drop the helper + constants and the orchestrator sizing block, revert the test edits.

**Status:** Accepted. 2026-05-17. Mesh-side rationale builds on [ADR-035](#adr-035) (CDT terrain worker) and [`terrainCellSizeFloorSpec.md`](engineering/docs/terrainCellSizeFloorSpec.md).

---

## ADR-052 — Introduce a serverless data-acquisition backend (Hono on Cloudflare Pages Functions)

**Decision:** Add `engineering/functions/` — a TypeScript + [Hono](https://hono.dev) app deployed as **Cloudflare Pages Functions**, co-deployed by the existing `wrangler pages deploy` step (no CI change). All third-party geo traffic moves behind same-origin `/api/*` routes; the client `geo/` fetchers become thin `/api` callers behind a single base-URL constant, each **wrapped so a backend failure falls back to today's direct keyless call**. [`geo/types.ts`](engineering/src/geo/types.ts) becomes the shared client/server contract; [`importOrchestrator.ts`](engineering/src/geo/importOrchestrator.ts), every `scene/` converter, and [`coordinateConvert.ts`](engineering/src/geo/coordinateConvert.ts) are untouched — this is a data-acquisition layer only. The work is two phases on an **orthogonal "Backend track"** (not numbered product phases): **Backend Phase 1** — transparent proxy, zero behaviour change, key-ready ([`docs/BACKEND_PHASE_1/SPEC.md`](engineering/docs/BACKEND_PHASE_1/SPEC.md)); **Backend Phase 2** — keyed [OpenTopography](https://opentopography.org) high-accuracy elevation + R2/KV bbox cache, with graceful fallback to ADR-051's keyless adaptive AWS default ([`docs/BACKEND_PHASE_2/SPEC.md`](engineering/docs/BACKEND_PHASE_2/SPEC.md)).

**Why:** Maquett's accuracy ceiling is structural: it is keyless, browser-only, free, ≤2 km. Every meaningful accuracy upgrade (LiDAR/keyed DEMs, bulk building datasets, large rasters) needs either a secret key the browser can't hold or server-side clipping the browser can't do. A small backend removes the ceiling while changing nothing about what makes Maquett itself — its only three jobs are: hide API keys, clip/preprocess big geo data, and cache. The 3D scene, editing, export, and projection stay fully client-side.

**Why Cloudflare Pages Functions (not a standalone Worker, not Vercel):** the site already deploys to Cloudflare Pages via `wrangler pages deploy` in [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml), with `CLOUDFLARE_API_TOKEN` + `CLOUDFLARE_ACCOUNT_ID` already wired. A `functions/` directory is auto-discovered and co-deployed by that same command — zero new vendor, CI target, build pipeline, or domain. R2 + KV (Backend Phase 2's cache) live on the same account, and same-origin `/api/*` sidesteps CORS entirely.

**Why Hono:** a tiny TS-first router that runs natively on the Pages Functions / Workers runtime and is host-portable, so a later move off Pages Functions re-points a deploy target rather than rewriting routes.

**Why COG + `geotiff.js` (not a Python/GDAL container):** Backend Phase 2's only hard part is clipping DEM rasters. Cloud-Optimized GeoTIFFs read with `geotiff.js` HTTP range requests run in the Worker runtime in pure JS — no second language, no container, no separate deploy. The whole backend stays one TypeScript Pages-Functions artifact.

**Why a separate backend track (not numbered Phase 7/8):** the product roadmap is a linear feature sequence (massing → import → tools → export); a data-acquisition backend is orthogonal infrastructure that progresses independently and must not renumber or block product phases. User-confirmed.

**Why graceful degradation + no embedded secrets:** the OMC non-negotiable (no hardcoded secrets) plus the established best-effort precedent — [`reverseGeocode`](engineering/src/geo/reverseGeocode.ts) never blocks an import, Overpass mirror-fallback in [`osmImport.ts`](engineering/src/geo/osmImport.ts). The backend is optional by construction: if `/api` is unreachable or a key is unset, the client uses today's direct keyless path. The app must never hard-depend on the backend.

**Alternatives considered:**

- **Standalone Cloudflare Worker** — cleaner release isolation, but a second deploy target + CI plumbing for no current benefit. Pages Functions can be promoted to a dedicated Worker later if isolation is ever actually needed; deferring that cost is correct now.
- **Vercel Functions** — a second vendor, second deploy, second dashboard when Cloudflare Pages already hosts the site. Rejected on operational surface area.
- **Python + GDAL / `titiler` container** — best raster ecosystem, but drags in a container, a second runtime/language, and its own deploy. `geotiff.js` covers the actual need (bbox-clip a COG) without any of that.
- **Fold into numbered Phase 7/8** — rejected; infra is orthogonal to the feature roadmap and would contend with / renumber product phases.

**Consequences:**

- New `engineering/functions/` (Hono, TS) + minimal Pages config (`wrangler.toml`, `tsconfig.functions.json`). **Implementation correction (2026-05-18, issue [#250](https://github.com/USerdarER/maquett/issues/250)):** the original "no `.github/workflows` change" claim was wrong — CI ran `wrangler pages deploy engineering/dist` from the repo root, which discovers `./functions` at the repo root, not `engineering/functions/`. Resolved with a scoped `deploy.yml` tweak (wrangler-action `workingDirectory: engineering` + `pages deploy dist`) so Functions are discovered without moving the backend out of the app package. Still same vendor / workflow file / no new CI target or domain.
- Client fetchers ([`geo/osmImport.ts`](engineering/src/geo/osmImport.ts), [`geo/elevationImport.ts`](engineering/src/geo/elevationImport.ts), [`geo/awsTerrainImport.ts`](engineering/src/geo/awsTerrainImport.ts), [`geo/reverseGeocode.ts`](engineering/src/geo/reverseGeocode.ts), [`ui/import/MapPicker.tsx`](engineering/src/ui/import/MapPicker.tsx) search) re-pointed at `/api/*` behind one base-URL constant, each wrapped to fall back to the current direct call on backend failure. The OpenFreeMap basemap style (a MapLibre-internal fetch) is **not** proxied — out of scope.
- [`geo/httpClient.ts`](engineering/src/geo/httpClient.ts) `fetchWithTimeout` + `MAQUETT_USER_AGENT` retained; the server reuses the same timeout + identifying-User-Agent discipline toward upstreams.
- [`geo/types.ts`](engineering/src/geo/types.ts) becomes the shared client/server contract — no shape change in Backend Phase 1; Backend Phase 2 adds an additive `"opentopography"` `ElevationProvider`, mirroring [ADR-051](#adr-051)'s enum-extension precedent. [`importOrchestrator.ts`](engineering/src/geo/importOrchestrator.ts) + every `scene/` converter unchanged; no change to the scene, editing, export, or `coordinateConvert.ts`.
- Backend Phase 2 adds R2 (object cache, rounded-bbox key) + KV (metadata) bindings on the existing Cloudflare account and an OpenTopography key as a Pages environment secret — never in the bundle.
- Documentation only at this stage: ADR-052 + the two BACKEND_PHASE SPECs + an orthogonal ROADMAP "Backend track" + a PROGRESS entry. Implementation is gated on this ADR's acceptance and a tracking issue.
- Type-check / lint / vitest stay green at every step — Backend Phase 1 is non-breaking until the base-URL flip, and the strictly-tested `importOrchestrator` fetch-router is untouched.
- **Rollback** is mechanical: delete `engineering/functions/`, revert the client base-URL constant to the direct URLs, drop the R2/KV bindings + the OpenTopography secret. No data migration.

**Status:** Accepted. 2026-05-18. Builds on [ADR-051](#adr-051) (Backend Phase 2 layers a keyed provider over the keyless adaptive AWS default; the keyless path stays the fallback).

---

## ADR-053 — Remove Phase 3 no-op stubs and delete the design/ hand-off folder (reverses ADR-019's stub strategy)

**Decision:** Remove every non-functional UI element [ADR-019](#adr-019) shipped as a visible-but-inert placeholder, and delete the top-level `design/` hand-off folder together with the ~25 `// Visual reference: design/…` comments and doc references that point at it. Removed: the six dead rail tools + their panels (Extrude / Reshape / Roof / Paint / Terrain / Annotate), the 2D Plan placeholder workspace, and the embedded no-op controls inside otherwise-working panels — Selection roof / material / façade / duplicate; Draw floor-height + footprint + constraints; Measure mode / units / precision / behaviour; every Preferences input except the dark/light appearance toggle; the per-layer lock toggles; ground-grid + shadows env toggles; the "add layer" button; the project-menu button; the hardcoded "SAVED 2m ago" autosave label; and the Section "show cut hatch" toggle. Two now-dead CSS tokens (`--color-stroke-soft`, `--color-danger`) and ~13 now-unused icons are dropped. **Kept** (verified still functional): Select / Draw / Measure / Section tools; Help (static cheat-sheet) + Settings (dark/light); TopChrome brand / Undo / Redo / Import; SunControls + the nine layer eye-toggles; Selection name / floors / height / stats / delete; Section axis / position / angle / hide-back; ViewportControls, StatusBar, ContextHint.

**Why:** ADR-019 deliberately rendered unbuilt features as inert placeholders so the production shell could ship and be inspected before the heavy editing subsystems were built ("visual end state first"). That goal is met. The placeholders now mostly create confusion — controls that look live but do nothing — and noise in the code. With the shell long since validated, the inert controls cost more in clarity than they return. The `design/` folder was the prototype the shell was built from; it has no build- or run-time consumer (reference-only, ≈30 comments + a few docs), and git history preserves it, so it no longer needs to live in the tree.

**Alternatives considered:**

- *Hide the stubs behind a feature flag.* Rejected — reintroduces the very confusion this removes and keeps dead code on the books.
- *Keep `design/` for future reference.* Rejected — the user wants it gone; it is reference-only and fully recoverable from git history if a later phase needs the prototype.
- *Remove only the whole dead tools, leave the embedded stubs.* Considered; the user chose the full sweep for the cleanest end state.

**Consequences:**

- Deleted: the six `engineering/src/ui/panels/tools/*Panel.tsx` (Extrude / Reshape / Roof / Paint / Terrain / Annotate), `engineering/src/ui/workspaces/Workspace2D.tsx`, and the entire top-level `design/` directory.
- `ActiveTool` narrows to `select | draw | measure | section | help | settings`; the exhaustive `ToolPanel` switch + `ContextHint` record enforce completeness at compile time. The 2D workspace tab is removed from `TopChrome`, `ui/shell/workspaceTab.ts`, `StatusBar`, and `App.tsx`.
- The per-layer "lock" concept (UI-only, never enforced) is removed end-to-end (`DefaultPanel`, `TabbedRightPanel`, `Workspace3D`). `SectionState.showHatch` is dropped as orphaned.
- New [`docs/PHASE_3_CLEANUP/SPEC.md`](engineering/docs/PHASE_3_CLEANUP/SPEC.md). Historical docs (ADR-019, `docs/PHASE_3/SPEC.md`, `PROGRESS.md`, completed ROADMAP steps) keep their narrative; superseded / folder-removed banners point here.
- **Rollback** is a `git revert` of the change plus restoring `design/` from history.

**Status:** Accepted. 2026-05-22. Supersedes [ADR-019](#adr-019)'s stub strategy (the shell structure ADR-019 created remains).

---

## ADR-054 — Map picker: a fixed, resizable 2 km frame replaces freehand bbox drawing; the picker is north-locked and flat

**Decision:** Replace the draw-a-rectangle interaction in `MapPicker` with a screen-fixed selection **frame**: a 2 km × 2 km box centred on the map, resizable by dragging its 8 corner/side handles (left mouse, opposite edge anchored), capped at the existing 2 km hard limit. The map itself is panned with **left-drag** (maplibre's default `dragPan`) so the user slides their site under the frame, and is **north-locked and top-down** — rotation (`dragRotate`, touch rotation, keyboard rotation) is disabled and pitch is pinned to 0 (`maxPitch: 0`). The picker's 3D building-extrusion preview and the pitch-fade listeners are removed. The selection still emits the same axis-aligned `BBox`, so the import pipeline is untouched. The `GENERATION MODE` 3D/Flat control (which decides whether the *imported model* gets terrain) is **kept** — only the picker's own 3D *preview* is dropped.

**Why:** The freehand-draw + left-drag-rotate + right-drag-pan scheme was unintuitive for the target users (architecture students) and let people draw arbitrarily sized/positioned boxes that then tripped the 2 km cap or produced sparse imports. A fixed, always-present 2 km frame makes the supported area obvious, keeps every selection axis-aligned and within limits by construction, and reduces the picker to two left-mouse gestures (pan the map, drag a handle). North-up + top-down matches how site plans are read and removes a 3D preview that never fed the export.

**Implementation notes:**

- The frame is an **HTML overlay** in map-container pixels (not a maplibre layer). Its body is `pointer-events:none` so left-drag over it pans the map; only the handles capture pointer events to resize. The derived `BBox` is recomputed by **unprojecting the frame's screen corners** on every map `move` and on each resize step (bearing is 0, so screen-rect corners map straight onto an axis-aligned bbox).
- Initial size reuses `bboxMetres` (a 200 px horizontal sample → metres-per-pixel) to render ~2 km at any zoom with no hardcoded metres-per-degree; it targets the full 2 km cap (with a shrink-to-fit guard + a 1 m import-cap tolerance so sub-metre projection/FP noise can't disable Import). Resize **clamps** to the cap (shrinks the dragged edge back) rather than rejecting the step, so dragging outward grows the frame and stops exactly at 2 km.
- Frame init is seeded from a short **`setTimeout` poll** (map ref + non-zero container size), deliberately **not** `requestAnimationFrame` and **not** gated on `isStyleLoaded()` — `unproject` only needs the camera transform (set at construction), and a timer fires even when the tab isn't painting. (Discovered during verification: rAF and `isStyleLoaded()` are unreliable in a non-painting/preview context, which left the frame uninitialised.)

**Alternatives considered:**

- *Geo-pinned frame that scrolls with the map (drag body to move, drag empty map to pan).* Rejected — the user wants the frame to stay in the middle of the screen; "pan the map under a fixed frame" is the more literal and simpler model.
- *Fixed 2 km, move-only (no resize).* Rejected — the user explicitly wants corner/side resizing; 2 km is the default + cap, not a lock.
- *Keep drawing the box as a maplibre GeoJSON layer and recompute corners each frame to stay screen-fixed.* Rejected — handles need real DOM hit-targets anyway, so an HTML overlay is simpler and avoids per-frame layer churn.

**Consequences:**

- `engineering/src/ui/import/MapPicker.tsx`: removed the `view`/`draw` mode toggle (`⛶`), the `N↑` reset-view button, the custom pan/rotate/draw mouse handlers, `updateRectLayer`, the `bbox-rect` source/layers, and the `building-3d` extrusion layer + pitch listeners. Added the frame overlay + 8 handles, `initFrame`/`recomputeBbox`, the timer-based seed, and a "Reset frame" button. Sidebar copy updated (controls + intro).
- No changes downstream: `BBox`, `importOrchestrator`, the converters, and `coordinateConvert` are untouched (`bboxMetres` reused).
- New [`docs/mapPickerFixedFrameSpec.md`](engineering/docs/mapPickerFixedFrameSpec.md).
- **Rollback** is a `git revert` of the change.

**Status:** Accepted. 2026-05-22.

---

## ADR-055 — Map picker visual refresh: on-frame width/height + corner-coordinate readouts, dark corner-only handles

**Decision:** Surface the selection's measurements directly on the `MapPicker` frame. The selection's **width** and **height** are shown *on the frame* — width centred on the top border (the border line crosses the pill), height centred on the left border (vertical pill, reading bottom-to-top) — alongside **NW + SE corner coordinates** (6-decimal lat/lon) and a small map-centre crosshair. Resize handles drop from 8 (4 corners + 4 edge midpoints) to **4 dark corner handles**; their former top-/left-centre screen positions are now occupied by the width/height readouts. The frame keeps its **faint warm interior tint** and dark hairline border, and the **basemap stays light** (no exterior dimming — see Alternatives). Refines [ADR-054](#adr-054).

**Why:** Architecture students compose a site by eye against the map; surfacing the dimensions and corner coordinates directly on the frame (instead of only in the sidebar) keeps the relevant numbers next to what they are sizing. Corner-only handles avoid colliding with the new top-/left-centre labels and still resize both axes; single-axis edge resize is a minor loss for the target use (square-ish ≤ 2 km sites).

**Implementation notes:**

- All overlay elements (frame body, readouts, crosshair) are `pointer-events:none` so left-drag anywhere still pans; only the 4 corner handles capture pointer events.
- Readouts derive from the existing `dims`/`bbox` state (already recomputed on every map `move` + resize), so they stay live with no new wiring. Two reusable formatters were added to [`ui/format.ts`](engineering/src/ui/format.ts): `formatDistance` (km ≥ 1 km, else m) and `formatLatLng` (6-decimal "lat, lng").
- The height pill reads bottom-to-top via `writing-mode: vertical-rl` + a 180° rotation. The resize math is unchanged — it is edge-driven and each corner carries two edges, so corner-only resize works as-is.

**Alternatives considered:**

- *Dim the map outside the frame (a four-strip crop-tool mask), with the interior left clear and the warm tint dropped.* Prototyped and reverted on user feedback — the dark dim made the overall basemap read grey/heavy; the lighter un-dimmed basemap with the warm selection tint (the ADR-054 look) was preferred. The on-frame readouts + dark corner handles were kept.

**Consequences:**

- `engineering/src/ui/import/MapPicker.tsx`: dropped the 4 edge-midpoint handles; added dark corner handles, the width/height pills, the NW/SE coordinate readouts, and the centre crosshair. The warm `FRAME_FILL` interior tint and dark hairline border are retained from ADR-054.
- `engineering/src/ui/format.ts`: added `formatDistance` + `formatLatLng`.
- Spec [`docs/mapPickerFixedFrameSpec.md`](engineering/docs/mapPickerFixedFrameSpec.md) updated (UX + behavioural contract).
- No downstream change: `BBox`, `recomputeBbox`, the import pipeline, and every `geo/*` module are untouched.
- **Rollback** is a `git revert` of the change.

**Status:** Accepted. 2026-05-22.

---

## ADR-056 — Map picker: dragging the frame body repositions the selection (the screen-fixed frame becomes movable)

**Decision:** Make the `MapPicker` selection frame **movable**: a left-drag that *starts inside the frame* translates the frame across the screen (re-selecting the geography under it), while a left-drag that *starts on the exposed map* still pans the map (ADR-054) and a drag on a corner handle still resizes (ADR-055). The frame stays a screen-space overlay — it does not scroll with the map during a pan; it moves only when the user drags it.

**Why:** Users reached for the natural "grab the box and move it" gesture. ADR-054 left the frame body click-through (drag-inside = pan) on the assumption that panning the map under a fixed frame was enough; in practice, dragging the frame itself to fine-tune the selection is more direct. The two motions stay unambiguous because the gesture is chosen by where the drag *starts*.

**Implementation notes:**

- The frame body becomes `pointer-events:auto` and captures the pointer (`setPointerCapture`), so the drag never reaches the map canvas underneath (no pan). On `pointermove` it translates `frame.left/top` by the cursor delta, clamped inside the container, then calls `recomputeBbox` so the readouts stay live. A move never changes the frame size.
- Corner handles already `stopPropagation` on their own `pointerdown`, so a resize never also starts a move; the body's `pointermove` early-returns unless a move gesture is active, so it is inert during hover and during a resize.
- A `pointer-events:auto` body also swallows **wheel** events, so an `onWheel` handler re-dispatches them to the map canvas — scroll-zoom keeps working (zooming around the cursor) with the pointer over the frame.
- The exposed map outside the frame is untouched, so maplibre's default `dragPan` keeps panning there. The cursor over the frame is `move`.

**Consequences:**

- `engineering/src/ui/import/MapPicker.tsx`: the frame body switched to `pointer-events:auto` with `onFramePointerDown/Move/Up` + a `moveRef`. This **supersedes ADR-054's choice** to keep the body click-through, and revisits the "drag body to move" alternative ADR-054 had rejected.
- No downstream change: `BBox`, `recomputeBbox`, the import pipeline, and every `geo/*` module are untouched.
- **Rollback** is a `git revert` of the change.

**Status:** Accepted. 2026-05-22.

---

## ADR-057 — Map picker: reframe control restyled as a frame-anchored icon button

**Decision:** Replace the top-right text **"Reset frame"** button with a square panel **icon button** — the four-corner "frame" glyph, styled like the legacy *draw site boundary* control (`bg-panel` / `border-stroke`, `w-10 h-10`, `rounded-md`) — anchored just **outside the frame's right border and vertically centred**, so it tracks the frame as it moves/resizes. Clicking it still re-centres a fresh 2 km frame (`initFrame`, unchanged). Refines [ADR-054](#adr-054) / [ADR-055](#adr-055).

**Why:** The text button sat in the map-area corner, detached from the thing it resets. Per user request, the control should match the picker's earlier icon-button vocabulary (the legacy `⛶` draw-boundary button) and live on the frame's right side, keeping the reset affordance next to the selection it acts on. An icon is also more compact than the "Reset frame" label.

**Implementation notes:**

- A new `Frame` icon (four corner brackets) was added to [`ui/icons/index.tsx`](engineering/src/ui/icons/index.tsx) — the clean-line equivalent of the `⛶` glyph, so it renders consistently (vs. a font-dependent Unicode symbol).
- The button is a **sibling** of the frame overlay (not a child), so it never trips the frame's move/resize pointer handlers; it reuses `initFrame` for `onClick`.
- Position derives from the live `frame` pixels (`frame.left + width`, vertical centre), so it follows the frame with no new wiring. It is **clamped on-screen** against the container's right edge: the container width is captured wherever the component already measures it (`initFrame` + the move/resize handlers), so no `ResizeObserver`/extra effect is introduced. When the frame is dragged to the far-right edge (or the viewport is very narrow), the button gracefully overlaps the frame's right edge instead of sliding off-screen.

**Alternatives considered:**

- *Keep the `⛶` Unicode glyph (exact legacy reproduction).* Renders inconsistently across platform symbol fonts; an SVG icon in the existing set matches the screenshot's clean stroke and the rest of the UI.
- *Leave the button in the fixed top-right corner.* Rejected — the user wanted it on the frame's right side, tracking the selection.

**Consequences:**

- `engineering/src/ui/icons/index.tsx`: added the `Frame` icon. `engineering/src/ui/import/MapPicker.tsx`: replaced the text button with the frame-anchored icon button + a `containerW` clamp.
- No downstream change: `BBox`, `recomputeBbox`, the import pipeline, and every `geo/*` module are untouched.
- **Rollback** is a `git revert` of the change.

**Status:** Accepted. 2026-05-22.
