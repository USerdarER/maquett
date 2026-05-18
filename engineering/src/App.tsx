// Phase 3 cutover landed at Step 11; the old shell (Toolbar + SceneControls
// + DrawHint/MeasureHint inside TopoModel) is replaced by TopChrome + active
// workspace + StatusBar. The four orphaned UI files are deleted in Step 12.
//
// State that lives at this level (per SPEC §Step 11):
// - `tab`         : active workspace. All three workspaces stay mounted;
//                   inactive ones are toggled via `display: none` so 3D's
//                   WebGL context, camera, and selection survive tab swaps.
// - `vis`         : 7-key Record<LayerId, boolean>. Every key reaches
//                   TopoModel — Buildings/Roads/Contours/Terrain/Trees/
//                   Parks/Water all bind to scene groups.
// - `sun`         : { timeOfDay, dayOfYear }. The SunControls bars edit
//                   this; Workspace3D derives (az, el) from it + the
//                   imported site's centre lat/lng before forwarding to
//                   TopoModel. See scene/sunPosition.ts.
// - `siteRequest` : counter prop bumped by the brand button; flows into
//                   Workspace3D so an effect can clear the active tool.
// - import flow   : showMapPicker, importError — global overlays, sibling of
//                   the workspace column.

import { useState, useCallback } from "react";
import { EditStateProvider, useEditState } from "./editing/useEditState";
import { useKeybindings } from "./editing/keybindings";
import { useUndoRedoHotkeys } from "./editing/undoRedoHotkeys";
import { usePreviewKeybindings } from "./editing/previewKeybindings";
import { TopChrome } from "./ui/shell/TopChrome";
import { StatusBar } from "./ui/shell/StatusBar";
import type { WorkspaceTab } from "./ui/shell/workspaceTab";
import { Workspace3D } from "./ui/workspaces/Workspace3D";
import { Workspace2D } from "./ui/workspaces/Workspace2D";
import { WorkspaceExport } from "./ui/workspaces/WorkspaceExport";
import type { VisState } from "./ui/panels/DefaultPanel";
import { DEFAULT_SUN_INPUT, type SunInput } from "./scene/sunPosition";
import type { ImportStep } from "./geo/importOrchestrator";
import {
  DEFAULT_BUILDING_PROVIDER,
  DEFAULT_DETAIL_FLAGS,
  DEFAULT_ELEVATION_PROVIDER,
  ImportError,
} from "./geo/types";
import type {
  BBox,
  BuildingProvider,
  DetailFlags,
  ElevationProvider,
  GenerationMode,
} from "./geo/types";
import type { SceneExportHandle } from "./export/types";
import type { TerrainBuildPhase } from "./scene/terrainMesh";
// MapPicker is now the cold-start landing — eager-imported so the first
// paint shows the picker immediately, not a Suspense fallback. Phase 5
// (import-first entry, ADR-025) supersedes the lazy-load logic from #65.
import { MapPicker } from "./ui/import/MapPicker";
import { ImportLanding } from "./ui/import/ImportLanding";

const ALL_VISIBLE: VisState = {
  buildings: true,
  walls: true,
  roads: true,
  plazas: true,
  terrain: true,
  contours: true,
  trees: true,
  parks: true,
  water: true,
};

