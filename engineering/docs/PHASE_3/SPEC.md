# Phase 3 — UI redesign to match Maquett Editor design

> **Historical spec — shipped 2026-04-27, then partly superseded by ADR-053 (2026-05-22):** the no-op placeholder controls this spec introduced, the 2D Plan placeholder, and the `design/` hand-off folder were removed. See `engineering/docs/PHASE_3_CLEANUP/SPEC.md`. Paths to `design/…` below are kept for historical context and no longer exist.

**Status:** shipped 2026-04-27 (cleanup: ADR-053).
**Decision record:** ADR-019 in `engineering/DECISIONS.md`.

---

## Goal

Adopt the new editor design as the production shell. Already-working features get rewired through the new chrome unchanged; features the design shows but the codebase doesn't yet support render as inert no-op buttons (clickable, but make no scene change). The phase ends with a visual end state that matches the prototype, and a code state where the unbuilt features are obvious because their controls are wired into nothing.

The phase is intentionally scoped to **shell + already-working features**. Real implementations of Extrude, Reshape, Roof, Paint, Terrain, Section, Undo, Polygon footprints, 2D Plan, Export — each is its own follow-on phase.

---

## Reality matrix

The single source of truth for what each control does in this phase.

### Real (wire to existing dispatch / scene state)

| Surface | Behavior |
|---|---|
| Workspace tab `3D Model` | Renders the 3D editor (this phase). |
| MAQUETT brand button | `dispatch({ type: "deselect" })` + clear active tool. |
| Import button | Existing `handleOpenMapPicker` / map-picker flow. |
| Layers — Buildings eye | Existing `showBuildings`. |
| Layers — Roads eye | Existing `showRoads`. |
| Layers — Contours eye | Existing `showContours`. |
| Sun azimuth slider | Existing `lightAngle`. |
| Sun elevation slider | Existing `lightElevation`. |
| Rail — Draw | `enterDrawMode` / `cancelDraw`. |
| Rail — Measure | `enterMeasureMode` / `cancelMeasure`. |
| Draw panel — Floors | Existing `setFloorCount`. |
| Selection panel — Name | New reducer action `renameBuilding`. |
| Selection panel — Floors | New reducer action `setBuildingFloors`. |
| Selection panel — Delete | `deleteSelected`. |
| Click building | `select`. |
| Click empty / Esc | `deselect` / `cancelDraw` / `cancelMeasure`. |
| Building selection ↔ panel routing | Right panel switches Default → Selection on a `selectedId`; Default → Tool when a tool is active; Tool wins over Selection. |

### Real new (in-stack, lands in this phase)

| Surface | Behavior |
|---|---|
| Workspace tabs `2D Plan` / `Export` | Switch to the workspace. The screens themselves are placeholders; switching is real. |
| Status bar | Live readouts: bbox label, dimensions, counts, fps (RAF average), per-tab right-edge label, version. |
| Bottom context hint | Per-tool string + icon at viewport bottom-centre. |
| Viewport — PERSP / ORTHO | Swap `THREE.PerspectiveCamera` ↔ `THREE.OrthographicCamera`, preserve target, refit. |
| Viewport — ISO / TOP / F / S | Animate camera to canned position via existing `cameraControls`. |
| Viewport — Frame all | Compute scene bbox, fit camera. |

### Stub (control is rendered but click is a no-op)

Top chrome: project-name dropdown, Undo, Redo, "SAVED 2m ago" indicator (display-only).
Default panel: every lock toggle; Ground grid + Shadows env toggles.
Selection panel: Roof picker (4 buttons), material picker (5 swatches), Façade Windows / Entrances / Window-ratio slider, Duplicate.
Rail tools: Extrude, Reshape, Roof, Paint, Terrain sculpt, Annotate, Section cut. Each opens its tool panel. Picking the tool sets UI state but does NOT enter the scene's edit mode — the scene continues to behave as if Select.
Tool panels (all controls inside): every Extrude / Reshape / Roof / Paint / Terrain / Annotate / Section input. Measure panel non-distance modes, units, precision, behavior toggles. Settings (Preferences) panel — every input.
Workspaces: 2D Plan placeholder; Export placeholder.
Help panel: static cheat sheet — real (just static).

---

## File layout

