# Maquett Editor design — feature audit & feasibility

Source: `design/handoff/editorPrototype/project/` (Claude Design HTML/JSX prototype).
Stack assessed against: React 19 + TypeScript + Vite 8, Three.js 0.184 (raw), Tailwind v4, maplibre-gl. Phase 1 + 1.5 shipped (select / delete / draw rectangle); Phase 2 in progress (map import).

Feasibility legend:

- **A — already partial:** the prototype expands UI around something the engineering codebase already does.
- **B — straightforward in stack:** pure Three.js / React work, no new heavy dependencies.
- **C — possible but heavy:** needs a substantial new subsystem (CSG, mesh editing, server, etc.) but fits the stack.
- **D — needs out-of-stack infrastructure:** new dependency family (BIM kernel, CAD libs, AI backend, file servers).

---

## 1. App shell & top chrome (`app.jsx`)

| Feature | What it does | Feasibility |
|---|---|---|
| Three workspace tabs (3D / 2D / Export) | Center pill switches the whole right pane between three modes | **B.** A union-typed `tab` state in `App.tsx` rendering one of three workspace components. |
| MAQUETT brand button → "Show site & layers" | Resets selection/tool and forces the default panel | **A.** Already trivial — bumps a `siteRequest` counter that effects clear `tool` and `selectedId`. |
| Project name dropdown ("Istanbul / Sultanahmet") | Project picker / recent files | **C.** Needs persistence (IndexedDB or backend). UI itself is trivial. |
| Undo / Redo (⌘Z / ⌘⇧Z) | Edit history | **C.** Engineering code uses a reducer (`useEditState`) but no command stack yet. Need to convert mutations into reversible actions or snapshot diffs. Doable but touches every edit op. |
| IMPORT button (⌘I) | Opens Mapbox-style picker | **A.** Already shipping in Phase 2 (`MapPicker.tsx`, `feature/import-from-map`). |
| "SAVED 2m ago" indicator | Autosave status | **C.** Requires a persistence layer. |
| Status bar | Coords / site size / counts / "WebGL · 60fps" / version | **B.** All readouts derive from existing state. fps counter is a few lines. |

---

## 2. 3D workspace (`workspace-3d.jsx`)

### 2a. Icon rail (left, 52 px)

The rail in the design has **9 tools + 2 footer items**. The current Toolbar has Select / Delete / Draw / Measure-style entries — this is a major UX expansion.

| Tool | Hotkey | Purpose | Feasibility |
|---|---|---|---|
| Draw volume | B | 2-click rectangular footprint with floor count | **A.** Already shipped (rectangular + floor count). The design adds a "Polygon" sub-mode (see panel below). |
| Extrude | E | Click a face, drag to push/pull | **C.** Needs face-level mesh editing. Each building today is a single extruded prism per `buildings.ts` — no half-edge / face-id system. Either build one or use a CSG/mesh-edit library (e.g. three-bvh-csg, meshoptimizer wrappers). Significant. |
| Reshape | R | Move/add/remove vertices, bevel corners | **C.** Same as above — need an editable polygon footprint with vertex handles in 3D. The 2D canvas already shows this concept. |
| Roof | F | Flat / gable / hip / shed / mansard / butterfly + pitch, ridge offset, eave overhang, fascia | **C.** Each roof type is procedurally generatable (THREE.ExtrudeGeometry / custom geometry), but you need a "roof description" data model on each building and the geometry switch logic. Mansard/butterfly are the trickier ones. |
| Paint | P | Pick material, click face or whole building | **A/B.** Whole-building paint is a one-line material swap (you already have `materialCache.ts`). Per-face paint needs face groups, which depends on the same face-editing infrastructure as Extrude. |
| Terrain sculpt | T | Raise/lower/smooth/flatten brush, radius/strength/falloff, "preserve under buildings" | **C.** You have a procedural heightmap (`terrain.ts`, noise-based). Sculpting needs an editable heightmap (Float32Array) with brush stamping. The "preserve under buildings" mask requires a footprint→heightmap rasterization pass. Doable in raw Three.js, week-scale work. |
| Annotate | A | Text callouts, dimension lines, north arrow placed in scene | **B.** Sprite labels via `THREE.Sprite` or HTML overlays anchored to world coords. Persistence is just a list of annotation objects in state. |
| Measure | L | Distance / area / angle / vertical drop, snap to vertex/midpoint, pinned readings | **A.** You already have `measureMode.ts` and `MeasureHint.tsx` — extend with area/angle modes. |
| Section cut | S | Plane along X/Y/Z, position + angle slider, hatch + hide-back-half | **B.** Three.js has `clippingPlanes` on materials and `localClippingEnabled` on the renderer. Hatch fill on the cut plane is the trickier visual but achievable with a stencil pass or post-processed cap. |
| Help (?) | ? | Controls & keys cheat sheet | **B.** Static panel. |
| Preferences (,) | , | Units / viewport / input / autosave | **B.** State-only; autosave + version history are the parts tied to persistence. |

