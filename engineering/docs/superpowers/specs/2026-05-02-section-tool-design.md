# Section Cut Tool — Design Spec

**Date:** 2026-05-02
**Status:** Shipped 2026-05-02 (issue [#104](https://github.com/USerdarER/maquett/issues/104), merged to `main`). Current behaviour accepted as final for now — no further polish planned.

**Framing:** Built primarily as a **developer aid** — gives anyone working on the codebase an in-app way to inspect the interior of the model (terrain block, building extrusions, the relationship between roads / parks / water and the ground) without firing up an external mesh viewer. The student-facing presentation use case (slice a site for a crit) is a secondary benefit. This framing is what justifies leaving the v2 polish (stencil-cap hatch, bbox-scaled slider range, hotkey, multi-plane) deferred indefinitely.

---

## Problem

Phase 3 shipped a fully-rendered but no-op `SectionPanel` and a "Section cut" entry on the icon rail (kbd "S", `<Icons.Section/>`). Developers working on import / lighting / material code lacked any in-app way to verify what was happening inside the geometry — every "is the terrain block actually solid?", "does the building extrude all the way down?", "does the water carve through?" question required either a Blender round-trip or trusting the visible silhouette. Wiring the existing stub to real `renderer.clippingPlanes` made all of those questions answerable in a single drag.

---

## Solution

A single shared `THREE.Plane` lives in a `useRef` inside `TopoModel`. When the section tool is active, the renderer's `clippingPlanes` array points at it; sliders mutate the plane in place per frame. When the tool deactivates, the array is reset to `[]` and the model becomes whole again.

When **Hide back half** is off, the renderer-level clipping is disabled and a translucent ghost plane mesh is positioned and rotated to coincide with where the cut would land — the user can preview the plane without losing geometry.

---

## Data model

```ts
// src/ui/sectionState.ts
export type SectionAxis = "x" | "y" | "z";
export type SectionState = {
  axis: SectionAxis;
  position: number;   // metres along the chosen axis (0..100 in v1)
  angle: number;      // degrees (-45..+45)
  showHatch: boolean; // wired but cap rendering deferred to v2
  hideBack: boolean;  // when false → preview-only mode (ghost plane)
};
export const INITIAL_SECTION: SectionState = {
  axis: "x", position: 42, angle: 0, showHatch: true, hideBack: true,
};
```

State lives in `Workspace3D` next to `vis` / `sun`, **not** in `useEditState`. Section is non-modal scene-appearance state — the user can still orbit, pan, and select buildings while a cut is active. See ADR-024 for the full rationale.

---

## Plane math

Three.js convention: `+Y` up, `XZ` horizontal. The `THREE.Plane(normal, constant)` plane equation is `normal·p + constant = 0`; clipping discards points where `normal·p + constant < 0`.

| Axis | Normal at angle 0 | Tilt around | Constant |
|---|---|---|---|
| `"x"` | `(cosθ, 0, sinθ)` | Y (vertical) | `-position` |
| `"y"` | `(0, cosθ, sinθ)` | X | `-position` |
| `"z"` | `(sinθ, 0, cosθ)` | Y | `-position` |

Setting `constant = -position` keeps the front half (everything with `axis · p < position`) and clips the back, matching the user-facing "Hide back half" mental model. `buildSectionPlane(state, target)` mutates the caller-owned plane in place — no allocation per slider tick.

---

## Why global `renderer.clippingPlanes`

Three.js applies the renderer-level array to every built-in material (MeshStandardMaterial, LineBasicMaterial, MeshBasicMaterial, instanced material on `THREE.InstancedMesh`) without per-material opt-in. The `Material.clipping` boolean is a `ShaderMaterial` concept — confirmed in r184 source: `Material.js` initialises `clipShadows`, `clippingPlanes`, `clipIntersection` but **not** `clipping`. The boolean only appears on `ShaderMaterial`, where it controls whether the user's shader receives the `clippingPlanes` uniform.

This means buildings, terrain, contour lines, roads, parks, water polygons, and tree instances all clip with **zero scene-module changes**. The implementation is contained in `sectionState.ts` (new) + `TopoModel.tsx` + the panel/ToolPanel/Workspace3D wiring.

## Why DoubleSide is the construction default

Every scene `MeshStandardMaterial` is created `side: DoubleSide` + `shadowSide: FrontSide`. With FrontSide (the Three.js default), a clipped solid shows nothing where the cut exposes the back-facing interior wall — the renderer culls back faces, leaving a hollow "hole" through the model. DoubleSide makes the cut surfaces render their interior wall in the same exterior material; the model reads as filled.

Crucially, DoubleSide is **visually identical to FrontSide for normal viewing**: the depth test discards the back face of any solid the camera sits outside of. There is no brightness change, no extra shadow contribution (because `shadowSide: FrontSide` keeps the shadow map identical), no perf hit beyond the cut-pixel fragment cost. The change is invisible until the user activates a section.

`shadowSide: FrontSide` is critical. Without it, Three.js defaults the shadow pass to `BackSide` for DoubleSide materials — the terrain block's underside becomes a shadow caster and self-shadows the entire scene below it.

This sidesteps two problems the earlier "runtime side flip" approach hit: (1) a perceptual brightness shift the moment the user activated section (cut suddenly exposing dim interior pixels that weren't visible before); (2) needing to re-apply the side after every building rebuild, because `materialCache` disposes cached materials when ref counts hit 0.

---

## Architecture

### New files

| File | Purpose |
|---|---|
| `src/ui/sectionState.ts` | `SectionState` type, `INITIAL_SECTION`, `buildSectionPlane(state, target)` — pure, no DOM, no React |

### Modified files

| File | What changed |
|---|---|
| `src/ui/panels/tools/SectionPanel.tsx` | Now controlled — accepts `{ section, setSection }` props; falls back to `INITIAL_SECTION` if rendered standalone |
| `src/ui/panels/ToolPanel.tsx` | Threads `section` + `setSection` through to `SectionPanel` |
| `src/ui/workspaces/Workspace3D.tsx` | Owns `useState<SectionState>(INITIAL_SECTION)`; passes `tool === "section" ? section : null` to `<TopoModel/>` |
| `src/scene/TopoModel.tsx` | New `section: SectionState \| null` prop, `sectionPlaneRef`, `sectionGhostRef`, and a section `useEffect` that wires the three states (null / hideBack / preview) |

---

## Ghost plane

`THREE.PlaneGeometry(1, 1)` → unit plane scaled per-update to `Math.max(width, height) * 2` along its X/Y, sized off `getTerrainBounds()` so it covers the active world (procedural 100×100 → 200; imported bbox → `2 × longest`). PlaneGeometry's natural normal is `+Z`; we rotate the mesh's quaternion via `setFromUnitVectors(GHOST_BASE_NORMAL, plane.normal)`. Position is set from `plane.coplanarPoint(ghost.position)`.

Material: `MeshBasicMaterial` with the warm UI accent (`#d4a574`), `transparent: true`, `opacity: 0.18`, `side: DoubleSide`, `depthWrite: false`. `renderOrder = 999` so the ghost draws on top of the otherwise-opaque scene without writing to the depth buffer (no flicker against terrain edges).

---

## State transitions

```
section === null              → renderer.clippingPlanes = [];  ghost.visible = false
section.hideBack === true     → buildPlane(); renderer.clippingPlanes = [plane];  ghost.visible = false
section.hideBack === false    → buildPlane(); renderer.clippingPlanes = [];       position+orient+show ghost
```

The plane is mutated in place across slider drags; the `clippingPlanes` array reference itself only flips when `hideBack` toggles or the tool deactivates. `WebGLClipping` re-projects the plane every frame, so mutation is picked up without forcing a program recompile.

---

## Verification

Manual walk in `npm run dev`:

1. Cold load → DefaultPanel.
2. Click **Section** on the rail → SectionPanel appears, X-axis cut at 42 m visible immediately.
3. Drag **Position** 0 → 100 — smooth sweep, no flicker.
4. Drag **Angle** −45 → +45 — plane tilts; rotation around Y for X/Z axes, around X for Y axis.
5. Click **Y-Axis** with a small position (~5 m) — horizontal floor-plan-style cut.
6. **Hide back half** off — model whole, translucent warm ghost appears at the cut location.
7. **Show cut hatch** — toggle has no current visual effect (UI placeholder for a future SketchUp-style flat cap). Cuts always show filled interior walls because every material is DoubleSide by default.
8. Switch to Draw / Measure → cut disappears. Switch back to Section → state preserved.
9. Brand-button reset → section deactivates, model whole.
10. Trigger an Import → section still works on imported scenes (slider clamped at 100 m for >100 m bboxes — known limitation).

Type-check + build + lint clean.

---

## Out of scope (deferred)

- **True architectural cap (SketchUp-style).** Cuts today show the back-facing interior wall in the same exterior material — readable but not the flat grey cap with diagonal hatch lines architects expect from a CAD section. A real cap is a flat lid mesh sitting on the section plane, computed per-solid from the cross-section polygon — that needs a half-edge mesh or a CSG library (`three-bvh-csg` etc.) to compute per-solid intersections. Adding the geometry tooling is a separate spike. As a side benefit, real caps export as 2D polylines (DXF/DWG section export, which architects actually use). The "Show cut hatch" toggle is held in the UI as a placeholder for this work.
- **Slider range scaling with bbox.** v1 uses fixed 0–100 m. v2 should derive the range from `getTerrainBounds()` along the chosen axis (and re-clamp `section.position` after import).
- **`S` keyboard shortcut.** Phase 3 left rail hotkeys display-only across the board; section follows that convention.
- **Multi-plane intersections, per-element clipping** ("buildings only"), animated reveal.
- **Default position derived from bbox centre** (rather than the panel's initial `42`).

See ADR-024 for the full alternatives analysis.
