# Phase 3 Cleanup — Remove no-op stubs + delete the design/ folder

**Status:** ready.
**Decision record:** ADR-053 in `engineering/DECISIONS.md` (reverses ADR-019's stub strategy).

---

## Goal

ADR-019 deliberately shipped the Phase 3 editor shell with controls for unbuilt features rendered as visible-but-inert placeholders ("render but no-op"), so the production shell could be inspected before the heavy editing subsystems were built. That goal is met. The placeholders now create confusion — controls that look live but do nothing — and clutter the code. This cleanup removes every non-functional element and deletes the `design/handoff/editorPrototype/` hand-off folder (reference-only; preserved in git history).

---

## Keep vs remove

**Kept (verified functional):** Select / Draw / Measure / Section rail tools; Help (static cheat-sheet) + Settings (dark/light only); TopChrome brand / Undo / Redo / Import; SunControls (time + season) + the nine layer eye-toggles; Selection name / Floors / Height / stats / Close / Delete; Section axis / Position / Angle / Hide-back-half; ViewportControls, StatusBar, ContextHint. Static KeybindingCards (real shortcuts) stay.

**Removed:**
- Six dead rail tools + panels: Extrude, Reshape, Roof, Paint, Terrain, Annotate.
- 2D Plan placeholder workspace + its tab.
- Embedded no-op controls: Selection roof/material/façade/duplicate; Draw floor-height/footprint/constraints; Measure mode/units/precision/behaviour; all Preferences except dark/light; per-layer lock toggles; ground-grid + shadows env toggles; "add layer" button; project-menu button; "SAVED 2m ago" label; Section "show cut hatch" toggle.
- Dead code that falls out: `SectionState.showHatch`; CSS tokens `--color-stroke-soft`, `--color-danger`; ~13 unused icons.

**Out of scope:** the `~/Downloads/design_handoff_time_season_sliders` external references in `SunControls.tsx` / `icons/index.tsx` point at an external path, not the deleted `design/` — reworded for cleanliness only, not load-bearing.

---

## Steps

0. **Spec + ADR** — this file; ADR-053 + ADR-019 superseded banner.
1. **Delete dead files** — 6 tool panels + Workspace2D.tsx.
2. **Prune type/router/registry + 2D** — `toolMode.ts`, `ToolPanel`, `IconRail` (+ dividers), `ContextHint`, `HelpPanel`; remove 2D from `TopChrome` / `workspaceTab.ts` / `StatusBar` / `App.tsx`.
3. **Strip embedded no-op controls** — `DefaultPanel` (locks/env/add-layer), `TabbedRightPanel` + `Workspace3D` (lock state), `SelectionPanel`, `DrawPanel`, `MeasurePanel`, `SettingsPanel`, `SectionPanel` + `sectionPlane.ts`, `TopChrome` (project menu + autosave + `projectName`).
4. **Dead icons + tokens** — grep-confirm and remove from `icons/index.tsx` + `index.css`.
5. **Scrub design/ comments** — remove `// Visual reference: design/…` lines across `engineering/src`.
6. **Delete design/ + docs** — remove the folder; update ROADMAP / CLAUDE.md / PHASE_4 SPEC; superseded banners on historical docs.

---

## Verification

From `engineering/`: `npm run type-check`, `npm run lint`, `npm run build`, `npm run test` all clean with no test edits. Greps empty: `design/` in `engineering/src`, `LockState|setLocked|showHatch`, `Workspace2D|"2d"`, each deleted icon, `ls design`. Dev smoke test: rail shows Select/Draw/Measure/Section only; chrome shows 3D + Export only (no project menu, no autosave); Select→building shows name/floors/height/stats + lone Delete; Draw places a rectangle; Measure two points populates "Last reading"; Section clips; Site tab Sun + 9 eye toggles work; Settings flips dark↔light; Export + undo/redo work.