```
src/ui/
├── icons/
│   └── index.tsx                     NEW — 35 line icons + Icon wrapper
├── shell/
│   ├── TopChrome.tsx                 NEW
│   ├── StatusBar.tsx                 NEW
│   ├── IconRail.tsx                  NEW
│   ├── ContextHint.tsx               NEW
│   ├── ViewportControls.tsx          NEW
│   └── workspaceTab.ts               NEW — WorkspaceTab type + helpers
├── panels/
│   ├── PanelShell.tsx                NEW
│   ├── DefaultPanel.tsx              NEW
│   ├── SelectionPanel.tsx            NEW
│   └── ToolPanel.tsx                 NEW — switch on activeTool
├── workspaces/
│   ├── Workspace3D.tsx               NEW — composes chrome + scene + panel
│   ├── Workspace2D.tsx               NEW — placeholder
│   └── WorkspaceExport.tsx           NEW — placeholder
├── toolMode.ts                       NEW — ActiveTool + useActiveTool
├── widgets/
│   ├── Slider.tsx                    KEEP
│   └── Toggle.tsx                    KEEP
└── (deleted at Step 12)
    ├── Toolbar.tsx                   DELETE
    ├── SceneControls.tsx             DELETE
    ├── DrawHint.tsx                  DELETE
    └── MeasureHint.tsx               DELETE
```

`src/App.tsx` becomes a thin wrapper: lifts `WorkspaceTab` state, `vis` (visibility), and `sun` state up; renders `<TopChrome>` + active workspace + `<StatusBar>`. Camera state lives inside `Workspace3D`.

---

## Step plan

Each step ends with `npm run type-check` + `npm run build` clean. **Steps 1–10 are non-breaking additions** — new modules that nothing in `App.tsx` imports yet, so the dev server keeps showing the old UI. **Step 11 is the cutover**: `App.tsx` switches over to the new shell in a single commit. **Step 12 deletes** the now-orphaned `Toolbar` / `SceneControls` / `DrawHint` / `MeasureHint` files. The implementer trades visible-progress-per-step for blast-radius isolation — accept that the user sees no UI change until Step 11.

### Step 0 — Scaffold directories

Create the directories above. No code. Confirms the new layout before writing into it.

### Step 0.5 — Design tokens

The prototype renders against six CSS tokens that don't exist in `engineering/src/index.css` yet. Add them to the `@theme` block (verbatim from `design/handoff/editorPrototype/project/Maquett Editor.html` head):

```css
--color-panel-2:    #1f1f2a;
--color-stroke-soft: #272735;
--color-dim-2:      #44444f;
--color-warm-soft:  rgba(212, 165, 116, 0.10);
--color-warm-edge:  rgba(212, 165, 116, 0.35);
--color-danger:     #e08a7a;
```

Without these, every `shell/` and `panels/` component will either invent ad-hoc colors or visually drift from the prototype. Keep the names parallel to the prototype's so Step 2+ can translate `var(--warm-soft)` → `bg-warm-soft` mechanically. No component code in this step — just the token additions.

### Step 1 — Line-icon set

Port `design/handoff/editorPrototype/project/src/icons.jsx` to `src/ui/icons/index.tsx`. One typed `Icon` wrapper:

```ts
type IconProps = { size?: number; className?: string };
```

Stroke uses `currentColor` so `text-warm` / `text-dim` etc. work. Names match the prototype: `Cube`, `Plan`, `Export`, `Cursor`, `Move`, `Rect`, `Reshape`, `Roof`, `Paint`, `Extrude`, `Measure`, `Annotate`, `Section`, `Sun`, `Layers`, `Eye`, `EyeOff`, `Lock`, `Unlock`, `Plus`, `Minus`, `Close`, `Check`, `ChevDown`, `ChevRight`, `Undo`, `Redo`, `Grid`, `Snap`, `North`, `Camera`, `Search`, `Map`, `Building`, `Road`, `Tree`, `Terrain`, `Download`, `Folder`, `Settings`, `Reset`, `Trash`, `Copy`, `Hand`, `Window`, `Door`. Export as a record `Icons` so call sites read `<Icons.Cube size={14}/>`.

### Step 2 — Top chrome

`src/ui/shell/TopChrome.tsx` — 44 px header, three regions: brand + project on the left, three workspace tabs centered, undo / redo / import / saved on the right. Visual reference: `app.jsx::TopChrome`.

Props:

```ts
type Props = {
  tab: WorkspaceTab;
  setTab: (t: WorkspaceTab) => void;
  projectName: string;
  isImporting: boolean;
  onShowSite: () => void;       // brand button
  onImport: () => void;         // existing handler
  onUndo: () => void;           // stub — pass () => {}
  onRedo: () => void;           // stub — pass () => {}
};
```

