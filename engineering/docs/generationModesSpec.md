# Generation Modes — Spec

**Status:** Draft → Implemented
**Date:** 2026-05-07
**Owner:** ugur serdar er

## Problem

Maquett today generates the imported scene exactly one way: real-elevation CDT terrain with carved water basins and contour lines. Architecture students iterating on early massing studies frequently want to ignore site topography entirely and place buildings on a flat plane. Today there is no way to do that — the import pipeline always returns 3D terrain.

## Goal

Let the user pick how the scene is generated **before** importing. Two modes for V1:

- **3D** (default, current behaviour): CDT terrain mesh, contour lines, water carved into basins, buildings/roads/parks/trees sample real elevation.
- **Flat**: single ground plane at Y=0, no contour lines, no water carving. Buildings, roads, parks, water (as flat slabs), and trees still render — all at ground level.

Future modes (e.g. wireframe, low-poly) are planned but out of scope here. The design must accommodate them with minimal lift.

## UX

Two-segment radio-style picker in the "Import from Map" panel, between the search bar and the "Controls:" instructions. Labels: "3D" | "Flat". Default highlight = "3D" on every page load. The chosen mode applies to the *next* import; switching modes after import requires re-opening MapPicker and re-importing.

## Behavioural contract

| Stage / output | 3D mode | Flat mode |
|---|---|---|
| Terrain mesh | CDT mesh with elevation + walls + base | Single Y=0 quad |
| Contour lines | Marching-triangles isolines | Empty group (toggle still flips visually) |
| Water carving (terrain) | Basins carved under large water rings | None |
| Water slabs (landscape) | At sampled `surfaceY` | At Y=0 (flat slab on top of ground) |
| Buildings | Wall base = `getHeight(x, z)` | Wall base = 0 (because `getHeight` returns 0) |
| Roads | Vertices draped on terrain | Vertices flat at Y=0 |
| Parks | Per-vertex height-sampled | All vertices at Y=0 |
| Trees | Stand on sampled height | Stand on Y=0 |
| OSM fetch | Same | Same |
| DEM fetch | Same | Same (kept for parity; cost negligible) |
| Camera / fog / sun | Same | Same |

## Architecture

One new field on `ImportedScene`: `mode: GenerationMode`. MapPicker holds local state, passes it to `onConfirm`. Orchestrator stamps it onto the returned scene. `TopoModel`'s import effect branches on `scene.mode` once.

The terrain pipeline already exposes the right hooks via ADR-031: `setHeightFn(() => 0)` makes every downstream consumer render at Y=0 with no per-consumer code change. Flat mode is mostly *configuration* of existing extension points.

## Future-mode pattern

```ts
// types.ts: GENERATION_MODES registry
{ id: "wireframe", label: "Wireframe", description: "..." }

// TopoModel.tsx: third branch in the import effect
if (mode === "wireframe") { /* ... */ }
```

The MapPicker control iterates the registry, so adding a future mode = one entry + one branch. No App.tsx, MapPicker, or orchestrator changes.

## Out of scope (V1)

- Runtime mode toggle on an existing scene (re-import is required).
- localStorage persistence — mode resets to "3D" on every reload.
- Auto-greying-out of the Contours layer toggle in Flat mode. Acceptable: the toggle visually flipping while the empty contour group's `.visible` no-ops is the same harmless cosmetic pattern as toggling Trees in a scene with no trees. Greying-out would require a new disabled-layer prop down the tree for one mode.
- Skipping the Open-Meteo elevation fetch in Flat mode (~300 ms saving — not user-perceptible).
- Procedural cold-start scene → Flat mode (procedural path doesn't go through `importedScene`; remains 3D until user imports).

## Acceptance

1. Default mode on every page load = "3D" (highlighted in MapPicker).
2. 3D mode is visually identical to today (regression check).
3. Flat mode renders buildings, roads, parks, water (flat slabs), trees on a Y=0 ground plane with no contours.
4. Layer toggles in Flat mode behave correctly; Contours toggle is a no-op (intentional).
5. `npm run type-check && npm run lint` clean.

## ADR

ADR-034 in `DECISIONS.md` records the architectural choice (registry pattern + branch-once in TopoModel + reuse ADR-031 hooks).
