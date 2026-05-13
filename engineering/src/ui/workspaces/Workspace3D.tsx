// Workspace3D — composes IconRail + TopoModel + ViewportControls + ContextHint
// + the right-panel router (Default → Selection → Tool, with Help winning).
//
// Phase 3 cutover composition (SPEC §Step 11). The old shell (Toolbar +
// SceneControls + DrawHint/MeasureHint inside TopoModel) is replaced by
// App.tsx's new TopChrome + this workspace + StatusBar wrapper. This file
// going live is the FIRST user-visible UI change since Step 0.
//
// Visual reference: design/handoff/editorPrototype/project/src/workspace-3d.jsx.
//
// Mounted/unmounted by App.tsx as a function of `tab === "3d"`. On tab swap
// 3D → 2D → 3D, this component fully unmounts and remounts; tool state
// resets, but selection (reducer-owned in useEditState) survives. The
// per-workspace tool ownership is per SPEC §Step 4.
//
// `siteRequest` is a counter prop bumped by the brand button in App.tsx;
// each bump triggers an effect that clears the active tool. The initial
// mount (siteRequest === 0) is guarded so first paint doesn't spuriously
// clear.

import { useCallback, useEffect, useState } from "react";
import { useEditState } from "../../editing/useEditState";
import { useToolHotkeys } from "../../editing/toolHotkeys";
import { TopoModel, type WorkspaceCameraHandle } from "../../scene/TopoModel";
import type { TerrainBuildPhase } from "../../scene/terrainMesh";
import type { SceneExportHandle } from "../../export/types";
import { IconRail } from "../shell/IconRail";
import {
  ViewportControls,
  type Projection,
  type ViewPreset,
} from "../shell/ViewportControls";
import { ContextHint } from "../shell/ContextHint";
import {
  DefaultPanel,
  type LockState,
  type SunState,
  type VisState,
} from "../panels/DefaultPanel";
import { SelectionPanel } from "../panels/SelectionPanel";
import { ToolPanel } from "../panels/ToolPanel";
import { applyToolTransition, type ActiveTool } from "../toolMode";
import { INITIAL_SECTION, type SectionState } from "../../scene/sectionPlane";

type Props = {
  vis: VisState;
  setVis: (next: VisState) => void;
  sun: SunState;
  setSun: (next: SunState) => void;
  /**
   * Counter prop bumped by App.tsx's brand button. Each increment clears the
   * active tool; the deselect happens at App level (where dispatch is in
   * scope). Initial mount value is 0 — guarded inside the effect.
   */
  siteRequest: number;
  /**
   * Forwarded to TopoModel — App.tsx mirrors the published handle so
   * WorkspaceExport can call it from the Export tab. Workspace3D itself
   * doesn't consume the handle, just routes it.
   */
  onSceneReady?: (handle: SceneExportHandle | null) => void;
  /**
   * Forwarded to TopoModel — App.tsx owns the worker phase state for the
   * import banner sub-label (ADR-035). Workspace3D just routes it.
   */
  onTerrainPhase?: (phase: TerrainBuildPhase | null) => void;
};

const INITIAL_LOCKED: LockState = {
  buildings: false,
  walls: false,
  roads: false,
  plazas: false,
  terrain: false,
  contours: false,
  trees: false,
  parks: false,
  water: false,
};

export function Workspace3D({ vis, setVis, sun, setSun, siteRequest, onSceneReady, onTerrainPhase }: Props) {
  const { state, dispatch } = useEditState();
  const [tool, setTool] = useState<ActiveTool>(null);
  const [locked, setLocked] = useState<LockState>(INITIAL_LOCKED);
  const [controls, setControls] = useState<WorkspaceCameraHandle | null>(null);
  const [projection, setProjection] = useState<Projection>("persp");
  const [activeView, setActiveView] = useState<ViewPreset | null>(null);
  // Section parameters persist across tool toggles — re-activating Section
  // restores the last cut. Only the prop passed to TopoModel is gated on
  // tool === "section", so clipping disappears when the tool deactivates.
  const [section, setSection] = useState<SectionState>(INITIAL_SECTION);

  // Brand-button reset (SPEC §Step 2): App.tsx bumps `siteRequest` on the
  // brand-button click; this effect observes the bump and clears local tool
  // state. The initial mount (siteRequest === 0) is guarded so first paint
  // doesn't spuriously clear. setState-in-effect is the intended pattern
  // here — tool state lives inside Workspace3D per SPEC §Step 4 and can't
  // be reached imperatively from App. The siteRequest counter only changes
  // on user action, so no render cascade beyond the intended one.
  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    if (siteRequest > 0) {
      setTool(null);
      setActiveView(null);
    }
  }, [siteRequest]);
  /* eslint-enable react-hooks/set-state-in-effect */

  const onPickTool = useCallback(
    (next: ActiveTool) => {
      const actual = next === tool ? null : next;
      applyToolTransition(actual, tool, state.selectedId, dispatch);
      setTool(actual);
    },
    [tool, state.selectedId, dispatch],
  );

  useToolHotkeys(onPickTool);

  const onSetProjection = (kind: Projection) => {
    if (!controls) return;
    controls.setProjection(kind);
    setProjection(kind);
  };
  const onView = (view: ViewPreset) => {
    if (!controls) return;
    controls.animateToView(view);
    setActiveView(view);
  };
  const onFrameAll = () => {
    if (!controls) return;
    controls.frameAll();
  };

  // Right-panel routing: help → tool → selection → default. Help is split
  // out of the `tool != null` branch to make precedence explicit (Help wins
  // over Selection per SPEC §Step 4 adapter rule). `key={state.selectedId}`
  // re-mounts SelectionPanel on selection change so its stub useState resets
  // (Step 7 contract).
  //
  // Select is the one tool that doesn't have its own ToolPanel — it exists
  // to *produce* selections that drive SelectionPanel/DefaultPanel, so it
  // falls through to the selection/default branches.
  const panel =
    tool === "help" ? (
      <ToolPanel tool="help" />
    ) : tool != null && tool !== "select" ? (
      <ToolPanel tool={tool} section={section} setSection={setSection} />
    ) : state.selectedId != null ? (
      <SelectionPanel key={state.selectedId} id={state.selectedId} />
    ) : (
      <DefaultPanel
        vis={vis}
        setVis={setVis}
        locked={locked}
        setLocked={setLocked}
        sun={sun}
        setSun={setSun}
      />
    );

  return (
    <div className="flex flex-1 overflow-hidden">
      <IconRail tool={tool} onPick={onPickTool} />
      <div className="relative flex-1">
        <TopoModel
          showBuildings={vis.buildings}
          showWalls={vis.walls}
          showRoads={vis.roads}
          showPlazas={vis.plazas}
          showContours={vis.contours}
          showTerrain={vis.terrain}
          showTrees={vis.trees}
          showParks={vis.parks}
          showWater={vis.water}
          lightAngle={sun.az}
          lightElevation={sun.el}
          section={tool === "section" ? section : null}
          onControlsReady={setControls}
          onSceneReady={onSceneReady}
          onTerrainPhase={onTerrainPhase}
        />
        <ViewportControls
          projection={projection}
          setProjection={onSetProjection}
          activeView={activeView}
          onView={onView}
          onFrameAll={onFrameAll}
        />
        <ContextHint tool={tool} selectedId={state.selectedId} />
      </div>
      {panel}
    </div>
  );
}
