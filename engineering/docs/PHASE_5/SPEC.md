# Phase 5 — Import-first entry

**Status:** in progress (started 2026-05-02).

**Issue:** [#107](https://github.com/USerdarER/maquett/issues/107)

**Decision:** ADR-025.

## Goal

Replace the procedural-mode cold-start with the existing map-import flow, so the user's first action in Maquett is to pick a real-world location.

## Behaviour

1. **Cold start.** App boots to a full-screen `MapPicker`. No editor chrome, no procedural model, no seed buildings.
2. **Import success.** The editor renders with the imported terrain + buildings + roads + landscape. The chrome (TopChrome + Workspace3D + StatusBar) appears for the first time.
3. **In-flight import on landing.** While `state.isImporting` is true the picker stays mounted; the Import button is disabled and labelled `IMPORTING…` so the user has visible progress feedback (TopChrome's progress label is unreachable on the landing — the chrome is not mounted yet).
4. **Re-import (from editor).** TopChrome's `IMPORT` button still opens `MapPicker` as a modal overlay. Cancel returns to the editor with the existing scene intact. Confirm replaces the scene. The modal closes immediately on confirm, so its Import button does not need an `IMPORTING…` state — TopChrome's progress label takes over once the modal is gone.
5. **No "back to landing".** Out of scope for Phase 5. Once the user has imported, the landing is unreachable until the page reloads.

## UI changes

- New `src/ui/ImportLanding.tsx` — wraps `MapPicker` full-screen with no Cancel button, surfaces the import-error banner above the picker, threads `isImporting` through.
- `MapPicker.onCancel` becomes optional. The Cancel button only renders when `onCancel` is provided.
- `MapPicker.isImporting` is a new optional prop. When `true`, the Import button is disabled and shows `IMPORTING…`.
- `useKeybindings` accepts an `enabled: boolean` parameter and is gated on `state.importedScene !== null`. Esc / Delete / D / M no longer fire while the user is on the landing screen.
- The `NO BUILDINGS` overlay in `TopoModel` is gated on `state.importedScene !== null` to avoid flashing during the brief mount window.
- The `!ready` loading overlay text is renamed `LOADING SCENE...`.
- `ImportedScene.bbox` becomes required (was optional for the procedural-mode case, now unreachable).

## Code cleanup (made dead by this change)

- `seedBuildings()` and `SEED_FOOTPRINTS` in `src/scene/buildings.ts` — deleted.
- `generateRoadPaths()` and `PROCEDURAL_ROAD_WIDTH` in `src/scene/roads.ts` — deleted. `buildRoadGroup` falls back to `[]` when no paths supplied. `widthFor(undefined)` falls back to `DEFAULT_ROAD_WIDTH`.
- Procedural `buildTerrainMesh` / `buildContourGroup` / `buildRoadGroup` calls in `TopoModel.tsx` mount effect — deleted. The imported-scene effect handles initial geometry creation; its dispose logic was already null-safe.
- `PROCEDURAL_BBOX_LABEL` / `PROCEDURAL_SIDE_M` / `SEED_ROAD_COUNT` in `StatusBar.tsx` and `PROCEDURAL_SIDE_M` / `SEED_ROAD_COUNT` / `"PROCEDURAL"` fallback in `DefaultPanel.tsx` — deleted. Both components null-guard `state.importedScene` and return `null` if it ever happens to be missing (unreachable post-Phase-5 by the App.tsx gate).
- `MapPicker` switched from `lazy` to eager import. `lazy` and `Suspense` no longer used in `App.tsx`.

## Out of scope

- Persistence (page refresh returns to landing).
- Image upload → terrain generation (Phase 4+ candidate, sibling of map-selection).
- "Use sample location" preset on the landing.
- "Reset to landing" affordance from the editor.
- Re-import-modal `isImporting` state (closes on confirm, so unnecessary).

## Verification

1. `npm run type-check`, `npm run lint`, `npm run test`, `npm run build` all clean.
2. `npm run dev`: cold load shows `MapPicker` full-screen with no Cancel button, no editor chrome behind it.
3. Search "Sultanahmet, Istanbul" → confirm bbox → click Import. Import button reads `IMPORTING…` while the pipeline runs. After ~5 s the editor renders with the imported scene.
4. After import: TopChrome `IMPORT` button opens modal MapPicker over the editor. Cancel returns. Confirm closes the modal and replaces the scene.
5. Browser refresh returns to landing.