### 2b. Viewport overlays

| Overlay | Feasibility |
|---|---|
| `PERSP` / `ORTHO` toggle | **B.** Swap between `THREE.PerspectiveCamera` and `THREE.OrthographicCamera`. Camera-control state has to migrate cleanly. |
| View presets `ISO / TOP / F / S` | **B.** Animated camera moves to canned positions; existing `cameraControls.ts` already animates. |
| Frame-all (Reset) | **A.** Trivial — bounding-box from scene → fit camera. Already partially used. |
| Bottom contextual hint banner | **B.** Per-tool string + icon. |
| Help panel (controls/keys) | **B.** Static. |

---

## 3. 2D Plan workspace (`workspace-2d.jsx`)

This is a whole new orthographic top-down drafting view that does **not** exist today.

| Feature | Feasibility |
|---|---|
| Top-down vector render of buildings, roads, contours, site bounds | **B.** SVG (as the prototype does) or Three.js orthographic. SVG is faster to ship and matches the prototype. |
| Major + minor grid (50/10 m), origin axes | **B.** Pure SVG. |
| Scale dropdown (1:50 → 1:1000) | **B.** Affects the SVG transform + scale-bar. |
| Snap toggle, grid toggle, dimensions toggle | **B.** All UI state. |
| Zoom −/+/Fit, percent readout | **B.** Pan-zoom on SVG with wheel + drag. |
| Live cursor coords (X / Y / Δ) | **B.** Pointer-move handler. |
| Vertex handles on selection | **B.** Already drawn in the prototype Canvas2D. |
| Auto dimension lines on selection (top + left) | **B.** Compute bbox, emit SVG lines + ticks + labels. |
| North arrow + scale bar | **B.** Static SVG decoration, scale-bar reflects the scale state. |
| Tools: Select, Pan, Draw shape, Reshape, Dimension, Annotate, North arrow | Mostly **B**, except **Reshape** which is the same vertex-edit dependency as the 3D Reshape tool. |

---

## 4. Right-side properties panels (`panel-properties.jsx`)

The panel is **context-driven**: it shows three different bodies depending on whether a tool is active, a building is selected, or neither.

### 4a. Default panel (no selection, no active tool)

| Feature | Feasibility |
|---|---|
| **Layers list** with per-row visibility eye + lock icon: Buildings (9), Roads (3), Terrain, Contour Lines (1m spacing), Trees & Greenery, Annotations, Section Cuts | **A.** You already have `vis` + `locked` state plumbed end-to-end. Trees and Annotations are new categories that need scene support. |
| Sun **Azimuth** (0–360°) + **Elevation** (5–85°) sliders | **A.** Already implemented. |
| Environment toggles: Ground grid, Shadows | **B.** Both straightforward — grid is `THREE.GridHelper`, shadows already on. |

### 4b. Selection panel (a building is selected)

| Feature | Feasibility |
|---|---|
| Editable building name | **B.** Add a `name` field to the building data model. |
| Floors + Height (auto = floors × 3.2 m) | **A.** Already partially in `useEditState`. Make height bidirectionally linked. |
| Read-outs: Footprint area, Volume, Vertex count | **B.** Computed from polygon. |
| Roof picker: Flat / Gable / Hip / Spire (visual icons) | **C.** As above — needs roof geometry generators per kind. |
| Material picker: Concrete-light / Concrete-dark / Brick / Glass / Timber | **A.** Maps to `materialCache.ts`. Add presets. |
| Façade: Windows / Entrances buttons + Window-ratio slider | **C.** This is a generative façade layout. Could be procedural texture (decals on walls) — moderate work. Real per-window geometry is heavy. A texture-based approach is the pragmatic path. |
| Delete / Duplicate buttons | **A.** Delete already exists. Duplicate is one new reducer action. |

