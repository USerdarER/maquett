# Per-feature detail toggles in map import

Spec for the `DETAIL` section in MapPicker — three per-feature toggles that gate what the import fetches and how it renders. See [ADR-036](../../DECISIONS.md#adr-036--per-feature-detail-toggles-in-map-import-registry--plumbing-first) for the rationale and [#164](https://github.com/USerdarER/maquett/issues/164) for the tracking issue.

> **2026-05-10 updates:**
> - The `courtyards` flag was promoted out of `DETAIL_FLAGS` and is now unconditional — multipolygon inner rings always cut holes through the extruded geometry. See [ADR-039](../../DECISIONS.md#adr-039--always-generate-courtyards-drop-the-import-time-toggle) and [#184](https://github.com/USerdarER/maquett/issues/184).
> - The `landmarks` and `monuments` flags were dropped along with their layer rows in the editor — every former historic / religious / landmark / tower building (and standalone monument markers) now folds into the unified Buildings layer and ships unconditionally. See [ADR-040](../../DECISIONS.md#adr-040--fold-landmarks-and-monuments-back-into-the-buildings-layer).
>
> **2026-05-12 update:**
> - The `roofShapes` flag was retired. The bbox-based parent-cap geometry (gabled / hipped / mansard / flat / skillion) it gated produced misaligned caps on non-rectangular parent footprints; cone-family caps (pyramidal / conical / dome / onion) remain on `building:part` features as before. See [ADR-041](../../DECISIONS.md#adr-041--retire-roofshapes-map-picker-toggle-rollback-adr-036-phase-c). Three toggles remain in the panel.

## Why

Today the OSM import treats every `building=*` feature identically (extruded prism + optional cone/dome roof on `building:part` only) and never queries `historic=*`, `barrier=wall`, `man_made=tower`, `tourism=attraction`, or plaza-style tags. In a city like Istanbul that leaves Topkapı walls, the Galata Tower, the Theodosian land walls, Sultanahmet Square, and dozens of historic ruins either flat-boxed or absent. The geometry layer is also coarse — no courtyards, no gabled roofs on parent buildings, no terrain conformance.

Users want to dial each detail dimension up or down per import without committing to a single coarse "low / medium / high" knob. Each dimension has a different fetch cost, different OSM tag coverage, and different demand profile.

## Scope summary — what each toggle does

Three toggles, grouped into "what to fetch" and "how to render":

| Toggle | Adds OSM tags fetched | Rendering effect | Phase | Default |
|---|---|---|---|---|
| **Walls** | `way["barrier"~"wall\|city_wall\|fence\|retaining_wall"]` | NEW `WallSegment[]` rendered as low extruded polyline (default 0.4 m thick × `height` tag or 3 m fallback) | B | OFF |
| **Plazas** | `way["place"="square"]`, `way["highway"="pedestrian"]["area"="yes"]`, `way["amenity"="marketplace"]` | NEW `LandscapeArea.kind = "plaza"` rendered as flat slab with distinct material | B | OFF |
| **Terrain hug** | (no new fetch — uses existing height function) | Building extruder samples `getHeight(x,z)` per footprint vertex instead of centroid only | C | OFF |

_(Courtyards retired from the registry by [ADR-039](../../DECISIONS.md#adr-039--always-generate-courtyards-drop-the-import-time-toggle) — multipolygon inner rings always cut real holes via `THREE.Shape.holes`, no toggle. Landmarks + monuments retired from the registry by [ADR-040](../../DECISIONS.md#adr-040--fold-landmarks-and-monuments-back-into-the-buildings-layer) — historic / religious / landmark / tower buildings and node-tagged monument markers always import and render under the unified Buildings layer. Roof shapes retired from the registry by [ADR-041](../../DECISIONS.md#adr-041--retire-roofshapes-map-picker-toggle-rollback-adr-036-phase-c) — `building:part` cone-family caps still render, but parent buildings no longer receive bbox-based pitched / mansard / skillion caps.)_

## Phased rollout

### Phase A — plumbing + UI scaffold (current PR)

Goal: ship the buttons rendering and wired through to `importFromBbox`, but every toggle is inert. Locks down the type contract before behaviour changes.

**Type additions** — [`engineering/src/geo/types.ts`](../../src/geo/types.ts):

```ts
export type DetailFlagMeta = {
  id: string;
  label: string;
  description: string;
  defaultValue: boolean;
};

export const DETAIL_FLAGS = [
  { id: "walls",          label: "Walls",         description: "...", defaultValue: false },
  { id: "plazas",         label: "Plazas",        description: "...", defaultValue: false },
  { id: "roofShapes",     label: "Roof shapes",   description: "...", defaultValue: false },
  { id: "terrainHugging", label: "Terrain hug",   description: "...", defaultValue: false },
] as const satisfies readonly DetailFlagMeta[];

export type DetailFlagId = typeof DETAIL_FLAGS[number]["id"];
export type DetailFlags = Record<DetailFlagId, boolean>;
export const DEFAULT_DETAIL_FLAGS: DetailFlags = ...;
```

(Mirrors the proven `GENERATION_MODES` registry pattern from ADR-034.)

**Plumbing**:

1. `ImportFromBboxOptions` gains `detail?: DetailFlags`. Phase A: not destructured by the orchestrator.
2. `MapPicker.Props.onConfirm` widens to `(bbox, mode, detail) => void`.
3. `ImportLanding.Props.onConfirm` mirrors the same widened signature.
4. `App.tsx` `handleConfirmBbox` accepts `detail: DetailFlags = DEFAULT_DETAIL_FLAGS` and forwards it via `importFromBbox(bbox, { onProgress, mode, detail })`.

**UI**: a new `DETAIL` block in MapPicker between the existing `GENERATION MODE` section and the Instructions block. Seven rows, one per flag — label on the left, two-state Off/On radiogroup on the right. Each radiogroup carries `aria-label={f.label}` so screen readers announce the toggled feature, not a generic group label.

**Verification (Phase A)**: `npm run type-check && npm run lint && npm run build` clean. Buttons render below `GENERATION MODE`, can be toggled. Importing with any toggle state produces the same scene as today (no behaviour change).

### Phase B — wire fetched-feature toggles (next PR)

Goal: each of `landmarks / walls / monuments / plazas` toggles changes the actual import.

1. Parameterise `buildOverpassQuery(bbox, detail)`. Each detail flag contributes additional segments (see ADR-036 / the registry).
2. `Building.kind` discriminator: `"generic" | "historic" | "religious" | "landmark" | "tower"`. Phase B uses `kind` only for material tinting; richer per-kind geometry is Phase C.
3. New converters:
   - `osmFeaturesToWalls(resp, proj): WallSegment[]`
   - `osmFeaturesToMonumentMarkers(resp, proj): MonumentMarker[]`
   - `osmFeaturesToLandscape` extends to recognise plaza tags (`LandscapeArea.kind = "plaza"`)
4. New scene modules `engineering/src/scene/walls.ts` and `engineering/src/scene/monuments.ts`. Reuse the role-keyed `materialCache` (ADR-008) with new `"wall"` / `"plaza"` / `"landmark"` roles.
5. `TopoModel.tsx` gains `wallGroup` + `monumentGroup` wired into the existing rebuild effect.

### Phase C — geometry richness (later PR)

Goal: turn on richer per-building geometry for users who want it, without bloating default imports.

1. `buildRoofCap` extends for `gabled | hipped | mansard | flat | skillion`. Applies to parent buildings, not just `building:part` (currently the parent path explicitly skips roof caps).
2. `relationOuterRings` extends to also collect `m.role === "inner"`. `polygonToBuilding` stashes inners on `Building.holes`. `buildBuildingGroup` feeds them to `THREE.Shape.holes` — `ExtrudeGeometry` natively supports holes.
3. Polygon extrusion path replaces `ExtrudeGeometry` with a custom `BufferGeometry` that samples `getHeight(worldX, worldZ)` per footprint vertex. Pattern reference: `buildDrapedPolygon` in [`landscape.ts`](../../src/scene/landscape.ts).

Each Phase C flag is gated behind its respective registry entry.

## Defaults

| Flag | Default | Rationale |
|---|---|---|
| Walls | OFF | New geometry path; opt-in until Phase B's wall renderer has been visually confirmed against several bboxes. |
| Plazas | OFF | Adds a new `LandscapeArea.kind`; opt-in to avoid surprising existing imports. |
| Terrain hug | OFF | Phase C work; most expensive change to validate (replaces `ExtrudeGeometry`). |

_(Landmarks + monuments are no longer toggleable — they're always-on per [ADR-040](../../DECISIONS.md#adr-040--fold-landmarks-and-monuments-back-into-the-buildings-layer). Courtyards is always-on per [ADR-039](../../DECISIONS.md#adr-039--always-generate-courtyards-drop-the-import-time-toggle).)_

Re-import to switch — same contract as `GENERATION_MODE`. No persistence in v1.

## Files touched per phase

| File | Phase A | Phase B | Phase C |
|---|---|---|---|
| `engineering/src/geo/types.ts` | ✓ registry | ✓ widen `LandscapeArea.kind`, extend `ImportedScene` | — |
| `engineering/src/geo/importOrchestrator.ts` | ✓ option type | ✓ gate converters | — |
| `engineering/src/geo/osmImport.ts` | — | ✓ parameterised query, two new converters | ✓ extend `relationOuterRings` for inners |
| `engineering/src/scene/buildings.ts` | — | ✓ `BuildingKind`, material role | ✓ roof shapes, holes, terrain hugging |
| `engineering/src/scene/walls.ts` | — | NEW | — |
| `engineering/src/scene/monuments.ts` | — | NEW | — |
| `engineering/src/scene/landscape.ts` | — | ✓ plaza branch | — |
| `engineering/src/scene/TopoModel.tsx` | — | ✓ `wallGroup`, `monumentGroup` | — |
| `engineering/src/ui/import/MapPicker.tsx` | ✓ DETAIL block | — | — |
| `engineering/src/ui/import/ImportLanding.tsx` | ✓ widen onConfirm | — | — |
| `engineering/src/App.tsx` | ✓ widen handleConfirmBbox | — | — |
| `engineering/src/theme.ts` | — | ✓ per-kind / wall / plaza tints | — |
| `engineering/src/scene/materialCache.ts` | — | ✓ new roles | — |

## Performance budget

The 2026-05-08 [`importPerformanceAudit.md`](../importPerformanceAudit.md) showed all four current OSM converters cost <60 ms total on a 900 × 720 m bbox (97 % of import time is terrain CDT). Expected new costs:

- **Overpass payload**: adding `historic` / `walls` / `monuments` / `plazas` segments at most doubles feature count in dense urban bboxes — well within Overpass response budgets and the existing 30 s timeout.
- **New converters**: each is a single linear scan of `elements[]` with the same shape as existing converters → expected <20 ms each.
- **Wall rendering**: one extruded polyline per segment, ~10–50 segments per dense bbox → <10 ms scene build.
- **Roof shape extension**: ~30–100 extra triangles per building cap, batched in the same `BufferGeometry` per building → no measurable cost.
- **Terrain hugging**: replaces `ExtrudeGeometry` with a custom `BufferGeometry`. Per-vertex `getHeight` calls are O(1) bilinear lookups. Trivial.

No new performance guardrails needed. The existing 2 km × 2 km hard cap and "large area" warning at MapPicker still apply.

## End-to-end verification (after the full Phase A+B+C ship)

1. `npm run type-check && npm run lint && npm run build` clean.
2. Default-import parity: with all flags at their defaults (all three OFF), import a bbox you've imported before; building count must include former landmark / religious / tower buildings and standalone monument markers (per ADR-040, all unconditional now). Tint is uniform — every building renders in the default white material.
3. Each toggle changes the scene: for each of the 3 toggles, import the same Sultanahmet bbox once with the toggle OFF and once ON; capture before/after screenshots. Each toggle must produce a visible diff. (Landmarks / monuments / courtyards / roof shapes are no longer toggleable per ADR-039 / ADR-040 / ADR-041 — verify by importing a multipolygon-with-courtyards bbox and a landmark-rich bbox and confirming both appear unconditionally.)
4. No regressions in non-historic areas: import a residential suburb with all flags ON; confirm no errors, no missing buildings, no stuck import banner.
5. Re-import flow: open editor, click "Import from map", verify toggle state persists across re-opens within the same session and resets on full reload (acceptable v1 behaviour).
6. Accessibility: keyboard-navigate the new buttons (Tab + Enter); confirm `aria-checked` and `role="radio"` are correct via DevTools.
7. Manual UX check: confirm the new `DETAIL` section sits cleanly between `GENERATION MODE` and the instructions panel; no layout overflow at 300 px sidebar width.
