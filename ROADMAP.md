# Maquett — Roadmap

A single ordered checklist you can work down linearly. Each step ends with something runnable.

---

## Step 0 — Scaffold
- [x] `cd engineering && npm create vite@latest . -- --template react-ts`
- [x] `npm install three && npm install -D @types/three`
- [x] Remove Vite boilerplate (`App.css`, default `App.tsx` body, demo assets).
- [x] Create folder skeleton: `src/scene/`, `src/editing/`, `src/ui/widgets/`, `docs/PHASE_1/`.
- [x] Write all Markdown docs (this file, CLAUDE, README, PROGRESS, DECISIONS, SPEC).
- [x] `npm run dev` serves a blank page with no console errors.

## Step 1 — Port `topo-model.jsx` into modules
- [x] `src/scene/terrain.ts` — noise, `getHeight`, contour lines, terrain mesh.
- [x] `src/scene/roads.ts` — road paths + segment meshes.
- [x] `src/scene/buildings.ts` — `Building` type, seed list, `buildBuildingMesh`.
- [x] `src/scene/lighting.ts` — lights + sun updater.
- [x] `src/scene/cameraControls.ts` — mouse/touch/wheel orbit/pan/zoom.
- [x] `src/ui/widgets/Slider.tsx` + `Toggle.tsx`.
- [x] `src/ui/SceneControls.tsx` — left rail (toggles, sun sliders, legend).
- [x] `src/scene/TopoModel.tsx` — renderer/scene mount + animation + cleanup + overlays.
- [x] `src/App.tsx` — layout shell + visibility/sun state.
- [x] Scene matches reference: terrain, contours, roads, buildings, toggles, sun, camera.

## Step 2 — Building selection
- [x] `src/editing/useEditState.ts` — context/reducer with `select` + `deselect`.
- [x] `src/editing/selection.ts` — `pickBuilding` (raycaster) + `applySelectionHighlight`.
- [x] Wire click listener in `TopoModel.tsx`.
- [x] Clicking a building highlights it; clicking ground clears.

## Step 3 — Delete selected building
- [x] `deleteSelected` reducer.
- [x] `src/editing/keybindings.ts` — Delete/Backspace handler.
- [x] `src/ui/Toolbar.tsx` — Select / Draw / Delete buttons.
- [x] `useEffect([buildings])` in `TopoModel.tsx` rebuilds building group.
- [x] Delete key removes selected building; toolbar Delete works; no orphan lines.

## Step 4 — Draw new building
- [x] Extend reducer: `enterDrawMode`, `cancelDraw`, `addDrawPoint`, `setFloorCount`, `commitBuilding`.
- [x] `src/editing/drawMode.ts` — `pickGroundPoint` + `buildFootprintFromTwoPoints`.
- [x] Toolbar: Draw button + floor-count input.
- [x] `TopoModel.tsx` click handler branches on mode.
- [x] Ghost preview between first and second click.
- [x] `src/ui/DrawHint.tsx` — contextual hint.
- [x] Two clicks → new building at correct terrain height with specified floors.

## Step 5 — Polish
- [x] Escape cancels draw + clears selection.
- [x] Cursor hints: grab / grabbing / crosshair.
- [x] Toolbar shows selected-building summary.
- [x] Floor input validates 1–20.
- [x] Empty-state hint when no buildings.
- [x] `npm run type-check` clean; `npm run build` succeeds.

---

## Verification flow

Run after Step 5:

```bash
cd engineering && npm run dev    # http://localhost:5173
```

1. Parity: terrain + contours + 3 roads + 21 seed buildings render.
2. Toggles + sun sliders work.
3. Left-drag orbits, right-drag pans, wheel zooms.
4. Click a building → highlight. Click ground → clear.
5. Select → Delete key or toolbar Delete → building disappears.
6. Draw → 2 clicks → new building appears at correct terrain height.
7. Esc cancels mid-draw.
8. `npm run type-check` clean; `npm run build` succeeds.

---

## Phase 1.5 — Hardening (post-audit, 2026-04-20)

Editing prototype shipped and now serves as the foundation for the real app. Engineering audit surfaced three items to address before Phase 2 features (multi-select, undo, export) land. Each is small and ordered by leverage.

### Step 6 — Centralize material lifecycle
- [x] Introduce a ref-counted material cache keyed by role (`default`, `selected`). `preview` deferred to Step 8 (LineBasicMaterial).
- [x] `buildBuildingGroup` acquires from the cache instead of constructing `MeshStandardMaterial` inline (`scene/buildings.ts`).
- [x] `disposeBuildingGroup` releases by role via ref count (`scene/buildings.ts`).
- [x] `applySelectionHighlight` transitions roles via acquire/release; module-level singletons removed (`editing/selection.ts`).
- [x] Unmount cleanup in `TopoModel.tsx` disposes the building group so cache counts settle to zero.
- [x] `type-check` + `build` clean.

**Why first:** fixes the root fragility that blocks per-building highlight effects (glow, multi-select colors) and eliminates double-dispose risk.

