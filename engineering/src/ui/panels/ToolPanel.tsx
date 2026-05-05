// Right panel router — picks the correct per-tool panel based on activeTool.
// Returns `null` when no tool is active (Step 11's parent will fall through
// to SelectionPanel or DefaultPanel by then).
//
// React unmounts/remounts each branch naturally as `tool` changes, which
// resets the per-panel useState (stub picker selections, slider values, etc.).
// No `key={tool}` is needed because the switch returns a different component
// type per tool — React already treats them as distinct subtrees.
//
// Non-breaking addition per ADR-019: nothing in App.tsx imports this yet.
// Step 11 adds the right-panel routing rule:
//   showHelp     → <HelpPanel/>
//   activeTool   → <ToolPanel tool={tool}/>
//   selectedId   → <SelectionPanel id={selectedId}/>
//   default      → <DefaultPanel .../>
//
// Switch order mirrors the ActiveTool union declaration in ui/toolMode.ts.

import type { ActiveTool } from "../toolMode";
import type { SectionState } from "../../scene/sectionPlane";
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
