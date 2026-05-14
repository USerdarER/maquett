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
// - `sun`         : { az, el }. Replaces today's `lightAngle`/`lightElevation`
//                   scalars without changing the numerics.
// - `siteRequest` : counter prop bumped by the brand button; flows into
//                   Workspace3D so an effect can clear the active tool.
// - import flow   : showMapPicker, importError — global overlays, sibling of
//                   the workspace column.

import { useState, useCallback } from "react";
import { EditStateProvider, useEditState } from "./editing/useEditState";
import { useKeybindings } from "./editing/keybindings";
import { useUndoRedoHotkeys } from "./editing/undoRedoHotkeys";
import { TopChrome } from "./ui/shell/TopChrome";
import { StatusBar } from "./ui/shell/StatusBar";
import type { WorkspaceTab } from "./ui/shell/workspaceTab";
import { Workspace3D } from "./ui/workspaces/Workspace3D";
import { Workspace2D } from "./ui/workspaces/Workspace2D";
import { WorkspaceExport } from "./ui/workspaces/WorkspaceExport";
import type { VisState, SunState } from "./ui/panels/DefaultPanel";
import type { ImportStep } from "./geo/importOrchestrator";
import { DEFAULT_DETAIL_FLAGS, ImportError } from "./geo/types";
import type { BBox, DetailFlags, GenerationMode } from "./geo/types";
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
  // Keybindings are scoped to the editor only — D / M / Esc / Delete should
  // never fire while the user is on the landing screen, since the reducer
  // would silently transition `mode` while no scene is mounted to react.
  useKeybindings(state, dispatch, state.importedScene !== null);
  // Cmd+Z / Cmd+Shift+Z / Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y. Same enabled gate
  // as useKeybindings so the shortcut is inert on the import-landing screen.
  useUndoRedoHotkeys(undo, redo, state.importedScene !== null);

  const [tab, setTab] = useState<WorkspaceTab>("3d");
  const [vis, setVis] = useState<VisState>(ALL_VISIBLE);
  const [sun, setSun] = useState<SunState>({ az: 45, el: 55 });
  const [siteRequest, setSiteRequest] = useState(0);
  const [showMapPicker, setShowMapPicker] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [importStep, setImportStep] = useState<ImportStep | null>(null);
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
    // (none currently — both MapPicker and ImportLanding pass three) still
    // type-check cleanly. Phase A: the orchestrator ignores `detail`; Phase
    // B will gate Overpass query segments + converters on each flag.
    async (bbox: BBox, mode: GenerationMode, detail: DetailFlags = DEFAULT_DETAIL_FLAGS) => {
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
        // typically already cached. See #33.
        const { importFromBbox } = await import("./geo/importOrchestrator");
        const scene = await importFromBbox(bbox, {
          onProgress: setImportStep,
          mode,
          detail,
        });
        dispatch({ type: "importScene", scene });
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
  return (
    <div className="flex h-screen w-full flex-col overflow-hidden bg-bg font-sans">
      {state.importedScene === null ? (
        <ImportLanding
          onConfirm={handleConfirmBbox}
          importError={importError}
          onDismissError={() => setImportError(null)}
          isImporting={state.isImporting}
        />
      ) : (
        <>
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
          {/*
            All three workspaces stay mounted; the inactive ones go to
            `display: none` so 3D's WebGL context (renderer, scene, camera,
            selection) survives a tab swap. The wrappers are the flex slots —
            each one is `flex flex-1 min-h-0` when active so the workspace's
            own `flex-1` root fills the available height and its inner row
            layout (IconRail / viewport / panel) survives.
          */}
          <div className={tab === "3d" ? "flex flex-1 min-h-0" : "hidden"}>
            <Workspace3D
              vis={vis}
              setVis={setVis}
              sun={sun}
              setSun={setSun}
              siteRequest={siteRequest}
              onSceneReady={setSceneExportHandle}
              onTerrainPhase={setTerrainPhase}
            />
          </div>
          <div className={tab === "2d" ? "flex flex-1 min-h-0" : "hidden"}>
            <Workspace2D />
          </div>
          <div className={tab === "export" ? "flex flex-1 min-h-0" : "hidden"}>
            <WorkspaceExport sceneExportHandle={sceneExportHandle} />
          </div>
          <StatusBar tab={tab} />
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