`src/ui/shell/workspaceTab.ts`:

```ts
export type WorkspaceTab = "3d" | "2d" | "export";
```

`App.tsx` lifts `tab` state. `onShowSite` calls `dispatch({ type: "deselect" })` plus clears the active tool by bumping a `siteRequest` counter that flows into `Workspace3D` (mirrors the prototype). `Import` keeps the existing handler.

### Step 3 — Status bar

`src/ui/shell/StatusBar.tsx`. 26 px footer. Reads from `useEditState`:

- Bbox label: `state.importedScene?.bboxCenter` if present, else `"PROCEDURAL · 100m × 100m"`.
- Site dims / counts: derived from `state.buildings.length`, road count from `importedScene?.roads.length` (else seed 3), trees from `importedScene?.trees.length` (else 0), contour interval (`"1m"` until terrain edits ship).
- fps: **reuse TopoModel's existing RAF** — don't add a second one. TopoModel exposes an `onFrame?: () => void` prop (or pushes via context); `<StatusBar>` consumes it and renders a 60-frame running average. A second `requestAnimationFrame` would measure the page's frame budget rather than WebGL render rate, so the readout would lie when WebGL hangs.
- Right-edge per-tab label: `"WebGL · {fps} fps"` for 3D, `"VECTOR · 1:200"` for 2D, `"READY"` for Export.
- Version: import from `package.json` via Vite's `?raw` or a `__APP_VERSION__` define; fall back to `"v0.4.x-prototype"` hardcoded.

### Step 4 — Active-tool state

`src/ui/toolMode.ts`:

```ts
export type ActiveTool =
  | null
  | "draw" | "extrude" | "reshape" | "roof" | "paint"
  | "terrain" | "annotate" | "measure" | "section"
  | "help" | "settings";

export function useActiveTool(): {
  tool: ActiveTool;
  setTool: (t: ActiveTool) => void;
};
```

The hook is local to `Workspace3D` (each workspace will own its own tool state).

**Two state systems, one user action.** `tool` is React state inside `Workspace3D`. `selectedId` and `mode` live in the `useEditState` reducer. Picking a tool generally needs to touch both — the rail click handler dispatches into the reducer AND updates local state. Don't try to unify them; they have different lifetimes (selectedId persists across workspace switches; tool is per-workspace).

**Adapter rule** — picking a tool dispatches into the existing `EditMode` reducer only for the two tools the reducer knows about. Everything else is UI state only:

| `tool` transition | Reducer effect | Selection effect |
|---|---|---|
| → `null` (from any) | Cancel any in-flight `draw` / `measure` (`cancelDraw` / `cancelMeasure`); reducer returns to `idle`. Applies whether the previous tool was Draw, Measure, or any stub — the cancellation is a no-op when nothing is in flight. | None. |
| → `"draw"` | `enterDrawMode` (which itself clears `selectedId` in the reducer). | None — covered by the reducer. |
| → `"measure"` | `enterMeasureMode` (which itself clears `selectedId` in the reducer). | None — covered by the reducer. |
| → `"help"` | No reducer dispatch. | **Do NOT clear `selectedId`** — Help is the explicit exception, can open over a current selection (matches prototype). |
| → any other stub tool | No reducer dispatch. The reducer stays `idle`; scene continues to act like Select. | Dispatch `deselect` if `selectedId !== null`. |

**Tool-toggle rule** — clicking the active tool deactivates it. The rail's onPick handler is `setTool(tool === t ? null : t)`. Re-clicking Draw while in Draw → `tool=null` → adapter cancels Draw and returns to idle. Re-clicking a stub tool → `tool=null`, no reducer effect.

### Step 5 — Left icon rail (3D)

`src/ui/shell/IconRail.tsx`. 52 px rail, 9 tools + divider + Help (`?`) + Preferences (`,`). Each button is 36×36, hover reveals a tooltip with label + hotkey, active state uses `border-warm-edge` + `bg-warm-soft` + a 2 px warm bar pinned to the left edge.

**Hotkeys are display-only in this phase.** The tooltips render the letter (B / E / R / F / P / T / A / L / S / ? / `,`) for discoverability, but no keyboard handler is wired. The existing `keybindings.ts` covers Esc + Delete/Backspace only — extending it for letter-keys is deferred to whichever phase ships the underlying tool. Reason: `Help (?)` requires Shift+/ which the current `isEditableTarget` guard would need refining for, and binding letter-keys for stub tools that do nothing creates a worse UX than no binding at all.