### Step 7 — Stabilize scene event handlers
- [x] Extract click + mousemove handlers from `TopoModel.tsx` into a `useSceneInteraction(refs, ready, state, dispatch)` hook (`editing/useSceneInteraction.ts`).
- [x] Remove the `stateRef.current` escape hatch.
- [x] Handler closures depend on `[state, dispatch]`; re-bind on change. `ready` gates setup until scene refs populate.
- [x] `type-check` + `build` clean.

**Why:** the stale-closure pattern works today but is a footgun for anyone adding a new tool mode.

### Step 8 — Tighten preview disposal
- [x] `disposePreview` also calls `line.material.dispose()`; preview material is now per-line (`editing/drawMode.ts`).
- [x] New `clearPreview(scene, ref)` helper routes all three disposal sites through one path (`editing/drawMode.ts`).
- [x] Unmount cleanup covers the preview line path (`scene/TopoModel.tsx`).
- [x] `type-check` + `build` clean.

**Why:** hygiene; pairs naturally with Step 6.

### Housekeeping (not coding)
- [x] Reconcile `PROGRESS.md` milestones (all ✅).
- [x] Prune stale worktree `.claude/worktrees/hardcore-mendeleev-1c624f/` after confirming no in-flight work there.

---

## Phase 2 prep — Tailwind migration (GitHub issue #7)

Do this before Phase 2 editing tools land. Tracked in ADR-010.

- [x] `npm install -D tailwindcss @tailwindcss/vite`
- [x] Add `@tailwindcss/vite` plugin to `vite.config.ts`.
- [x] Replace `src/index.css` body reset with `@import "tailwindcss"`.
- [x] Create `tailwind.config.ts`; map `theme.ts` UI color tokens (`bg`, `panel`, `border`, `accent`, `accentHi`, `dim`, `warmAccent`, `warmAccentSoft`) as custom tokens via `@theme` in `index.css`.
- [x] Migrate `App.tsx`, `SceneControls.tsx`, `Toolbar.tsx`, `DrawHint.tsx`, `Slider.tsx`, `Toggle.tsx` + `TopoModel.tsx` overlays — verified visually.
- [x] Remove UI hex strings from `theme.ts`; retain only 3D scene color tokens.
- [x] Update ADR-003 → superseded, ADR-010 → accepted. *(Done in prior session.)*
- [x] `type-check` + `build` clean.

---

## Phase 2 — Import from map (GitHub issue #17, 2026-04-24)

First Phase 2 feature: pick a real-world location, fetch terrain + buildings + roads, hot-swap into the editable scene.

- [x] MapLibre GL bbox picker with OpenFreeMap tiles + Nominatim search (`src/ui/MapPicker.tsx`)
- [x] Open-Meteo Elevation API client (Copernicus DEM GLO-30) with 25-point GET batches (`src/geo/elevationImport.ts`)
- [x] OSM Overpass API client with mirror-endpoint fallback (`src/geo/osmImport.ts`)
- [x] Coordinate projection + axis-aligned-bbox footprint conversion (`src/geo/coordinateConvert.ts`)
- [x] Orchestrator + `ImportError` typed failure path (`src/geo/importOrchestrator.ts`)
- [x] `getHeight` hot-swap via `setHeightFn` / `resetHeightFn` (`src/scene/terrain.ts`)
- [x] `roads.ts` accepts `externalPaths`; `TopoModel.tsx` rebuilds terrain/contours/roads on `importedScene`
- [x] State extension: `startImport` / `cancelImport` / `importScene` (`src/editing/useEditState.ts`)
- [x] App-level error banner; toolbar Import button with loading state
- [x] Code-review hardening: async-init race, retry/fallback, disposal on unmount, null-elevation guard, abort controller on search
- [x] Spec: `engineering/docs/superpowers/specs/2026-04-24-import-from-map-design.md`
- [x] Decision: ADR-011 in `engineering/DECISIONS.md`

Lands the **map-selection** variant of "Full product scope #1" before the image-upload variant.

---

## Phase 2.1 — Import accuracy parity with TopoExport (2026-04-25)

Side-by-side test of the shipped importer against TopoExport on the same bbox showed a clear gap (axis-aligned-rectangle buildings, squashed scale, no greenery). Five-phase overhaul on `feature/polygon-footprints`. ADR-012.

- [x] **A** — True polygon footprints. `Building.footprint?` carries the projected OSM ring; renderer uses `THREE.ExtrudeGeometry`. Draw tool + seed buildings keep the `BoxGeometry` path unchanged.
- [x] **B** — Metric world units. `bboxToProjection` now returns metres-per-degree; world XZ is absolute metres from bbox SW corner. `terrain.ts` got `setTerrainBounds(w,h)`/`resetTerrainBounds()`; `cameraControls.ts` got `recenter`/`setDistLimits`/`setPanSpeed`.
- [x] **C** — Vertical fidelity. Dropped the `targetRange = 8` rescale; heights are real metres. (Folded into B.)
- [x] **D** — Road width hierarchy. `RoadPath` is now `{ coords, class? }`; `roads.ts` width-by-class table (motorway 14 m → service 3.5 m). `service` removed from highway exclusions.
- [x] **E** — Landscape import. Overpass query covers `landuse=forest|grass|park…`, `natural=water|wood…`, and `node[natural=tree]`. New `scene/landscape.ts` renders parks/water as flat slabs and trees as instanced cylinder+sphere primitives.

---