### 4c. Tool panels (active when a rail tool is picked)

Each tool has its own panel with mode toggles, sliders, and a keybindings cheat-sheet card. Feasibility tracks the underlying tool from §2a:

| Tool panel | Notable controls | Feasibility |
|---|---|---|
| Draw Volume | Default floors / floor height; Rectangle vs Polygon footprint; Snap-to-grid, Align-to-roads, Right-angle-lock | Rect: **A.** Polygon: **C** (needs polygon footprint pipeline through `buildings.ts`). Align-to-roads is non-trivial geometry. |
| Extrude | Push/pull, along-normal, free-direction; Offset slider; Snap step; Keep face planar; Auto-bridge | **C.** Requires face-edit infrastructure. |
| Reshape | Vertex / Edge / Face target; Add / Remove / Bevel; Snap, right-angle lock, axis lock | **C.** As above. |
| Roof | 6 styles, pitch, ridge offset, eave overhang, fascia, 4 material swatches, gutters / rafters / solar-ready toggles | **C.** Geometry generators per type; PV panel layout is its own mini-feature. |
| Terrain Sculpt | Raise / Lower / Smooth / Flatten; brush radius / strength / falloff; preserve under buildings & roads; live contour update | **C.** Editable heightmap pipeline. |
| Paint | Active material card + 12-swatch library; apply to whole building / single face / roof only | Whole-building **A**; single face **C**. |
| Annotate | Text callout / dimension line / north arrow; text size; leader length | **B.** |
| Measure | Distance / Area / Angle / Vertical drop; m / cm / mm / ft / in; precision; vertex+midpoint snap; pin to scene; show in plan & section; last-reading display | Distance already exists (**A**); other modes **B**. |
| Section Cut | X / Y / Z plane; position + angle; cut-hatch toggle; hide-back-half | **B.** Three.js clipping planes. |
| Preferences | Metric/Imperial; decimals; default snap; viewport toggles; FOV; bg brightness; orbit/zoom speed; autosave; version history | UI **B**; persistence/version history **C**. |

---

## 5. Export workspace (`workspace-export.jsx`)

A full canvas-takeover with three columns: format picker · live preview · per-format options.

### 5a. Formats offered

**3D Mesh** — OBJ, FBX, glTF/GLB, STL.
**BIM** — IFC, SKP.
**2D / CAD** — DXF, DWG, SVG.
**Image / Print** — PDF, PNG.

### 5b. Per-format option sets

| Format | Options | Feasibility |
|---|---|---|
| **OBJ** | Mesh detail, triangle limit, triangulate, weld, merge by material, materials, bake textures, coordinate system (Y-up m / Z-up m / Y-up cm) | **B.** Three.js has `OBJExporter` (in `examples/jsm/exporters`). Coord-system swaps are a transform step. |
| **glTF / GLB** | Same family + PBR materials | **B.** `GLTFExporter` is built-in. Best-in-class — likely the easiest win. |
| **STL** | Solid mesh for 3D printing | **B.** `STLExporter` is built-in. |
| **FBX** | Autodesk + materials | **D.** No first-party FBX writer in Three.js. Existing JS FBX exporters are limited; usually requires a server-side conversion (Blender headless, FBX SDK). |
| **IFC** | IFC 4 Reference View / Design Transfer / IFC 2x3 + IfcBuilding / IfcSite / IfcSlab / IfcRoad toggles | **D.** IFC writing needs a BIM kernel — `web-ifc` (read-mostly) or server-side IfcOpenShell. Real BIM export is its own R&D track. |
| **SKP** | Editable groups | **D.** SketchUp's format is closed-ish; SDK is C++. Realistically a server task or skipped. |
| **DXF** | 2D plan / section source, layers (buildings/roads/contours/dimensions/annotations), page A1–Letter, scale | **C.** `dxf-writer` and similar JS libs exist. Generating is fine for plan view; section views depend on the section-cut tool. |
| **DWG** | Native AutoCAD | **D.** No realistic open-source JS writer. Server conversion (LibreDWG / Teigha) only. |
| **SVG** | Same layer set as DXF | **B.** Render the 2D workspace to a static SVG — already SVG today. |
| **PDF** | A1/A2/A3 sheet, scale, north arrow / scale bar / title block toggles | **B.** `jspdf` or `pdf-lib` + an SVG-to-PDF step. Title block is layout work but not hard. |
| **PNG** | 3D or 2D source, W×H px, shadows / transparent BG / edge lines | **B.** Three.js `renderer.domElement.toDataURL()` at custom resolution; offscreen render-target for upscale. Edge lines = post-process outline pass (e.g. SSAO/Sobel via three-postprocessing). |