Tool list (id, icon, label, hotkey):

```ts
[
  { id: "draw", icon: <Icons.Rect/>, label: "Draw volume", kbd: "B" },
  { id: "extrude", icon: <Icons.Extrude/>, label: "Extrude", kbd: "E" },
  { id: "reshape", icon: <Icons.Reshape/>, label: "Reshape", kbd: "R" },
  { id: "roof", icon: <Icons.Roof/>, label: "Roof", kbd: "F" },
  { divider: true },
  { id: "paint", icon: <Icons.Paint/>, label: "Paint", kbd: "P" },
  { id: "terrain", icon: <Icons.Terrain/>, label: "Terrain sculpt", kbd: "T" },
  { divider: true },
  { id: "annotate", icon: <Icons.Annotate/>, label: "Annotate", kbd: "A" },
  { id: "measure", icon: <Icons.Measure/>, label: "Measure", kbd: "L" },
  { id: "section", icon: <Icons.Section/>, label: "Section cut", kbd: "S" },
]
```

Footer: Help + Preferences.

### Step 6 — Default panel

`PanelShell.tsx` — 296 px right column, header (mono-cap title + subtitle) + scrollable body, matches prototype `PanelShell`.

`DefaultPanel.tsx` — three sections:

1. **Layers** — eye + lock per row.
   - Real eyes: Buildings / Roads / Terrain / Contours / Trees / Greenery / Water (all 7).
   - All locks stub.
2. **Sun position** — Azimuth + Elevation sliders (real, replaces existing SceneControls sliders).
3. **Environment** — Ground grid, Shadows toggles (stub).

The whole panel is a single render — no expand/collapse for layer detail in this phase (the prototype has it; defer to Phase 4).

### Step 7 — Selection panel

`SelectionPanel.tsx`. New reducer actions:

```ts
| { type: "renameBuilding"; id: string; name: string }
| { type: "setBuildingFloors"; id: string; n: number }
```

`Building` gains `name?: string` (optional). UI fallback: `Building #{i+1}` based on index in `state.buildings`. Floor count clamps 1..20 (reuse `clampFloors`).

Sections (real / stub):

- **Header** — name input (real); close button → `deselect`.
- **Geometry** — Floors number field (real, dispatches `setBuildingFloors`); Height read-only = `floors * 3.2`. Footprint area = `w * d` (boxes) or polygon area (footprint). Volume = `area * height`. Vertex count = `b.footprint?.length ?? 4`.
- **Roof** — 4 buttons (Flat / Gable / Hip / Spire) — stub.
- **Material** — 5 rows (Concrete-light / Concrete-dark / Brick / Glass / Timber) — stub.
- **Façade** — Windows + Entrances buttons + Window-ratio slider — stub.
- **Footer** — Delete (real) + Duplicate (stub for now; trivial real later).

### Step 8 — Tool panels

`ToolPanel.tsx` switches on `activeTool` and returns one of:

- **DrawPanel** *(real)* — Floors + Floor-height inputs (the existing `state.floorCount` migrates here). Rectangle / Polygon toggle (Polygon = stub). Constraints (Snap to grid, Align to roads, Right-angle lock) — stubs. Keybindings card (static).
- **MeasurePanel** *(mostly real)* — Distance mode (real), Area / Angle / Vertical drop modes (stub). Units (m / cm / mm / ft / in) — stub display. Precision slider — stub. Behavior toggles — stub. **Last-reading card** reads `state.measureDistance` and renders the formatted value (real).
- **ExtrudePanel** *(stub)*, **ReshapePanel** *(stub)*, **RoofPanel** *(stub)*, **PaintPanel** *(stub)*, **TerrainPanel** *(stub)*, **AnnotatePanel** *(stub)*, **SectionPanel** *(stub)* — render the prototype layout exactly. Sliders / number fields render their static value but `onChange` is a no-op.
- **HelpPanel** *(real, static)* — controls & keys cheat sheet from the prototype.
- **SettingsPanel** *(stub)* — Preferences panel layout, all inputs no-op.

Suggestion: each panel lives in its own file under `src/ui/panels/tools/` (`DrawPanel.tsx`, `MeasurePanel.tsx`, etc.) imported by `ToolPanel.tsx`. Keeps the switch readable.