## Phase 2.2 — Architectural picker UX (GitHub issue #20, 2026-04-25)

Polish on top of the import pipeline so the picker reads like a survey tool, not a wayfinder. No change to the import data pipeline. ADR-013.

- [x] Switch basemap to OpenFreeMap **Positron** (open-source CARTO) — `engineering/src/ui/MapPicker.tsx`
- [x] Hide residual POI / transit / aerodrome symbol layers on style load
- [x] Lift `building` fill/outline contrast to match `theme.terrain` / `theme.contour`
- [x] Re-tint bbox draw rectangle to warm fill + dark hairline so it reads on the lighter Positron canvas
- [x] Update attribution to credit CARTO
- [x] Disable MapLibre `dragPan` / `dragRotate`; route mouse buttons ourselves
- [x] Right-drag = pan (in any mode), Left-drag = rotate (view mode) or draw bbox (draw mode)
- [x] Floating top-right control cluster: ⛶ draw-mode toggle, N↑ reset-to-plan-view button
- [x] Pitch-driven `fill-extrusion` building-3d layer (0 opacity at plan view, fades in by ~15° pitch)

---

## Phase 3 — UI redesign to match Maquett Editor design (2026-04-26)

A user-prepared design hand-off laid out the production editor: top chrome with workspace tabs, left icon rail, contextual right panel (default / selection / per-tool), bottom hint, viewport controls, and a status bar. Phase 3 adopts that shell in the engineering app **and only wires the features the codebase already supports**. Controls for unbuilt features originally rendered visibly but no-op, so the visual end state was reached before the feature work behind it began. ADR-019. (Update: those no-op controls, the 2D Plan tab, and the `design/` hand-off folder were removed in ADR-053 once the shell had served its purpose.)

**Real now (already in code, just rewired):** Select / Deselect / Delete / Draw rectangle / Measure / Import from map / Sun azimuth + elevation / Buildings + Roads + Contours visibility.

**Real new (in-stack, lands in this phase):** Camera projection swap (PERSP / ORTHO), camera view presets (ISO / TOP / F / S), Frame-all, status-bar readouts, contextual hint per tool, name + floor-count edit on selected building.

**Stubbed (button exists, click is a no-op):** Undo / Redo, project picker, autosave indicator, all rail tools other than Draw + Measure (Extrude / Reshape / Roof / Paint / Terrain / Annotate / Section), polygon footprint, multi-select & marquee, drag-move, lock toggles, Trees / Annotations / Sections / Terrain layer rows, ground-grid + shadows env toggles, every Selection panel control beyond name / floors / delete (roof picker, material swatches, façade controls, duplicate), all Preferences inputs, all Section / Terrain / Roof / Paint / Annotate panel inputs, 2D Plan workspace (placeholder), Export workspace (placeholder).

### Step plan

Each step ends with `npm run type-check` + `npm run build` clean. Steps 1–10 add files that nothing in `App.tsx` imports yet — non-breaking. Step 11 is the cutover. Step 12 deletes the dead old files.