function AppShell() {
  const { state, dispatch, undo, redo, canUndo, canRedo } = useEditState();

  const [tab, setTab] = useState<WorkspaceTab>("3d");
  const [vis, setVis] = useState<VisState>(ALL_VISIBLE);
  const [sun, setSun] = useState<SunInput>(DEFAULT_SUN_INPUT);
  const [siteRequest, setSiteRequest] = useState(0);
  // Preview mode slides all editor chrome (TopChrome / IconRail / panel /
  // StatusBar) off-screen and fades the ViewportControls + ContextHint.
  // The canvas itself spans the full AppShell at all times, so toggling
  // preview never resizes it — the chrome just translates off, exposing
  // canvas underneath. Toggled by the P key or the viewport button; Esc
  // exits.
  const [previewMode, setPreviewMode] = useState(false);
  const [showMapPicker, setShowMapPicker] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [importStep, setImportStep] = useState<ImportStep | null>(null);
  // Keybindings are scoped to the editor only — D / M / Esc / Delete should
  // never fire while the user is on the landing screen, since the reducer
  // would silently transition `mode` while no scene is mounted to react.
  // useKeybindings receives previewMode so it can yield Esc to the preview
  // hook when preview is on (otherwise both window listeners would race).
  useKeybindings(state, dispatch, state.importedScene !== null, previewMode);
  // Cmd+Z / Cmd+Shift+Z / Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y. Same enabled gate
  // as useKeybindings so the shortcut is inert on the import-landing screen.
  useUndoRedoHotkeys(undo, redo, state.importedScene !== null);
  // P toggles preview; Esc exits while preview is on.
  usePreviewKeybindings(previewMode, setPreviewMode, state.importedScene !== null);
  const togglePreview = useCallback(() => setPreviewMode((p) => !p), []);
  // Worker-phase sub-progress for the terrain CDT (ADR-035). Set from
  // TopoModel via the onTerrainPhase prop chain, read by TopChrome to
  // compose `ASSEMBLY · TRIANGULATING…`-style sub-labels. Lives in App
  // because the worker progress fires after `state.isImporting` flips
  // false (importScene reducer) — the orchestrator-level `importStep` is
  // already null by the time the worker starts.
  const [terrainPhase, setTerrainPhase] = useState<TerrainBuildPhase | null>(null);
  // TopoModel publishes this handle once its scene refs are populated; we
  // mirror it here so WorkspaceExport (a sibling of Workspace3D) can call
  // exportToObj. Same callback shape as TopoModel's onControlsReady.
  const [sceneExportHandle, setSceneExportHandle] =
    useState<SceneExportHandle | null>(null);

  const handleOpenMapPicker = useCallback(() => {
    setImportError(null);
    setShowMapPicker(true);
  }, []);

  const handleCancelMapPicker = useCallback(() => {
    setShowMapPicker(false);
  }, []);

  const handleConfirmBbox = useCallback(
    // `detail` defaults to `DEFAULT_DETAIL_FLAGS` so legacy two-arg callers
    // (none currently — both MapPicker and ImportLanding pass four) still
    // type-check cleanly. `elevationProvider` defaults to
    // `DEFAULT_ELEVATION_PROVIDER` for the same reason (issue #189).
    async (
      bbox: BBox,
      mode: GenerationMode,
      detail: DetailFlags = DEFAULT_DETAIL_FLAGS,
      elevationProvider: ElevationProvider = DEFAULT_ELEVATION_PROVIDER,
      buildingProvider: BuildingProvider = DEFAULT_BUILDING_PROVIDER,
    ) => {
      setShowMapPicker(false);
      setImportError(null);
      setImportStep(null);
      setTerrainPhase(null);
      dispatch({ type: "startImport" });
      try {
        // Lazy-load the geo-fetch chain (orchestrator + osm + elevation +
        // coordinate convert) on first import so it stays out of the cold
        // bundle. The chunk downloads in parallel with whatever the user
        // does on the map picker, so by the time they confirm a bbox it's
        // typically already cached. See #33. The reverse-geocoder rides the
        // same lazy boundary.
        const [{ importFromBbox }, { reverseGeocodeNameViaApi }] = await Promise.all([
          import("./geo/importOrchestrator"),
          import("./geo/apiClient"),
        ]);
        // Best-effort site name — kicked off before the import await so the
        // Nominatim round-trip overlaps the OSM/elevation fetches instead of
        // adding wall-clock. Never blocks or fails the import.
        const namePromise = reverseGeocodeNameViaApi(bbox).catch(() => undefined);
        const scene = await importFromBbox(bbox, {
          onProgress: setImportStep,
          mode,
          detail,
          elevationProvider,
          buildingProvider,
        });
        const name = await namePromise;
        dispatch({ type: "importScene", scene: { ...scene, name } });
      } catch (err) {
        dispatch({ type: "cancelImport" });
        setImportError(
          err instanceof ImportError
            ? err.message
            : "An unexpected error occurred during import.",
        );
      } finally {
        setImportStep(null);
      }
    },
    [dispatch],
  );

  // Brand button: switch to 3D, deselect, bump siteRequest. Workspace3D
  // listens to the counter and clears its active tool.
  const handleShowSite = useCallback(() => {
    setTab("3d");
    setSiteRequest((c) => c + 1);
    dispatch({ type: "deselect" });
  }, [dispatch]);

  // Phase 5 (ADR-025): app boots to the landing when no scene is imported.
  // Editor chrome (TopChrome / Workspaces / StatusBar) only mounts once
  // `state.importedScene` is non-null. Re-import from the editor still goes
  // through the modal MapPicker overlay path (`showMapPicker`) below.
  //
  // Preview-mode layout (revision 3): the workspace fills the entire AppShell
  // (`absolute inset-0`) so the 3D canvas is always full-screen — it never
  // resizes when preview toggles. TopChrome / StatusBar (here) plus IconRail /
  // right panel (in Workspace3D) are absolute overlays on top of the canvas.
  // Preview mode just slides those overlays off via `transition-transform`;
  // the canvas underneath stays at the same size, so there's no flicker.
  // Earlier revisions collapsed flex slots to free space, which made the
  // canvas grow mid-animation and produced a visible re-render hitch.
  return (
    <div className="relative h-screen w-full overflow-hidden bg-bg font-sans">
      {state.importedScene === null ? (
        <ImportLanding
          onConfirm={handleConfirmBbox}
          importError={importError}
          onDismissError={() => setImportError(null)}
          isImporting={state.isImporting}
        />
      ) : (
        <>
          {/*
            All three workspaces stay mounted; the inactive ones go to
            `display: none` so 3D's WebGL context (renderer, scene, camera,
            selection) survives a tab swap. Each wrapper is `absolute inset-0`
            when active so the workspace fills the AppShell — the chrome
            overlays below sit on top of it. The 2D / Export wrappers also
            add `flex` so Workspace2D / WorkspaceExport's `flex-1` roots
            still grow to fill (Workspace3D's root uses `h-full w-full`
            directly, so its wrapper just needs the absolute sizing).
          */}
          <div className={tab === "3d" ? "absolute inset-0" : "hidden"}>
            <Workspace3D
              vis={vis}
              setVis={setVis}
              sun={sun}
              setSun={setSun}
              siteRequest={siteRequest}
              previewMode={previewMode}
              onTogglePreview={togglePreview}
              onSceneReady={setSceneExportHandle}
              onTerrainPhase={setTerrainPhase}
            />
          </div>
          <div className={tab === "2d" ? "absolute inset-0 flex" : "hidden"}>
            <Workspace2D />
          </div>
          <div className={tab === "export" ? "absolute inset-0 flex" : "hidden"}>
            <WorkspaceExport sceneExportHandle={sceneExportHandle} />
          </div>
          {/*
            TopChrome: absolute overlay pinned to the top, on top of the
            canvas. Slides up off-screen in preview mode via transform. No
            need to animate height anymore — the canvas underneath is
            independent, so freeing flex space is unnecessary.
            The translate is applied via inline `style.transform` rather
            than Tailwind's `-translate-y-full` because Tailwind v4 writes
            translate through the individual `translate` CSS property with
            a `var(--tw-translate-y)` indirection that doesn't transition
            reliably under `transition-transform`. Using the legacy
            `transform` property avoids the var indirection and the
            transition lands at the intended value.

            Dimensions (`--chrome-top`) and duration come from CSS vars
            declared in index.css — single source of truth per ADR-046.
            `aria-hidden` + `inert` remove the slid-off chrome from the
            accessibility tree and the tab order while preview is on, so
            keyboard / screen-reader users can't focus invisible buttons.
          */}
          <div
            className={`absolute top-0 left-0 right-0 z-10 h-[var(--chrome-top)] transition-transform duration-[var(--chrome-slide-duration)] ease-[cubic-bezier(0.4,0,0.2,1)] ${
              previewMode ? "pointer-events-none" : ""
            }`}
            style={{ transform: previewMode ? "translateY(-100%)" : "translateY(0)" }}
            aria-hidden={previewMode}
            inert={previewMode}
          >
            <TopChrome
              tab={tab}
              setTab={setTab}
              projectName="Untitled Project"
              isImporting={state.isImporting}
              importStep={importStep}
              terrainPhase={terrainPhase}
              onShowSite={handleShowSite}
              onImport={handleOpenMapPicker}
              onUndo={undo}
              onRedo={redo}
              canUndo={canUndo}
              canRedo={canRedo}
            />
          </div>
          {/* StatusBar: mirror of the TopChrome overlay pattern, pinned to
              the bottom and sliding down in preview mode. Same inline-style
              workaround as TopChrome for the Tailwind v4 translate
              transition quirk (see TopChrome wrapper above). Same a11y
              treatment (aria-hidden + inert) when slid off-screen. */}
          <div
            className={`absolute bottom-0 left-0 right-0 z-10 h-[var(--chrome-bottom)] transition-transform duration-[var(--chrome-slide-duration)] ease-[cubic-bezier(0.4,0,0.2,1)] ${
              previewMode ? "pointer-events-none" : ""
            }`}
            style={{ transform: previewMode ? "translateY(100%)" : "translateY(0)" }}
            aria-hidden={previewMode}
            inert={previewMode}
          >
            <StatusBar tab={tab} />
          </div>
          {importError && (
            <div className="fixed top-16 left-1/2 z-50 max-w-xs -translate-x-1/2 rounded-md border border-warm bg-panel px-4 py-2 text-center font-mono text-[10px] text-warm">
              {importError}
              <button
                type="button"
                onClick={() => setImportError(null)}
                className="ml-3 cursor-pointer text-dim hover:text-hi"
              >
                ✕
              </button>
            </div>
          )}
          {showMapPicker && (
            <MapPicker onConfirm={handleConfirmBbox} onCancel={handleCancelMapPicker} />
          )}
        </>
      )}
    </div>
  );
}

export default function App() {
  return (
    <EditStateProvider>
      <AppShell />
    </EditStateProvider>
  );
}
