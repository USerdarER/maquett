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

import { useCallback, useEffect, useMemo, useState } from "react";
import { useEditState } from "../../editing/useEditState";
import { useToolHotkeys } from "../../editing/toolHotkeys";
import { TopoModel, type WorkspaceCameraHandle } from "../../scene/TopoModel";
import type { TerrainBuildPhase } from "../../scene/terrainMesh";
import type { SceneExportHandle } from "../../export/types";
import { computeSunPosition, type SunInput } from "../../scene/sunPosition";
import { IconRail } from "../shell/IconRail";
import {
  ViewportControls,
  type Projection,
  type ViewPreset,
} from "../shell/ViewportControls";
import { ContextHint } from "../shell/ContextHint";
import { type LockState, type VisState } from "../panels/DefaultPanel";
import { SelectionPanel } from "../panels/SelectionPanel";
import { TabbedRightPanel } from "../panels/TabbedRightPanel";
import { applyToolTransition, type ActiveTool } from "../toolMode";
import { INITIAL_SECTION, type SectionState } from "../../scene/sectionPlane";

type Props = {
  vis: VisState;
  setVis: (next: VisState) => void;
  sun: SunInput;
  setSun: (next: SunInput) => void;
  /**
   * Counter prop bumped by App.tsx's brand button. Each increment clears the
   * active tool; the deselect happens at App level (where dispatch is in
   * scope). Initial mount value is 0 — guarded inside the effect.
   */
  siteRequest: number;
  /** Preview mode hides all chrome; the IconRail/panel wrappers translate off. */
  previewMode: boolean;
  /** Toggle from the viewport button; the P shortcut path goes through App. */
  onTogglePreview: () => void;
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

export function Workspace3D({ vis, setVis, sun, setSun, siteRequest, previewMode, onTogglePreview, onSceneReady, onTerrainPhase }: Props) {
  const { state, dispatch } = useEditState();
  // Derive (azimuth, elevation) from the user's SunInput (time-of-day +
  // day-of-year bars) and the imported site's centre lat/lng. Workspace3D
  // is the only consumer of az/el (it forwards to TopoModel), so keep the
  // derivation co-located with the consumer rather than pushing it up
  // into App.tsx. `state.importedScene` is non-null whenever this
  // component is mounted (App.tsx gates on it), but bbox is treated as
  // optional defensively — the fallback (0°, 45°) is unreachable in
  // practice but keeps the type honest.
  const bbox = state.importedScene?.bbox;
  const derivedSun = useMemo(() => {
    if (!bbox) return { az: 0, el: 45 };
    const lat = (bbox.north + bbox.south) / 2;
    const lng = (bbox.east + bbox.west) / 2;
    return computeSunPosition(sun, lat, lng);
  }, [sun, bbox]);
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

  // Right-panel routing: SelectionPanel still does a full swap when a
  // building is clicked AND no rail tool is active — preserves today's
  // behavior (the tabs only apply to the Site / Tool case). Otherwise the
  // panel becomes a TabbedRightPanel holding Site (always) plus the active
  // tool's panel (when one is selected on the rail). The "tool wins over
  // selection" precedence from SPEC §Step 4 is preserved: when a tool is
  // active, tabs render even if a building is also selected.
  //
  // Select is the one tool that doesn't get its own tab — it exists to
  // *produce* selections that drive SelectionPanel, so `toolForTab` filters
  // it out and the routing falls through.
  const toolForTab = tool != null && tool !== "select" ? tool : null;
  const selectedId = state.selectedId;
  const panel =
    selectedId != null && toolForTab == null ? (
      <SelectionPanel key={selectedId} id={selectedId} />
    ) : (
      <TabbedRightPanel
        activeTool={toolForTab}
        defaultPanelProps={{ vis, setVis, locked, setLocked, sun, setSun }}
        toolPanelProps={{ section, setSection }}
      />
    );

  // Preview-mode layout (revision 3): the TopoModel canvas fills the entire
  // Workspace3D as a base layer (`absolute inset-0`), and IconRail + the right
  // panel are absolute overlays on top of it. Toggling preview just slides
  // those overlays off via `transition-transform`. The canvas dimensions don't
  // change, so there's no resize / re-render hitch — fixing the visible
  // flicker the earlier flex-slot-collapse approach produced.
  //
  // Chrome offsets:
  //   - IconRail / right panel are pinned `top-[var(--chrome-top)]
  //     bottom-[var(--chrome-bottom)]` to clear TopChrome above and StatusBar
  //     below. Mid-slide there's a chrome-height gap above IconRail where
  //     TopChrome is also sliding out — both animate on the same curve so
  //     the chrome retreats as a single motion.
  //   - The "visible canvas area" wrapper (where ViewportControls +
  //     ContextHint live) is offset on all four sides so those floating
  //     overlays keep appearing in the canvas-visible region between the
  //     chrome rectangles. The wrapper is `pointer-events-none` so clicks
  //     fall through to the canvas behind it (ViewportControls re-enables
  //     pointer events on itself).
  //
  // All chrome dimensions + the slide duration come from CSS custom
  // properties in index.css (ADR-046) — single source of truth, and the
  // duration honours `prefers-reduced-motion`.
  //
  // A11y: each slid-off wrapper gets `aria-hidden` + `inert` while preview
  // is on so keyboard users don't tab into invisible buttons and screen
  // readers don't announce hidden chrome. P / Esc / the eye button stay
  // reachable because the viewport eye button is inside the visible-canvas
  // wrapper which also goes inert in preview mode — exit is via keyboard.
  const slideTransition =
    "transition-transform duration-[var(--chrome-slide-duration)] ease-[cubic-bezier(0.4,0,0.2,1)]";
  return (
    <div className="relative h-full w-full overflow-hidden">
      {/* TopoModel: full-screen canvas base layer. Its own root is
          `absolute inset-0`, so it fills this positioned parent. */}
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
        lightAngle={derivedSun.az}
        lightElevation={derivedSun.el}
        section={tool === "section" ? section : null}
        previewMode={previewMode}
        onControlsReady={setControls}
        onSceneReady={onSceneReady}
        onTerrainPhase={onTerrainPhase}
      />
      {/* Visible canvas-area wrapper: bounded by chrome on all four sides so
          ViewportControls / ContextHint stay positioned in the user-visible
          region of the canvas (matches the prior viewport-flex behaviour
          without forcing the canvas itself to resize). pointer-events-none
          lets canvas drags pass through; ViewportControls re-enables clicks
          on its own root. Goes inert in preview so the faded-out eye button
          doesn't catch focus. */}
      <div
        className="pointer-events-none absolute top-[var(--chrome-top)] right-[var(--chrome-right)] bottom-[var(--chrome-bottom)] left-[var(--chrome-left)]"
        aria-hidden={previewMode}
        inert={previewMode}
      >
        <ViewportControls
          projection={projection}
          setProjection={onSetProjection}
          activeView={activeView}
          onView={onView}
          onFrameAll={onFrameAll}
          previewMode={previewMode}
          onTogglePreview={onTogglePreview}
        />
        <ContextHint tool={tool} selectedId={state.selectedId} hidden={previewMode} />
      </div>
      {/*
        IconRail overlay: left edge, slides off-screen in preview. The
        translate is applied via inline `style.transform` rather than
        Tailwind's `-translate-x-full` — Tailwind v4 writes translate
        through the individual `translate` CSS property via a
        `var(--tw-translate-x)` indirection that doesn't transition
        reliably under `transition-transform`. The legacy `transform`
        property transitions cleanly, so we hand it the value directly.
      */}
      <div
        className={`absolute top-[var(--chrome-top)] bottom-[var(--chrome-bottom)] left-0 z-10 w-[var(--chrome-left)] ${slideTransition} ${
          previewMode ? "pointer-events-none" : ""
        }`}
        style={{ transform: previewMode ? "translateX(-100%)" : "translateX(0)" }}
        aria-hidden={previewMode}
        inert={previewMode}
      >
        <IconRail tool={tool} onPick={onPickTool} />
      </div>
      {/* Right panel overlay: right edge, slides off-screen in preview.
          Same inline-style workaround as IconRail. */}
      <div
        className={`absolute top-[var(--chrome-top)] bottom-[var(--chrome-bottom)] right-0 z-10 w-[var(--chrome-right)] ${slideTransition} ${
          previewMode ? "pointer-events-none" : ""
        }`}
        style={{ transform: previewMode ? "translateX(100%)" : "translateX(0)" }}
        aria-hidden={previewMode}
        inert={previewMode}
      >
        {panel}
      </div>
    </div>
  );
}
