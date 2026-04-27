// Right panel shown when activeTool === "draw". Floors is **real**: reads
// state.floorCount and dispatches setFloorCount (existing reducer surface).
// Floor-h is local UI state only — no reducer wire. The Footprint and
// Constraints groups are stub useState (visual feedback for picker / toggle
// clicks; nothing reaches the scene).
//
// Visual reference: design/handoff/editorPrototype/project/src/panel-properties.jsx
// (ToolPanel `tool === "draw"` branch, lines 261–300).
//
// Non-breaking addition per ADR-019: nothing in App.tsx imports this yet.
// Step 11 wires it via the ToolPanel router when activeTool === "draw".

import { useState } from "react";
import { Icons } from "../../icons";
import { NumberField } from "../../widgets/NumberField";
import { RowToggle } from "../../widgets/RowToggle";
import { KeybindingCard } from "../../widgets/KeybindingCard";
import { SectionLabel } from "../../widgets/SectionLabel";
import { PanelShell } from "../PanelShell";
import { useEditState } from "../../../editing/useEditState";

const DRAW_KEYS = [
  { label: "Place corner 1", kbd: "Click" },
  { label: "Place corner 2", kbd: "Click" },
  { label: "Cancel", kbd: "Esc" },
] as const;

export function DrawPanel() {
  const { state, dispatch } = useEditState();

  // Stubs (UI state only).
  const [floorH, setFloorH] = useState(3.2);
  const [shape, setShape] = useState<"rectangle" | "polygon">("rectangle");
  const [snapGrid, setSnapGrid] = useState(true);
  const [alignRoads, setAlignRoads] = useState(false);
  const [rightAngle, setRightAngle] = useState(true);

  return (
    <PanelShell title="Draw Volume" subtitle="2 CLICKS TO PLACE FOOTPRINT">
      <SectionLabel>Defaults</SectionLabel>
      <div className="mb-4 grid grid-cols-2 gap-2.5">
        <NumberField
          label="Floors"
          value={state.floorCount}
          onChange={(n) => dispatch({ type: "setFloorCount", n })}
        />
        <NumberField label="Floor h" value={floorH} suffix="m" onChange={setFloorH} />
      </div>

      <div className="my-4 h-px bg-stroke" />
      <SectionLabel>Footprint</SectionLabel>
      <div className="mb-5 flex flex-col gap-1.5">
        <RowToggle
          icon={<Icons.Rect size={13} />}
          label="Rectangle"
          active={shape === "rectangle"}
          onClick={() => setShape("rectangle")}
        />
        <RowToggle
          icon={<Icons.Reshape size={13} />}
          label="Polygon"
          active={shape === "polygon"}
          onClick={() => setShape("polygon")}
        />
      </div>

      <SectionLabel>Constraints</SectionLabel>
      <div className="mb-4 flex flex-col gap-1.5">
        <RowToggle
          icon={<Icons.Snap size={13} />}
          label="Snap to grid"
          active={snapGrid}
          onClick={() => setSnapGrid((v) => !v)}
        />
        <RowToggle
          icon={<Icons.Snap size={13} />}
          label="Align to roads"
          active={alignRoads}
          onClick={() => setAlignRoads((v) => !v)}
        />
        <RowToggle
          icon={<Icons.Plus size={13} />}
          label="Right-angle lock"
          active={rightAngle}
          onClick={() => setRightAngle((v) => !v)}
        />
      </div>

      <div className="my-4 h-px bg-stroke" />
      <KeybindingCard rows={DRAW_KEYS} />
    </PanelShell>
  );
}
