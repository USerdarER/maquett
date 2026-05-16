// Right-panel container that holds the Site tab (always present) and an
// optional Tool tab (when an icon is active on the rail). Owns the outer
// PanelShell and the active-tab state; the leaf panels (DefaultPanel,
// ToolPanel) render inside a `bare` PanelShellProvider so their own
// PanelShell wrappers collapse to body-only inside the tabbed shell.
//
// Tab focus is auto-managed: switching the rail's active tool to a non-null
// value focuses the Tool tab; clearing it focuses the Site tab. The user
// can still manually switch between tabs while a tool is active — only the
// panel view changes; the tool's scene side-effects (Draw mode, Measure
// mode) stay in place.

import { useState } from "react";
import { useEditState } from "../../editing/useEditState";
import { TOOL_TAB_LABELS } from "../toolMode";
import type { ToolId } from "../toolMode";
import { PanelShell, PanelShellProvider } from "./PanelShell";
import { DefaultPanel } from "./DefaultPanel";
import type { LockState, VisState } from "./DefaultPanel";
import { ToolPanel } from "./ToolPanel";
import type { SunInput } from "../../scene/sunPosition";
import type { SectionState } from "../../scene/sectionPlane";
import type { Tab } from "../widgets/Tabs";

type DefaultPanelProps = {
  vis: VisState;
  setVis: (next: VisState) => void;
  locked: LockState;
  setLocked: (next: LockState) => void;
  sun: SunInput;
  setSun: (next: SunInput) => void;
};

type ToolPanelProps = {
  section: SectionState;
  setSection: (next: SectionState) => void;
};

type TabbedRightPanelProps = {
  // null when no rail tool is active (or "select" is, which doesn't get a
  // tab). Anything non-null shows up as the second tab.
  activeTool: ToolId | null;
  defaultPanelProps: DefaultPanelProps;
  toolPanelProps: ToolPanelProps;
};

const SITE_TAB_ID = "site";
const TOOL_TAB_ID = "tool";

export function TabbedRightPanel({
  activeTool,
  defaultPanelProps,
  toolPanelProps,
}: TabbedRightPanelProps) {
  const { state } = useEditState();
  const scene = state.importedScene;

  const [activeTab, setActiveTab] = useState<string>(SITE_TAB_ID);

  // Auto-focus the Tool tab when activeTool transitions, and fall back to
  // Site when it clears. Done as render-time state adjustment (per the
  // React "you might not need an effect" guidance) to avoid a synchronous
  // setState in useEffect — manual tab clicks via setActiveTab are still
  // honored between transitions.
  const [prevTool, setPrevTool] = useState<ToolId | null>(activeTool);
  if (activeTool !== prevTool) {
    setPrevTool(activeTool);
    setActiveTab(activeTool != null ? TOOL_TAB_ID : SITE_TAB_ID);
  }

  const tabs: Tab[] =
    activeTool != null
      ? [
          { id: SITE_TAB_ID, label: "Site" },
          { id: TOOL_TAB_ID, label: TOOL_TAB_LABELS[activeTool] },
        ]
      : [{ id: SITE_TAB_ID, label: "Site" }];

  // If activeTool is null but the user manually flipped to Tool tab, clamp
  // back to Site (Tool tab won't be in the strip).
  const effectiveTab =
    activeTab === TOOL_TAB_ID && activeTool == null ? SITE_TAB_ID : activeTab;

  // Place name (reverse-geocoded on import). Coords + dimensions deliberately
  // live only in the status bar now, so this is the one non-redundant thing
  // the Site view can carry. Falls back to a neutral label when geocoding
  // failed or the scene predates the name field. Rendered at the top of the
  // scrollable body (below the header border) rather than as a header
  // subtitle, so it scrolls with the content instead of staying pinned and
  // the Site header matches the Tool/Settings tabs (tab strip + border only).
  const placeName = scene ? scene.name ?? "Untitled Site" : null;

  return (
    <PanelShell
      title="Site"
      tabs={tabs}
      activeTab={effectiveTab}
      onTabChange={setActiveTab}
    >
      <PanelShellProvider bare={true}>
        {effectiveTab === SITE_TAB_ID ? (
          <>
            {placeName && (
              <div className="mb-4 font-mono text-[9px] tracking-[1px] text-dim">
                {placeName}
              </div>
            )}
            <DefaultPanel {...defaultPanelProps} />
          </>
        ) : (
          <ToolPanel
            tool={activeTool}
            section={toolPanelProps.section}
            setSection={toolPanelProps.setSection}
          />
        )}
      </PanelShellProvider>
    </PanelShell>
  );
}
