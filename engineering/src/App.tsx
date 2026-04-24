import { useState } from "react";
import { EditStateProvider, useEditState } from "./editing/useEditState";
import { useKeybindings } from "./editing/keybindings";
import { TopoModel } from "./scene/TopoModel";
import { SceneControls } from "./ui/SceneControls";
import { Toolbar } from "./ui/Toolbar";
import { MapPickerModal } from "./ui/MapPickerModal";
import type { ImportResult } from "./import/useMapImport";

function AppShell() {
  const { state, dispatch } = useEditState();
  useKeybindings(state, dispatch);

  const [showBuildings, setShowBuildings] = useState(true);
  const [showRoads, setShowRoads] = useState(true);
  const [showContours, setShowContours] = useState(true);
  const [lightAngle, setLightAngle] = useState(45);
  const [lightElevation, setLightElevation] = useState(55);
  const [showMapPicker, setShowMapPicker] = useState(false);

  function handleImportComplete(result: ImportResult) {
    dispatch({
      type: "setImportedScene",
      terrain: result.terrain,
      roads: result.roads,
      buildings: result.buildings,
    });
    setShowMapPicker(false);
  }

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
        onOpenMapPicker={() => setShowMapPicker(true)}
        isImported={state.importedTerrain !== null}
        onClearImport={() => dispatch({ type: "clearImport" })}
      />
      <div className="flex-1 relative">
        <TopoModel
          showBuildings={showBuildings}
          showRoads={showRoads}
          showContours={showContours}
          lightAngle={lightAngle}
          lightElevation={lightElevation}
        />
        <Toolbar />
      </div>

      {showMapPicker && (
        <MapPickerModal
          onImportComplete={handleImportComplete}
          onClose={() => setShowMapPicker(false)}
        />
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