### 5c. Common export UI

| Feature | Feasibility |
|---|---|
| Live preview panel switching between 2D and 3D source per format | **B.** Reuses Canvas2D / Canvas3D. |
| Sheet-frame overlay (dashed warm rectangle) for PDF/DXF/DWG | **B.** Pure CSS overlay. |
| Filename input + dynamic extension | **B.** |
| Estimated file size + content summary | **B.** Heuristic until real export runs. |
| EXPORT button → file download | **B** for any format whose generator works in-browser. |

---

## 6. Cross-cutting / infrastructure

| Capability | Where it shows up | Feasibility |
|---|---|---|
| **Multi-select** | Implied by "Marquee select", "Shift+Click add", "Move selection" in the Help panel | **B.** Selection state becomes `Set<buildingId>`; reducer handles add/remove. |
| **Move / drag building** | Help panel + select hint | **B.** Drag handler updating footprint translation. |
| **Duplicate (Alt+drag)** | Help panel + selection panel | **B.** New reducer action + drag variant. |
| **Polygon / non-axis-aligned footprints** | Draw panel + reshape | **C.** Pipeline change in `buildings.ts` (currently rectangles only). |
| **Editable terrain heightmap** | Terrain sculpt + "Update contours live" | **C.** Significant — replace procedural noise with an editable Float32Array; contour rebuild on edit. |
| **Trees / greenery layer** | Layers list + 3D scene | **B.** Instanced mesh of cylinder + sphere or imposters. |
| **Annotation system** | Layers list + Annotate tool | **B.** New annotation slice in state. |
| **Section cuts as data** | Layers list + Section tool | **B.** Persisted clipping plane definitions. |
| **Undo / Redo + History** | Top chrome + Preferences "version history" | **C.** Command-pattern refactor of `useEditState`. |
| **Autosave + project files** | "SAVED 2m ago", project name dropdown | **C.** Persistence layer (IndexedDB for local, optional backend). |
| **Units (Metric / Imperial) globally** | Preferences | **B.** A formatting layer + a unit context. |
| **Keyboard shortcut system** | Help panel + every tool | **A.** `keybindings.ts` already exists; expand. |

---

## 7. What's NOT in this design that the product vision still needs

The full Maquett scope (per `CLAUDE.md`) includes:

- **Upload site-plan image → terrain generation.** The design starts post-upload — there's an `IMPORT` button but no onboarding/upload flow. Already handled in your Phase 2 map-import direction; covered in `screens/onboarding/`.
- **AI-assisted edits.** No AI panel in the prototype despite a folder for `screens/aiAssist/`. **D** when it lands — needs a model endpoint.

---

## 8. Suggested phasing

If you want a concrete order to grow the current app into this design, ranked by "impact for effort":

1. **Workspace-tabs scaffold + Export workspace with glTF / STL / PNG / SVG / PDF.** All-B work, big visible win, exposes existing scene to real export targets.
2. **Default panel parity with the design.** Layers list with eye/lock + sun + environment — mostly already there, finish wiring.
3. **Selection panel build-out.** Name, material picker, duplicate, area/volume readouts. **A/B** work.
4. **Section cut tool.** **B** via Three.js clipping planes — high "wow", low risk.
5. **2D plan workspace.** SVG-based, reuses existing data — gets you DXF and PDF exports almost for free.
6. **Multi-select + drag-move + polygon footprints.** Unlocks the rest of the editing toolset.
7. **Editable terrain (sculpt) and contour rebuild.** **C** but isolated subsystem.
8. **Face editing (Extrude / Reshape / per-face Paint / advanced Roof).** The biggest **C** investment — pick a CSG or half-edge approach and commit.
9. **Undo/redo + autosave + project files.** Cross-cutting **C** — easier once the data model has settled from steps 1–8.
10. **IFC / FBX / DWG.** Defer or skip — these need server-side tooling and are not core to architecture-student workflows the way glTF/STL/DXF/PDF are.

The **D-grade items** (FBX, IFC, SKP, DWG, AI assist) are the ones where you'll most want to decide early whether to build the backend, partner, or drop the format from scope.