- [x] **Step 0 — Shell scaffolding.** Create `src/ui/shell/`, `src/ui/panels/`, `src/ui/icons/`, `src/ui/workspaces/`, plus an empty `src/ui/toolMode.ts`. No wiring.
- [x] **Step 0.5 — Design tokens.** Extend `engineering/src/index.css` `@theme` block with the six tokens the prototype uses but engineering doesn't have yet: `--color-panel-2`, `--color-stroke-soft`, `--color-dim-2`, `--color-warm-soft`, `--color-warm-edge`, `--color-danger`. Values copied from the design hand-off (since removed, ADR-053).
- [x] **Step 1 — Line-icon set.** Port the named icons from the design hand-off (since removed, ADR-053) to `src/ui/icons/index.tsx` as a typed `Icon` component (`size?: number`, `currentColor` stroke).
- [x] **Step 2 — Top chrome.** `src/ui/shell/TopChrome.tsx` — brand reset button (real), project-name dropdown (stub), 3D / 2D / Export workspace tabs (real, drives `WorkspaceTab` state), Undo / Redo (stub), Import (real, keeps existing handler), "SAVED 2m ago" indicator (display-only — fixed text).
- [x] **Step 3 — Status bar.** `src/ui/shell/StatusBar.tsx` — bbox label (procedural vs imported), site dimensions, counts, fps (real, **reuses TopoModel's existing RAF via callback** — no second RAF), per-tab right-edge readout, version string.
- [x] **Step 4 — Active-tool state.** `src/ui/toolMode.ts` — `ActiveTool = null | "draw" | "extrude" | "reshape" | "roof" | "paint" | "terrain" | "annotate" | "measure" | "section" | "help" | "settings"`. Adapter rules: `→null` cancels in-flight Draw/Measure regardless of previous tool; `→"draw"` / `→"measure"` enter the corresponding reducer mode (which clears `selectedId`); `→"help"` does NOT clear selection; `→` any other stub tool dispatches `deselect` if a building is selected. Re-clicking the active tool deactivates it (`tool === t ? null : t`).
- [x] **Step 5 — Left icon rail.** `src/ui/shell/IconRail.tsx` — 9 tools + divider + Help + Preferences. Hover tooltip with hotkey label (display-only — no key handler in this phase). Warm-edge active style. Drives the active-tool state from Step 4.
- [x] **Step 6 — Default panel.** `src/ui/panels/PanelShell.tsx` + `DefaultPanel.tsx`. Layers list (eye + lock per row; eye real for Buildings / Roads / Contours, stub for Trees / Annotations / Sections / Terrain; locks all stub). Sun azimuth + elevation sliders (real). Environment toggles (Ground grid, Shadows) — stub.
- [x] **Step 7 — Selection panel.** `SelectionPanel.tsx` — editable name + floors (real, new reducer actions `renameBuilding` + `setBuildingFloors`); auto-derived height + footprint area + volume + vertex count (computed). Roof picker, material picker, façade controls, duplicate — all stub. Delete is real.
- [x] **Step 8 — Tool panels.** `ToolPanel.tsx` switches on active tool. `DrawPanel` is real (the existing floor-count input migrates here, plus a Polygon stub). `MeasurePanel` is mostly real (distance + last-reading display; other modes / units / precision stub). `ExtrudePanel` / `ReshapePanel` / `RoofPanel` / `PaintPanel` / `TerrainPanel` / `AnnotatePanel` / `SectionPanel` / `SettingsPanel` render the prototype layout with every input as a no-op handler. `HelpPanel` is static (real).
- [x] **Step 9 — Viewport controls.** `src/ui/shell/ViewportControls.tsx` — PERSP / ORTHO toggle (real, swap `THREE.PerspectiveCamera` ↔ `THREE.OrthographicCamera` keeping target), view presets (real, animate camera to canned positions), Frame-all (real, fit to scene bbox). **High-risk step** — widens camera ref types across `cameraControls.ts` + `TopoModel.tsx` + `useSceneInteraction.ts` + the three raycast helpers (`pickBuildingId` / `pickGroundPoint` / `pickPoint3D`). Run a type-only spike before building the UI. Consider swapping with Step 8 to front-load the risk.
- [x] **Step 10 — Context hint.** `src/ui/shell/ContextHint.tsx` — per-tool hint dictionary at bottom-centre of viewport. Replaces the standalone `DrawHint` and `MeasureHint`.
- [x] **Step 11 — Workspaces (cutover).** `Workspace3D.tsx` composes the chrome + scene. `Workspace2D.tsx` and `WorkspaceExport.tsx` are placeholder "coming soon" panels. `App.tsx` lifts `tab` / `vis` / `sun` / `siteRequest` state and routes to the active workspace — **this is the breaking commit; the user sees the new shell for the first time here.**
- [x] **Step 12 — Cleanup.** Delete `src/ui/Toolbar.tsx`, `SceneControls.tsx`, `DrawHint.tsx`, `MeasureHint.tsx` once Step 11 has fully migrated their behavior. `type-check` + `build` + `lint` clean. Walk the verification flow.

### Verification flow (end-of-phase)

1. Cold load: top chrome with 3D tab active; left rail with 9 tools + 2 footer items; right panel shows Default (layers + sun + environment).
2. Buildings / Roads / Contours visibility toggles update the scene; sun sliders update shadows.
3. Click a building → right panel switches to Selection; renaming and floor-count edits persist; Delete removes the building.
4. Pick Draw on the rail → panel switches to Draw Volume; floors input edits; two clicks place a new building.
5. Pick Measure → bottom hint updates; two clicks show the distance in the panel + hint.
6. Pick Extrude / Reshape / Roof / Paint / Terrain / Annotate / Section → right panel switches per tool; every input renders; nothing mutates the scene.
7. PERSP / ORTHO swap; ISO / TOP / F / S animate the camera; Frame-all fits the model.
8. Switch to 2D Plan or Export → placeholder screen; switch back → state preserved.
9. MAQUETT brand button clears selection + active tool.
10. Import flow still launches the map picker; imported scene populates with status-bar bbox readout.
11. `npm run type-check` + `npm run build` + `npm run lint` clean.

### Non-goals (deferred to Phase 4+)

Polygon footprints, real Extrude / Reshape / Roof / Paint / Terrain / Section behavior, multi-select + drag-move + duplicate, undo / redo + autosave + project files, 2D Plan workspace, Export pipeline. Each is a follow-on phase tracked below.

Detailed spec lives in `engineering/docs/PHASE_3/SPEC.md`.

---

## Phase 3.5 — Import-pipeline polish (issue #98, 2026-04-28 → 2026-04-30)

User-reported visual defects on imported scenes triggered an eight-round polish on `fix/landscapeTerrainConformance`. Park float-over-hill (the seed report) was issue #98; the rest accumulated as the user iterated visually on Paris, Central Park, and Istanbul/Eminönü imports. ADR-020, ADR-021, ADR-022, ADR-023.

- [x] **Park draping over rolling terrain.** Grid rasterization with per-vertex `getHeight` sampling replaces centroid-snap flat slab. Park triangles whose all three vertices fall in any water ring drop out (Central Park reservoir-as-inner-ring case). `polygonOffset: -1, -1` on `parkMat` for slope and shoreline depth-test ties. ADR-020.
- [x] **Volumetric terrain block.** `buildTerrainMesh` emits a closed solid (heightmap top + 4 walls + base). Walls copy Y from heightmap top edge (zero-gap seam); per-wall winding flipped per face direction; `baseDepth` clamped to `longest × 0.05`. ADR-021.
- [x] **Water carved into terrain.** New `setWaterCarvings(carvings)` registry + `getCarvedHeight(x, z)` in `terrain.ts`. Terrain mesh + contour lines both follow the basin under any registered ring. Replaces an earlier "lift water surface" hack. ADR-021.
- [x] **OSM road bbox clipping.** New `clipSegmentToBbox` (Liang–Barsky) + `clipPolylineToBbox` in `osmImport.ts`. Roads no longer overflow the bbox edge once volumetric terrain made it visible. ADR-022.
- [x] **Mitered road ribbons.** `buildRoadGroup` rewrite — one mitered ribbon per `RoadPath`, all paths merged into one mesh. Endpoint perpendicular + angle-bisector miter at internal vertices, clamped to `4 × halfW`. ~10 k draw calls collapsed to 1. Triangle winding fix included (`(a, c, b) / (b, c, d)` for +Y normal). ADR-022.
- [x] **Sea synthesis from `natural=coastline`.** Coastline added to Overpass query; new `synthesiseSeaPolygons` helper concatenates coastline ways into chains, clips to bbox, walks each open arc forward + bbox edges CW between arcs to close one polygon per disconnected sea region. Synthesised polygons feed the existing `LandscapeArea`-based pipeline. Coastal cities (Istanbul, Lisbon, Rio, SF) now render the sea as a continuous blue surface. ADR-023.
- [x] **Code-review punch list (4 fixes).** Critical: `walkBboxCWAddCorners` corner-emission ordering — sort candidates by wrap-adjusted CW distance before pushing, not source order. Plus `resetWaterCarvings()` on TopoModel unmount, `console.warn` on off-boundary sea-arc endpoints, and a stale `+Z is "south"` comment fixed in `landscape.ts`.

### Out of scope (acknowledged, deferred)

- Closed-loop coastline → island subtraction in `LandscapeArea` (needs inner-ring support + `THREE.Shape.holes`).
- Junction filler at shared road endpoints (perpendicular caps where two ribbons meet at an intersection).
- Building polygon clipping at bbox edge (Sutherland-Hodgman) and tree-point clipping.
- Bevel join at sharp turns (>150°) — current miter clamp acceptable.
- Buildings still centroid-snap (`buildings.ts:153`) — separate ticket.
- Detecting "bbox entirely in sea" (no coastlines crossing).

---

## Phase 4 — Section cut tool (GitHub issue #104, shipped 2026-05-02)

First Phase 4 stub-replacement: wire the Phase 3 `SectionPanel` to a real Three.js section cut. ADR-024.

**Framing — developer aid.** Built so anyone working on the codebase can drag through the model in-app to verify what's inside (solid terrain block, building extrusion depth, water carving, parks). The student-facing presentation use case is a secondary benefit. Current behaviour is **accepted as final** — the v2 follow-ups below stay deferred indefinitely unless a concrete user need re-prioritises them.

- [x] **`src/ui/sectionState.ts`** — `SectionState` type, `INITIAL_SECTION`, pure `buildSectionPlane(state, target)`. `axis` ∈ {x, y, z} maps to a normal `(cosθ, 0, sinθ)` / `(0, cosθ, sinθ)` / `(sinθ, 0, cosθ)`; constant `= -position`.
- [x] **State in Workspace3D** — `useState<SectionState>(INITIAL_SECTION)`. State persists across tool toggles; only the prop into `<TopoModel/>` is gated on `tool === "section"`.
- [x] **`SectionPanel` controlled** — props `{ section, setSection }` replace local `useState`. Falls back to `INITIAL_SECTION` if rendered standalone. `ToolPanel` threads the props through.
- [x] **TopoModel clipping plane + ghost** — one shared `THREE.Plane` mutated in place; renderer's `clippingPlanes` flips between `[plane]` and `[]`. Translucent `MeshBasicMaterial` ghost plane (warm `#d4a574`, opacity 0.18, DoubleSide, depthWrite off) shows where the cut sits when "Hide back half" is off.
- [x] **No per-material opt-in** — Three.js applies `renderer.clippingPlanes` to every built-in material (`Material.clipping` is a `ShaderMaterial`-only concept). Confirmed in r184 source.
- [x] Spec: `engineering/docs/superpowers/specs/2026-05-02-section-tool-design.md`.
- [x] Decision: ADR-024 in `engineering/DECISIONS.md`.

Deferred to v2 (logged in ADR-024): stencil-based filled cap hatch ("Show cut hatch" wired but no-op); slider range scaling with bbox dim (fixed 0–100 m today); real "S" hotkey; multi-plane intersections; per-element clipping.

---

## Phase 5 — Import-first entry (GitHub issue [#107](https://github.com/USerdarER/maquett/issues/107), 2026-05-02)

Replace the Phase-1 procedural cold-start (ADR-004) with the Phase-2 map-import flow as the app's actual entry point. Cold load shows `MapPicker` full-screen; the editor chrome and Three.js scene mount only after a successful import. ADR-025.

- [x] App.tsx top-level gate on `state.importedScene` — landing branch renders `ImportLanding`, editor branch renders the existing AppShell content.
- [x] `src/ui/ImportLanding.tsx` — full-screen `MapPicker` + import-error banner, no Cancel button. Threads `isImporting` through.
- [x] `MapPicker.onCancel` made optional; Cancel button hidden when omitted (landing).
- [x] `MapPicker.isImporting` added; disables the Import button and shows `IMPORTING…` while the pipeline runs (landing only — the modal re-import path closes on confirm).
- [x] `MapPicker` switched from `lazy` to eager import; `lazy` and `Suspense` no longer used in `App.tsx`.
- [x] `seedBuildings()` + `SEED_FOOTPRINTS` deleted from `src/scene/buildings.ts`; initial `state.buildings` is `[]`.
- [x] `generateRoadPaths()` + `PROCEDURAL_ROAD_WIDTH` deleted from `src/scene/roads.ts`; `buildRoadGroup` falls back to `[]`; `widthFor(undefined)` falls back to `DEFAULT_ROAD_WIDTH`.
- [x] Procedural `buildTerrainMesh` / `buildContourGroup` / `buildRoadGroup` calls removed from `TopoModel.tsx` mount effect; the imported-scene effect handles initial geometry creation via its existing null-safe dispose.
- [x] `NO BUILDINGS` overlay scoped to `state.importedScene !== null` so it does not flash before the imported-scene effect commits.
- [x] `!ready` overlay text renamed `LOADING SCENE...`.
- [x] `PROCEDURAL_BBOX_LABEL` / `PROCEDURAL_SIDE_M` / `SEED_ROAD_COUNT` constants and `"PROCEDURAL"` fallbacks removed from `StatusBar.tsx` + `DefaultPanel.tsx`. Both null-guard `state.importedScene` and return `null` if missing (unreachable post-Phase-5).
- [x] `ImportedScene.bbox` made required (was optional for the procedural case).
- [x] `useKeybindings` gated on `state.importedScene !== null` so D / M / Esc / Delete do not silently mutate reducer mode while no scene is mounted.

Spec: `engineering/docs/PHASE_5/SPEC.md`. ADR-025 in `engineering/DECISIONS.md`.

### Out of scope (deferred)

- Persistence — refresh still returns to landing.
- "Use sample location" preset on the landing (UX hardening).
- "Reset to landing" affordance from the editor (would need a new reducer action that nulls `importedScene`).
- Image upload → terrain generation — sibling of map-selection, still in Phase 4+ candidates.
- Re-import-modal `isImporting` state (closes on confirm, so unnecessary).

---

## Phase 6 — Export pipeline (slices 1 + 2 shipped)

Picks up the "Export workspace" item from `Phase 4+ candidates → Visible wins, in-stack`. Two slices have shipped so far; the remaining writers stay deferred until prioritised.

### Slice 1 — Wavefront OBJ (PR [#126](https://github.com/), commit `91ad0bd`, shipped 2026-05-03)

First real behaviour behind the Export tab. OBJ + MTL pair, downloaded together when "Include materials" is on. Two-column layout — the design's centre preview is dropped; the right options panel pins the filename + EXPORT button.

- [x] **`src/export/exportObj.ts`** — clones the active scene refs, runs `appendIfActive` per geometry flag, expands `InstancedMesh` (trees) into N child meshes, applies a +π/2 X rotation so output is +Z up, walks materials to assign canonical theme-keyed names, then calls Three's `OBJExporter.parse`.
- [x] **`src/export/objMtlWriter.ts`** — hand-written MTL emitter (Three's `OBJExporter` JSDoc explicitly notes it can't write MTL).
- [x] **`src/export/types.ts`** — `SceneExportHandle.exportToObj`, the scene-bound contract published by `TopoModel`.
- [x] **`src/export/formats.ts`** — `VISIBLE_FORMAT_IDS` gates the design's 11-format catalogue; one entry per slice.
- [x] **`src/ui/workspaces/WorkspaceExport.tsx`** + `ExportFormatList.tsx` + `ExportFormatCard.tsx` + `ExportOptionsPanel.tsx` + `MeshOptions.tsx` — UI surface, scaffolded for all 11 formats but rendering only the visible ones.

### Slice 2 — Collada (.dae) for SketchUp (2026-05-04)

Architecture students who use SketchUp can't import slice 1's OBJ in the free tier. Collada (.dae) is imported natively by every SketchUp tier (Free / Web / Pro), so this slice routes the existing "SketchUp" BIM-group card through a hand-rolled Collada 1.4.1 writer. ADR-027.

- [x] **`src/export/cloneForExport.ts`** — extract the four shared scene-prep helpers (active-clone → instanced-mesh expand → Y→Z rotation → canonical material naming) from `exportObj.ts`. Both writers consume `prepareExportRoot(refs, geometryFlags) → { root, materials, groups }`.
- [x] **`src/export/colladaWriter.ts`** — pure Collada 1.4.1 XML emitter; positions + normals + Phong `<diffuse>` colour. No textures (scene has none today). 13 vitest cases cover document shape, geometry encoding, fallback materials, XML escaping, NaN handling, and transparency.
- [x] **`src/export/exportDae.ts`** — orchestrator. Walks the prepared root, bakes world-space positions / normals via `mesh.matrixWorld` and `Matrix3.getNormalMatrix`, packages into `ColladaDocument`, returns `{ dae }`.
- [x] **`src/export/types.ts`** — `ExportDaeResult` + `SceneExportHandle.exportToDae`.
- [x] **`src/export/formats.ts`** — `VISIBLE_FORMAT_IDS` includes `"skp"`; SKP entry's badge changes to `.dae`, description to `"Collada · all SketchUp versions"`.
- [x] **`src/scene/TopoModel.tsx`** — handle exposes both `exportToObj` and `exportToDae` over the same scene refs.
- [x] **`src/ui/workspaces/WorkspaceExport.tsx`** — `handleExport` branches on format id; `.dae` download uses MIME `model/vnd.collada+xml`.
- [x] **`src/ui/export/ExportOptionsPanel.tsx`** — comment refresh only; `isMeshFormat` already accepted `"skp"`.
- [x] Spec: `engineering/docs/PHASE_4/SPEC.md`.
- [x] Decision: ADR-027.

Per-building selectability in SketchUp comes for free: each `<node>` under the buildings group node maps to one SketchUp group / component, and the live scene already has one `THREE.Mesh` per building, so `traverse → ColladaMesh` produces the right structure without extra bookkeeping.

### Out of scope for slices 1 + 2 (deferred)

- Centre preview canvas (the design's middle column). Re-enables when a format needs it (PNG / PDF / DXF — they pick "current 3D view" or "2D plan").
- Texture export — Maquett's scene has no textures.
- Mesh decimation, weld, triangle limit (the design's mesh-processing toggles remain stubbed for both OBJ and DAE).
- COLLADA `<lines>` for contour edges — none ride along in `ExportSceneRefs` today.
- Multi-material meshes — none in the current scene; the orchestrator reads `material[0]` and ignores secondary slots. If this ever fires for a real scene it's a clear signal to extend the writer.
- Other writers (FBX, IFC, glTF, STL, DXF, DWG, SVG, PDF, PNG) — separate slices, see `engineering/docs/PHASE_4/SPEC.md` slice 3+ candidates.

---

## Backend track — serverless data-acquisition layer (ADR-052)

An **orthogonal infrastructure track**, outside the sequential product phase numbering
above: it removes Maquett's keyless-browser accuracy ceiling without changing the
product. A small TypeScript + Hono backend on Cloudflare Pages Functions
(`engineering/functions/`, co-deployed by the existing `wrangler pages deploy`). Specs
in `engineering/docs/BACKEND_PHASE_{1,2,3,4,5,6}/SPEC.md`. Phases 1–5 shipped
([#251](https://github.com/USerdarER/maquett/pull/251),
[#253](https://github.com/USerdarER/maquett/pull/253),
[#255](https://github.com/USerdarER/maquett/pull/255),
[#257](https://github.com/USerdarER/maquett/pull/257); release bump
[#260](https://github.com/USerdarER/maquett/pull/260);
[#262](https://github.com/USerdarER/maquett/pull/262)); Phase 6 (Overture
`building_part` / Simple-3D assembly) shipped
([#264](https://github.com/USerdarER/maquett/pull/264); attribute-zoom fix
[#265](https://github.com/USerdarER/maquett/issues/265) — Overture tiles only
carry attributes at the archive maxzoom, not z13).

### Backend Phase 1 — Proxy layer (zero behaviour change)

Move every third-party call behind same-origin `/api/*` with graceful fallback to the
current direct keyless path. Spec: `engineering/docs/BACKEND_PHASE_1/SPEC.md`.

- [x] Scaffold `functions/` + `wrangler.toml`; `wrangler pages dev` serves SPA + `/api/health`
- [x] Hono app + UA/timeout middleware + health route
- [x] `POST /api/osm` — Overpass passthrough + server-side mirror/retry
- [x] `GET /api/elevation` — provider dispatch passthrough (AWS default per ADR-051)
- [x] `GET /api/geocode` + `GET /api/reverse` — Nominatim passthroughs
- [x] Client `apiBase.ts` + fallback wrapper; re-point fetchers; cutover + verify

### Backend Phase 2 — Keyed elevation + bbox cache

Add OpenTopography (key as a Pages secret) behind `/api/elevation` + R2/KV bbox cache;
keyless adaptive AWS (ADR-051) stays default + fallback. Spec:
`engineering/docs/BACKEND_PHASE_2/SPEC.md`.

- [x] COG + `geotiff.js` range-read spike in `wrangler pages dev`
- [x] `cog.ts` clip + resample to ADR-051's adaptive grid (unit-tested)
- [x] OpenTopography branch + fallback ladder to keyless AWS
- [x] R2 read-through + KV metadata, rounded-bbox key
- [x] Additive `"opentopography"` provider option in client + attribution; verify

### Backend Phase 3 — Elevation hardening (data quality + cache durability + testability)

Harden the Phase 2 surface from the PR #253 review: no new route/provider. Spec:
`engineering/docs/BACKEND_PHASE_3/SPEC.md`.

- [x] DEM nodata/sentinel → 0 m (sea level) in `cog.ts` decode (unit-tested)
- [x] Cache payload quantised to cm; locked on-disk format
- [x] KV-gated freshness with 30-day TTL (`meta` becomes a read field)
- [x] Extract pure `parseElevationQuery` / `buildGlobaldemUrl` + unit tests
- [x] `demtype` decision documented (server-side default, no UI); verify

### Backend Phase 4 — Overture buildings (keyless, selectable building provider)

Opt-in `overture` building provider mirroring `ELEVATION_PROVIDERS`; replaces the OSM
building stream when chosen; keyless PMTiles range-read; OSM fallback. Spec:
`engineering/docs/BACKEND_PHASE_4/SPEC.md`.

- [x] `BUILDING_PROVIDERS` registry (`osm` default, `overture`) in `types.ts`
- [x] Pure tile-cover / MVT-feature→Building / bbox-clip math (unit-tested)
- [x] `GET /api/buildings/overture` — keyless PMTiles range-read + decode + clip
- [x] `overtureFeaturesToBuildings` (reuse `polygonToBuilding`) + OSM-fallback client
- [x] Orchestrator `buildingProvider` dispatch + MapPicker registry selector; verify

### Backend Phase 5 — Overture as a full import source (roads + landscape + walls)

Broaden the Phase 4 selector: when Overture is chosen, roads / water / parks /
plazas / walls also come from Overture (its `transportation` + `base` PMTiles);
trees + monuments stay OSM (Overture has no theme for them — hybrid, OSM fills
the gap, per-layer OSM fallback). Spec: `engineering/docs/BACKEND_PHASE_5/SPEC.md`.

- [x] Pure extractors `overture{Roads,Landscape,Walls}.ts` + bbox clip (unit-tested)
- [x] `overtureSource.ts` generic tile loop; `fetchOvertureRoads` / `fetchOvertureBase`
- [x] `GET /api/roads/overture` + `GET /api/base/overture` (one base pass → landscape+walls)
- [x] Pure client converters `overture{Roads,Landscape,Walls}Import.ts` + OSM-fallback fetchers
- [x] Registry rename `BUILDING_PROVIDERS`→`MAP_SOURCES`; orchestrator per-layer dispatch; verify

### Backend Phase 6 — Overture `building_part` / Simple-3D assembly

Under Overture, landmarks (Blue Mosque, Hagia Sophia, Eiffel) rendered as flat
~3-storey boxes — the Overture path did no Simple-3D parent/part assembly (Phase
4 deferred it). Read the `building_part` MVT layer from the **same**
`buildings.pmtiles` (one extra visitor, same tile pass) and assemble it through
the OSM cover-test, factored into a shared pure helper. Pure data-path change —
the renderer already supports `baseY` + explicit `height`. Spec:
`engineering/docs/BACKEND_PHASE_6/SPEC.md`.

- [x] `extractOvertureParts` (pure) + node-vitest cases (mirror `extractOvertureFeatures`)
- [x] `fetchOvertureBuildings` reads `building` + `building_part` in one pass → `{buildings, parts}`
- [x] `GET /api/buildings/overture` returns the additive `parts` field
- [x] Factor `assembleParentsAndParts` (shared OSM/Overture cover-test; OSM regression-guarded)
- [x] `overtureFeaturesToBuildings(features, parts, proj)` assembles parts; apiClient + orchestrator threaded; verify

**Why a separate track:** the product roadmap is a linear feature sequence; a
data-acquisition backend is orthogonal infra that progresses independently and must
not renumber or block product phases (ADR-052, user-confirmed).

---

## Phase 4+ candidates (not scheduled)

Picks once the section tool ships. Most are unblocked by the new shell. Ranked by impact-for-effort (the original feature audit was removed in ADR-053; see git history).

### Visible wins, in-stack
- Export workspace — slices 1 (OBJ) + 2 (DAE / SketchUp) shipped under Phase 6. Next priority writers: glTF / GLB, STL, PNG (Three ships first-party exporters for all three).
- 2D Plan workspace (SVG-based; reuses the same building/road/contour data). Unblocks SVG / PDF / DXF export slices.
- Multi-select (shift-click + marquee) + drag-move + duplicate.

### Editing-model investments (mostly C-grade)
- Polygon / rotated footprints (Draw + Reshape tool support).
- Editable terrain heightmap with brush sculpting + live contour rebuild.
- Face-level mesh editing (Extrude, per-face Paint, advanced Roof types) — pick a CSG / half-edge approach once and unlock the rest of the toolset.
- Per-building material picker (whole-building paint is trivial once the selection panel material rows are wired).
- Roof type generators (Flat / Gable / Hip / Shed / Mansard / Butterfly) with pitch / ridge / eave / fascia parameters.

### Cross-cutting
- Undo / Redo via command-pattern reducer refactor.
- Autosave + project files (IndexedDB first, optional backend later — would extend the **Backend track**, ADR-052).
- Units (Metric / Imperial) global formatting layer.
- Image upload → terrain generation (sibling of the map-selection variant already shipped).
- AI edit assistant.
- TS path aliases (`@/scene`, `@/editing`) once import depth hurts.

### Out-of-stack (decide later)
- IFC / FBX / DWG exporters — need server-side conversion tooling; if ever prioritised this would live on the **Backend track** (ADR-052). Defer or drop in favour of glTF / STL / DXF / PDF. (SKP no longer in this list — it routes through Collada under Phase 6 slice 2.)
