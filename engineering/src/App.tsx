import { useState, useCallback } from "react";
import { EditStateProvider, useEditState } from "./editing/useEditState";
import { useKeybindings } from "./editing/keybindings";
import { TopoModel } from "./scene/TopoModel";
import { SceneControls } from "./ui/SceneControls";
import { Toolbar } from "./ui/Toolbar";
import { MapPicker } from "./ui/MapPicker";
import { importFromBbox } from "./geo/importOrchestrator";
import { ImportError } from "./geo/types";
import type { BBox } from "./geo/types";

function AppShell() {
  const { state, dispatch } = useEditState();
  useKeybindings(state, dispatch);

  const [showBuildings, setShowBuildings] = useState(true);
  const [showRoads, setShowRoads] = useState(true);
  const [showContours, setShowContours] = useState(true);
  const [lightAngle, setLightAngle] = useState(45);
  const [lightElevation, setLightElevation] = useState(55);
  const [showMapPicker, setShowMapPicker] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);

  const handleOpenMapPicker = useCallback(() => {
    setImportError(null);
    setShowMapPicker(true);
  }, []);

  const handleCancelMapPicker = useCallback(() => {
    setShowMapPicker(false);
  }, []);

  const handleConfirmBbox = useCallback(
    async (bbox: BBox) => {
      setShowMapPicker(false);
      setImportError(null);
      dispatch({ type: "startImport" });
      try {
        const scene = await importFromBbox(bbox);
        dispatch({ type: "importScene", scene });
      } catch (err) {
        dispatch({ type: "cancelImport" });
        if (err instanceof ImportError) {
          setImportError(err.message);
        } else {
          setImportError("An unexpected error occurred during import.");
        }
      }
    },
    [dispatch],
  );

  return (
    <div className="w-full h-screen bg-bg flex overflow-hidden font-sans">
      <SceneControls
        showBuildings={showBuildings}
        setShowBuildings={setShowBuildings}
        showRoads={showRoads}
        setShowRoads={setShowRoads}
        showContours={showContours}
        setShowContours={setShowContours}
        lightAngle={lightAngle}
        setLightAngle={setLightAngle}
        lightElevation={lightElevation}
        setLightElevation={setLightElevation}
        buildingCount={state.buildings.length}
      />
      <div className="flex-1 relative">
        <TopoModel
          showBuildings={showBuildings}
          showRoads={showRoads}
          showContours={showContours}
          lightAngle={lightAngle}
          lightElevation={lightElevation}
        />
        <Toolbar onImport={handleOpenMapPicker} isImporting={state.isImporting} />
        {importError && (
          <div className="absolute bottom-4 left-1/2 -translate-x-1/2 bg-panel border border-warm text-warm font-mono text-[10px] px-4 py-2 rounded-md max-w-xs text-center">
            {importError}
            <button
              onClick={() => setImportError(null)}
              className="ml-3 text-dim hover:text-hi cursor-pointer"
            >
              ✕
            </button>
          </div>
        )}
      </div>
      {showMapPicker && (
        <MapPicker onConfirm={handleConfirmBbox} onCancel={handleCancelMapPicker} />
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
