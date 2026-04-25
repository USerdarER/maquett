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

## Phase 2 candidates (not scheduled)

Surfaced by audit + original scope doc. Pick from here once Phase 1.5 lands.

### Editing tools
- Multi-select (shift-click, marquee).
- Undo stack (command-pattern reducer) — prerequisite for most editing tools below.
- Edit existing building: resize, move, floor count, floor height.
- Rotate buildings — requires a transform gizmo (drag handle); `drei`'s `TransformControls` is an option if R3F is ever adopted.
- Polygonal / rotated footprints.
- Compose volumes — add secondary volumes on top of or adjacent to an existing building.
- Dig / cut volumes — subtract a volume from terrain or a building (requires CSG, e.g. `three-bvh-csg`).

### Visual editing
- Color painting — per-building material color, road color, terrain color.
- Terrain editing — raise/lower terrain within a brushed area.

### Platform
- Image upload → terrain generation (sibling to the map-selection variant shipped above).
- Export (OBJ / STL / DXF / PNG).
- AI edit assistant.
- TS path aliases (`@/scene`, `@/editing`) once import depth hurts.
