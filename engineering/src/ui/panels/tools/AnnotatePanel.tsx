// Right panel shown when activeTool === "annotate". **Stub** — annotations
// (callouts, dimensions, north arrow) ship in a later phase.
//
// Visual reference: design/handoff/editorPrototype/project/src/panel-properties.jsx
// (ToolPanel `tool === "annotate"` branch, lines 504–518).

import { useState } from "react";
import { Icons } from "../../icons";
import { Slider } from "../../widgets/Slider";
import { RowToggle } from "../../widgets/RowToggle";
import { SectionLabel } from "../../widgets/SectionLabel";
import { PanelShell } from "../PanelShell";

type AnnotationType = "callout" | "dim" | "north";

export function AnnotatePanel() {
  const [type, setType] = useState<AnnotationType>("callout");
  const [textSize, setTextSize] = useState(11);
  const [leader, setLeader] = useState(32);

  return (
    <PanelShell title="Annotate" subtitle="LABELS · DIMENSIONS · NOTES">
      <SectionLabel>Type</SectionLabel>
      <div className="mb-4 flex flex-col gap-1.5">
        <RowToggle
          icon={<Icons.Annotate size={13} />}
          label="Text callout"
          active={type === "callout"}
          onClick={() => setType("callout")}
        />
        <RowToggle
          icon={<Icons.Measure size={13} />}
          label="Dimension line"
          active={type === "dim"}
          onClick={() => setType("dim")}
        />
        <RowToggle
          icon={<Icons.North size={13} />}
          label="North arrow"
          active={type === "north"}
          onClick={() => setType("north")}
        />
      </div>

      <SectionLabel>Style</SectionLabel>
      <Slider
        label="Text size"
        value={textSize}
        min={8}
        max={24}
        unit="px"
        onChange={setTextSize}
      />
      <Slider
        label="Leader length"
        value={leader}
        min={0}
        max={80}
        unit="px"
        onChange={setLeader}
      />
    </PanelShell>
  );
}