### Step 9 — Viewport controls

`ViewportControls.tsx` — top-right cluster of three pill groups:

1. PERSP / ORTHO toggle.
2. ISO / TOP / F / S preset buttons.
3. Frame-all (single icon button).

Real wiring:

- **Projection swap.** `cameraControls.ts` gains a `setProjection(kind: "persp" | "ortho")` that disposes the current camera, builds the other kind centered on the same target with a sized frustum, and re-binds orbit / pan / zoom. Calling code holds the camera target; the helper preserves it.
- **View presets.** `cameraControls.ts` gains `animateToView(view: "iso" | "top" | "front" | "side", duration = 400)`. Targets are canned positions relative to scene bbox center (pre-existing `recenter` helper).
- **Frame all.** Compute scene bbox via `THREE.Box3.setFromObject(sceneRoot)`; call existing `recenter` + `setDistLimits` to fit.

`Workspace3D` owns the camera state and passes the three callbacks down.

**Type-system ripple — read before starting.** The current code is type-locked to `THREE.PerspectiveCamera` in at least six places. The projection swap means widening every one of these to `THREE.PerspectiveCamera | THREE.OrthographicCamera`. Confirm each compiles before claiming Step 9 done:

| File | What changes |
|---|---|
| `src/scene/cameraControls.ts` | `attachCameraControls(domEl, camera: PerspectiveCamera, refs)` → param type widens to a union. Internals (`camera.position.set` + `camera.lookAt`) work for both. New `setProjection` rebuilds the camera in place. |
| `src/scene/TopoModel.tsx` | `cameraRef = useRef<THREE.PerspectiveCamera \| null>(null)` → ref type widens. Resize handler at `onResize` branches: PerspectiveCamera updates `aspect`; OrthographicCamera updates `left/right/top/bottom` from the new viewport size + a fixed world-units-per-pixel ratio. The imported-scene effect's `camera.far = ...` works for both, but ortho also needs frustum recompute after `recenter`. |
| `src/editing/useSceneInteraction.ts` | `camera: RefObject<THREE.PerspectiveCamera \| null>` → union type. |
| `src/editing/selection.ts` (`pickBuildingId`) | `camera: PerspectiveCamera` parameter → union type. `THREE.Raycaster.setFromCamera` accepts both, so the body needs no logic change. |
| `src/editing/drawMode.ts` (`pickGroundPoint`) | Same as above. |
| `src/editing/measureMode.ts` (`pickPoint3D`) | Same as above. |

**Recommended pre-Step-9 spike** (~30 min): on a throwaway branch, change just the type signatures (no `setProjection` implementation yet, no UI) and run `npm run type-check`. If it stays clean, the swap is safe to build out. If something cascades unexpectedly, you've found it before you've also built the UI on top.

### Step 10 — Context hint

`ContextHint.tsx`. Bottom-centre 8/14 px pill with backdrop-blur. Hint dictionary mirrors the prototype:

```ts
const HINTS: Record<NonNullable<ActiveTool> | "select", { icon: ReactNode; msg: string }> = {
  select:   { icon: <Icons.Cursor size={12}/>, msg: "Click a building to select · Esc to clear" },
  draw:     { icon: <Icons.Rect size={12}/>,    msg: "Click two corners to place a rectangular volume · Esc to cancel" },
  measure:  { icon: <Icons.Measure size={12}/>, msg: "Click two points to measure distance" },
  extrude:  { /* ... */ },
  reshape:  { /* ... */ },
  roof:     { /* ... */ },
  paint:    { /* ... */ },
  terrain:  { /* ... */ },
  annotate: { /* ... */ },
  section:  { /* ... */ },
};
```

Replaces both `DrawHint` and `MeasureHint`. Selection-state branch on `select` covers the existing "Building selected · Delete to remove" message.

### Step 11 — Workspaces

