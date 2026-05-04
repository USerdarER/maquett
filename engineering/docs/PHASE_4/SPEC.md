# Phase 4 — Export pipeline

This document covers the export workspace's per-format slices. Each slice
ships one writer behind the existing Export workspace UI scaffolded in
Phase 3.

---

## Slice 1 — OBJ export (shipped 2026-05-03)

Shipped in [PR #126](https://github.com/) (commit `91ad0bd`). First real
behaviour behind the Export tab. Wavefront OBJ + MTL, downloaded as a pair
when "Include materials" is on.

**Implementation summary:**

- `src/export/exportObj.ts` — clones the active scene refs, applies a Y→Z
  rotation, expands `InstancedMesh` (trees) into N child meshes, walks
  unique materials, and hands the prepared root to Three's
  `OBJExporter`.
- `src/export/objMtlWriter.ts` — hand-written MTL emitter (Three's
  `OBJExporter` doesn't write MTL itself).
- `src/export/types.ts` — `SceneExportHandle.exportToObj`, the
  scene-bound contract published by `TopoModel`.
- `src/export/formats.ts` — `VISIBLE_FORMAT_IDS = ["obj"]`, full design
  catalogue of 11 formats coded against but hidden until each writer
  lands.
- `src/ui/workspaces/WorkspaceExport.tsx` — 2-column layout (the
  design's centre preview is dropped per project decision; the centre
  is an empty flex spacer). EXPORT button calls
  `sceneExportHandle.exportToObj(opts)` and downloads via a Blob anchor.
- `src/ui/export/ExportFormatList.tsx`, `ExportFormatCard.tsx`,
  `ExportOptionsPanel.tsx`, `MeshOptions.tsx` — UI surface, mostly
  static today and unlocked progressively as more formats land.

**Coordinate convention:** +Z up, meters. Matches the design's
"Z-up · meters (Rhino, AutoCAD)" coordinate dropdown option.

**Material model:** canonical theme-keyed names (`maquett_building`,
`maquett_terrain`, `maquett_road`, `maquett_tree`, …) regardless of
selection state — so a building that happens to be selected at export
time doesn't ship out warm-coloured.

**Known gap:** SketchUp Free / Web doesn't import OBJ. Slice 2 closes
that gap.

---

## Slice 2 — DAE (Collada) / SketchUp export (this slice, 2026-05-04)

**Goal:** Make the Export workspace's "SketchUp" card produce a
SketchUp-importable file. SketchUp's free tier supports `.dae` (Collada)
natively across every version, so we route the SKP card through a
Collada 1.4.1 writer.

**Decision:** ADR-027 — Route SketchUp export through Collada (.dae).

**Visible delta:**

- `formats.ts → VISIBLE_FORMAT_IDS` grows from `["obj"]` to
  `["obj", "skp"]`. The format-list sidebar now shows two cards: OBJ
  (3D Mesh group) and SketchUp (BIM group).
- The SKP card's badge changes from `.obj` to `.dae`; description
  changes from "OBJ + MTL · all SketchUp versions" to "Collada ·
  all SketchUp versions". `name: "SketchUp"` and `estSize: "~12 MB"`
  unchanged.
- Selecting the SketchUp card surfaces the same MeshOptions block as
  OBJ (Geometry toggles + Materials toggle). The right-column header
  reads "SketchUp options". `ExportOptionsPanel.isMeshFormat` already
  includes `"skp"` from the Phase-3 stub, so no UI change is needed.
- Clicking EXPORT downloads `<filename>.dae`.

**Reuse, not rewrite:**

The OBJ slice's prep pipeline (clone-active-subtrees → expand-instanced
→ Y→Z rotation → canonical material names) applies unchanged to DAE.
Those four helpers and their two constants are extracted from
`exportObj.ts` into a new shared module:

- `src/export/cloneForExport.ts` — `ExportSceneRefs`, `appendIfActive`,
  `expandInstancedMeshes`, `registerMaterial`, `canonicalNameFor`,
  `MATERIAL_NAME_BY_HEX`, `Y_TO_Z_UP_X_ROTATION`,
  `prepareExportRoot(refs, geometryFlags)` (the orchestrator step).

`exportObj.ts` is refactored to import these — no behavioural change,
verified by the build + lint passing and a manual OBJ export round-trip.

**New code:**

- `src/export/colladaWriter.ts` — pure XML emitter. Takes a list of
  prepared meshes (each `{ name, geometry, material, parentNode }`) and
  a list of unique materials, returns a Collada 1.4.1 XML string.
- `src/export/exportDae.ts` — orchestrator. Calls
  `prepareExportRoot()`, walks the prepared root collecting
  `MeshRecord`s and unique materials, then calls `colladaWriter`.
  Returns `{ dae: string }`.

**XML structure emitted:**

```
<COLLADA version="1.4.1">
  <asset>
    <created>{ISO timestamp}</created>
    <unit name="meter" meter="1"/>
    <up_axis>Z_UP</up_axis>
  </asset>
  <library_effects>          one <effect> per unique material (Phong, diffuse=color)
  <library_materials>        one <material> per effect
  <library_geometries>       one <geometry><mesh> per Three Mesh
                             positions + normals only; no UVs / textures
  <library_visual_scenes>    one <visual_scene> with a <node> per top-level group
                             (Buildings / Terrain / Roads / Trees), child
                             <node>s per mesh, each binding its <material>
  <scene><instance_visual_scene/></scene>
</COLLADA>
```

Per-building selectability in SketchUp: each child `<node>` under the
Buildings group node maps to one SketchUp group/component. The buildings
group already has one `THREE.Mesh` per building today (`buildings.ts`
builds them as separate meshes), so the structure naturally produces one
node per building when we walk children.

**Coordinate convention:** identical to OBJ. Apply
`Y_TO_Z_UP_X_ROTATION` on the export root and declare
`<up_axis>Z_UP</up_axis>` in the Collada `<asset>`.

**Material model:** identical canonical theme-keyed names. Phong
`<diffuse><color>r g b 1</color></diffuse>` (no specular, no textures).
SketchUp reads diffuse for its "front face material" colour.

**Why hand-rolled XML, not a library:**

OBJ slice 1 already established a hand-roll precedent
(`objMtlWriter.ts`). Collada output for our four scene families is
structurally repetitive — three or four template strings cover most of
it. Avoiding a runtime dep keeps `vendor` chunks where they are and
gives full control over edge cases SketchUp's importer cares about
(specifically: `<up_axis>` ordering, `<unit>` formatting, `<triangles>`
input semantics).

**Tests:**

`src/export/colladaWriter.test.ts` — vitest, `node` environment.
Asserts (string-based, no DOMParser since the test env is `node`):

- Output begins with `<?xml version="1.0"`.
- Contains `<COLLADA xmlns="http://www.collada.org/2005/11/COLLADASchema" version="1.4.1">`.
- Contains `<unit name="meter" meter="1"/>` and `<up_axis>Z_UP</up_axis>`.
- Contains at least one `<geometry id=…>`, `<material id=…>`,
  `<effect id=…>`, `<visual_scene id=…>`.
- For a single-mesh input, the geometry's vertex count, normal count,
  and triangle count match the input arrays (so a malformed array
  length surfaces).

OBJ pipeline remains untested; backfilling tests for it is a separate
follow-up.

---

## Slice 3+ candidates (not scheduled)

Per `ROADMAP.md` and `design/handoff/editorPrototype/FEATURE_AUDIT.md`
§5b, the next in-stack writers in priority order:

1. **glTF / GLB** — Three ships `GLTFExporter` in
   `three/examples/jsm/exporters`. Likely the easiest follow-up.
2. **STL** — Three ships `STLExporter`. Tiny, deterministic, mostly for
   3D printing.
3. **PNG** — `renderer.domElement.toDataURL()` at custom resolution.
   Adds the centre preview canvas back since "current 3D view" needs to
   be picked.
4. **SVG / PDF** — needs the 2D Plan workspace (separate Phase 4+
   candidate).
5. **DXF** — `dxf-writer` or similar JS library, scoped to plan view.

Out-of-stack (skipped indefinitely): FBX, IFC, DWG, native SKP — see
`FEATURE_AUDIT.md` §5b for the per-format reasoning.
