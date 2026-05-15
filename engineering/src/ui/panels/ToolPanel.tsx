// Right panel router — picks the correct per-tool panel based on activeTool.
// Returns `null` when no tool is active.
//
// React unmounts/remounts each branch naturally as `tool` changes, which
// resets the per-panel useState (stub picker selections, slider values, etc.).
// No `key={tool}` is needed because the switch returns a different component
// type per tool — React already treats them as distinct subtrees.
//
// Mounted by TabbedRightPanel as the body of the second tab when a rail
// tool is active. Select gets its own panel (SelectPanel) which swaps
// internally between empty-state controls and the SelectionPanel when a
// building is selected.
//
// Switch order mirrors the ActiveTool union declaration in ui/toolMode.ts.

import type { ActiveTool } from "../toolMode";
import type { SectionState } from "../../scene/sectionPlane";
import { SelectPanel } from "./tools/SelectPanel";
import { DrawPanel } from "./tools/DrawPanel";
import { ExtrudePanel } from "./tools/ExtrudePanel";
import { ReshapePanel } from "./tools/ReshapePanel";
import { RoofPanel } from "./tools/RoofPanel";
import { PaintPanel } from "./tools/PaintPanel";
import { TerrainPanel } from "./tools/TerrainPanel";
import { AnnotatePanel } from "./tools/AnnotatePanel";
import { MeasurePanel } from "./tools/MeasurePanel";
import { SectionPanel } from "./tools/SectionPanel";
import { HelpPanel } from "./tools/HelpPanel";
import { SettingsPanel } from "./tools/SettingsPanel";

type ToolPanelProps = {
  tool: ActiveTool;
  section?: SectionState;
  setSection?: (next: SectionState) => void;
};

export function ToolPanel({ tool, section, setSection }: ToolPanelProps) {
  switch (tool) {
    case "select":
      return <SelectPanel />;
    case "draw":
      return <DrawPanel />;
    case "extrude":
      return <ExtrudePanel />;
    case "reshape":
      return <ReshapePanel />;
    case "roof":
      return <RoofPanel />;
    case "paint":
      return <PaintPanel />;
    case "terrain":
      return <TerrainPanel />;
    case "annotate":
      return <AnnotatePanel />;
    case "measure":
      return <MeasurePanel />;
    case "section":
      return <SectionPanel section={section} setSection={setSection} />;
    case "help":
      return <HelpPanel />;
    case "settings":
      return <SettingsPanel />;
    case null:
      return null;
  }
}