`Workspace3D.tsx` — composition (replaces today's `App` body):

```
<div flex>
  <IconRail tool={tool} setTool={setTool}/>
  <div flex-1 relative>
    <TopoModel {...}/>
    <ViewportControls .../>
    <ContextHint tool={tool} selectedId={state.selectedId}/>
  </div>
  {showHelp ? <HelpPanel/>
   : showToolPanel ? <ToolPanel tool={tool}/>
   : showSelectionPanel ? <SelectionPanel id={selectedId}/>
   : <DefaultPanel .../>}
</div>
```

`Workspace2D.tsx` and `WorkspaceExport.tsx` — full-bleed centered placeholder with the workspace icon, title, and a one-line "Coming in Phase 4 / 5" caption.

`App.tsx` — lifts `tab`, `vis`, `sun`, `siteRequest` state; routes to the correct workspace; passes `vis` + `sun` into `Workspace3D` (and into `Workspace2D` later when it ships).

### Step 12 — Cleanup

Delete the four obsolete UI files. Walk the verification flow. Run `lint`. Update `engineering/PROGRESS.md` with the Week N snapshot.

---

## Verification flow

1. Cold load: top chrome with 3D tab active; left rail with 9 tools + 2 footer items; right panel shows Default (layers + sun + environment). Status bar reads `PROCEDURAL · 100m × 100m`, building / road / contour counts, `WebGL · ~60 fps`.
2. Toggle Buildings / Roads / Contours visibility → scene updates.
3. Drag sun sliders → shadows update.
4. Click a building → panel switches to Selection. Editing the name + floors persists. Delete removes the building. Roof / material / façade / duplicate clicks do nothing visible in the scene.
5. Pick Draw on the rail → panel switches to Draw Volume. Floors input edits. Two clicks place a new building.
6. Pick Measure → context hint updates. Two clicks → distance shown in panel last-reading card + hint.
7. Pick Extrude / Reshape / Roof / Paint / Terrain / Annotate / Section → right panel switches per tool; every input renders; nothing mutates the scene.
8. Click PERSP / ORTHO → camera projection swaps, target preserved.
9. Click ISO / TOP / F / S → camera animates to preset.
10. Click Frame-all → camera fits scene bbox.
11. Switch to 2D Plan → placeholder. Switch to Export → placeholder. Switch back to 3D → tool / selection state preserved.
12. Click MAQUETT brand button → selection + active tool clear.
13. Import button still launches the map picker; an import succeeds and status bar shows the imported bbox label.
14. `npm run type-check` clean; `npm run build` succeeds; `npm run lint` clean.

---

## Risks / things to watch

- **`useEditState` accretion.** Adding `renameBuilding` + `setBuildingFloors` is fine, but if the panel grows further in this phase, prefer a single `updateBuilding` action with a partial patch over a third bespoke action.
- **Camera projection swap.** Re-binding gestures after a camera rebuild is the part most likely to regress orbit / pan / zoom. Smoke-test all three after Step 9.
- **fps counter cost.** A cheap RAF average is fine. Don't add a `requestAnimationFrame` per render — there's already one inside `TopoModel`; expose it via a callback / context if needed.
- **Tool-panel render volume.** ~10 tool panels with realistic-looking but inert controls is a lot of UI surface. Keep each panel's component small and lean on `PanelShell` + `Slider` + `Toggle` + simple `<RowToggle>` widget. The point is shape, not styling per panel.
- **Layer locks doing nothing visible.** Prototype shows lock icons next to each layer eye. They render but don't gate interactions in this phase. That's intentional — layer locking ties to multi-select / drag-move (Phase 4).
- **Old vs new chrome co-existing.** Steps 1–10 add new files that nothing in `App.tsx` imports yet, so the old shell keeps rendering. Step 11 is the actual cutover. Step 12 deletes the now-orphaned old files. Don't fall for the temptation to wire each new component into `App.tsx` as you build it — that creates a half-mounted state where two rails or two top chromes render side-by-side.

- **Step ordering — consider swapping Steps 8 and 9.** Step 9's camera-projection swap is the highest-risk piece of the phase (see the type-system ripple table). Step 8 is the highest-volume but lowest-risk piece (~10 inert tool panels). If you do Step 9 first, you discover any camera-swap surprises before you've built the panel volume on top of it. Counter-argument: keeping the run as-listed gives a cleaner story (icons → chrome → state → panels → camera → glue). Either is defensible — pick based on whether you want the risk front-loaded or the cosmetic progress front-loaded. Document the choice in the first PR if you swap.

---

## Out of scope (deferred)

- Polygon footprints (Phase 4).
- Real Extrude / Reshape / Roof / Paint / Terrain / Section behavior (later phases).
- Multi-select + marquee + drag-move + duplicate (Phase 4).
- Undo / Redo command stack (Phase 4 prerequisite).
- Autosave + project files (later).
- 2D Plan workspace (Phase 5).
- Export pipeline (Phase 4 — likely first follow-on, since glTF / STL / PNG / SVG / PDF are all in-stack).
