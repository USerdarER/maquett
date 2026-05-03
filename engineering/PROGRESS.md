# Maquett — Progress

Living tracker. Update weekly.

## Current phase: PHASE 4 — first stub-replacement shipped (section cut tool, 2026-05-02)

**Goal:** Start replacing Phase 3's no-op tool stubs with real behaviour, ordered by impact-for-effort per `design/handoff/editorPrototype/FEATURE_AUDIT.md §8` and the "Notes for next phase" list at the bottom of this file.

**First pick:** Section cut tool — issue [#104](https://github.com/USerdarER/maquett/issues/104). Shipped 2026-05-02. High "wow", low risk via Three.js clipping planes. Replaces the Phase 3 `SectionPanel` stub with real wiring while keeping the panel layout unchanged. Spec: `engineering/docs/superpowers/specs/2026-05-02-section-tool-design.md`. ADR-024.

**Framing:** The tool is treated as a **developer aid** — it exists so anyone touching the import / lighting / material code can drag through the model to verify what's actually inside (solid terrain block, building extrusion depth, water carving, parks). The end-user / student presentation use case is a secondary benefit. Current behaviour is **accepted as final** — the v2 polish items (stencil-cap hatch, bbox-scaled slider range, hotkey, multi-plane) stay deferred indefinitely until a concrete user need re-prioritises them.

**Status:** Section cut tool shipped to `main`. **Phase 5.1 polygon-import promoted to feature** — both promotion gates closed: clip-helper tests ([#113](https://github.com/USerdarER/maquett/issues/113)) shipped in PR [#122](https://github.com/USerdarER/maquett/pull/122) and the terrain concave-polygon fix ([#111](https://github.com/USerdarER/maquett/issues/111)) shipped in PR [#123](https://github.com/USerdarER/maquett/pull/123). Tracking issue [#110](https://github.com/USerdarER/maquett/issues/110). After polygon import lands, next stub-replacement is the Export workspace (see "Notes for next phase").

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

### Week 11 (2026-05-03 →)
**Planned:** Wrap the import-first entry rework, then start picking the next stub-replacement.
**Built:** **Polygon site import** — a feature spike on `spike/polygon-import` (PR [#121](https://github.com/USerdarER/maquett/pull/121)) that lets the user constrain a real-world site to an arbitrary polygon instead of the rectangle bbox. End-to-end working: terrain (Sutherland–Hodgman per top-grid triangle + walls + plinth), buildings (drop-if-not-fully-inside), trees (drop-if-trunk-outside), roads (custom midpoint-sampling segment clip), landscape (Martinez–Rueda boolean intersection via the new `polygon-clipping` dep), and contour lines (midpoint-sampling per segment with linear-interp Y preservation) all respect the polygon. New polygon mode in `MapPicker` (click-vertex / Enter-finish / Esc-cancel). Server-side filtering via Overpass `(poly:"…")` per-statement filter (the keyword is invalid as a global setting — wrap each statement). ADR-027.

- 1080 lines diff across 10 files; +1 dep (`polygon-clipping` ^0.15.7, ~30 KB gz, MIT, 0 deps).
- `polygon-clipping` imported eagerly **inside** the dynamically-imported `geo/importOrchestrator.ts` so cold-bundle is unaffected.
- Branch shipped as a spike PR — promotion to a real feature was gated on the terrain concave fix and clip-helper test coverage. Both gates closed same week: tests in PR [#122](https://github.com/USerdarER/maquett/pull/122) (24 cases across `clipPolylineToPolygon`, `polyFilterArg`, `buildOverpassQuery`, `buildingFullyInsidePolygon`, `pointInRingXZ`); terrain concave fix in PR [#123](https://github.com/USerdarER/maquett/pull/123) (replaces the convex-only Sutherland–Hodgman per-triangle clipper with `polygon-clipping` per-cell + Earcut, deletes the fragile directed-edge boundary extraction, closes [#111](https://github.com/USerdarER/maquett/issues/111)).
- Tracking issue [#110](https://github.com/USerdarER/maquett/issues/110) lists the work; sub-issues [#111](https://github.com/USerdarER/maquett/issues/111)–[#120](https://github.com/USerdarER/maquett/issues/120) split the known limitations into discrete tickets in build-priority order.
- ADR-027 in `engineering/DECISIONS.md` captures the per-layer algorithm choice and why three different clippers ended up coexisting. (ADR-026 was claimed first by the PR #99 follow-up cleanup that landed earlier the same day.)

**Learnings:**
- Three different clipping algorithms ended up shipping initially (SH for terrain, midpoint-sample for roads/contours, Martinez for landscape). Once we paid the bundle tax for `polygon-clipping`, the hand-rolled clippers became candidates for consolidation. Terrain's SH path also had a separate concave bug — both addressed in the same fix (PR [#123](https://github.com/USerdarER/maquett/pull/123) replaces SH with `polygon-clipping` + Earcut, closes [#111](https://github.com/USerdarER/maquett/issues/111)). Full consolidation across landscape and lines is still tracked as [#112](https://github.com/USerdarER/maquett/issues/112).
- Eager-import-inside-lazy-module is a legitimate way to add a 30 KB dep without touching the cold bundle. Worth remembering whenever a chunky-but-feature-local dep comes up.
- Midpoint-per-span sampling is the right algorithm for line clipping when the polygon may be concave: it sidesteps the parity bug at vertex grazes that toggle-state tracking would hit. The cost is a per-span point-in-polygon call, which is cheap.
- "42 tests pass" became actively misleading on this branch — none of the tests touch the new code paths. Filed [#113](https://github.com/USerdarER/maquett/issues/113) to backfill before promotion. Lesson: treat existing test pass count as a regression signal, not a coverage signal.
- The branch grew past spike-shape (1080 lines, 10 files, dep, server-side query format change). The right move at that point isn't to keep iterating loosely — it's to triage into discrete issues so the work can be promoted phase-by-phase. That's what this update does.
- **ADR-number race.** The polygon work was initially documented as ADR-026, but the PR #99 follow-up cleanup landed the same day and claimed ADR-026 first. Renumbered to ADR-027 during merge resolution. Lesson: when multiple branches are in flight at once, the next ADR number is contested — pick a higher number defensively or wait for `main` before claiming one.

**Next:** Both promotion gates ([#111](https://github.com/USerdarER/maquett/issues/111), [#113](https://github.com/USerdarER/maquett/issues/113)) closed — polygon import is now a feature. Decide on consolidation ([#112](https://github.com/USerdarER/maquett/issues/112)) and DRY pass ([#114](https://github.com/USerdarER/maquett/issues/114)) before reopening Phase 4 stub-replacements.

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
