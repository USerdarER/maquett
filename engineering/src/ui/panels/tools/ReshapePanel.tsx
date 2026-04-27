// Right panel shown when activeTool === "reshape". **Stub** — vertex/edge/face
// editing isn't implemented. Phase 4 ships the real reshape behavior.
//
// Visual reference: design/handoff/editorPrototype/project/src/panel-properties.jsx
// (ToolPanel `tool === "reshape"` branch, lines 343–378).

import { useState } from "react";
import { Icons } from "../../icons";
import { Slider } from "../../widgets/Slider";
import { RowToggle } from "../../widgets/RowToggle";
import { KeybindingCard } from "../../widgets/KeybindingCard";
import { SectionLabel } from "../../widgets/SectionLabel";
import { PanelShell } from "../PanelShell";

type ReshapeTarget = "vertex" | "edge" | "face";

const RESHAPE_KEYS = [
  { label: "Move vertex", kbd: "Drag" },
  { label: "Add vertex", kbd: "Dbl-click" },
  { label: "Remove vertex", kbd: "⌫" },
  { label: "Done", kbd: "Enter" },
] as const;

export function ReshapePanel() {
  const [target, setTarget] = useState<ReshapeTarget>("vertex");
  const [addVert, setAddVert] = useState(false);
  const [removeVert, setRemoveVert] = useState(false);
  const [bevel, setBevel] = useState(false);
  const [snapGrid, setSnapGrid] = useState(true);
  const [rightAngle, setRightAngle] = useState(false);
  const [lockAxis, setLockAxis] = useState(false);
  const [snapStep, setSnapStep] = useState(0.5);

  return (
    <PanelShell title="Reshape" subtitle="EDIT VERTICES · EDGES · FOOTPRINT">
      <SectionLabel>Target</SectionLabel>
      <div className="mb-4 flex flex-col gap-1.5">
        <RowToggle
          icon={<Icons.Reshape size={13} />}
          label="Vertex"
          active={target === "vertex"}
          onClick={() => setTarget("vertex")}
        />
        <RowToggle
          icon={<Icons.Plus size={13} />}
          label="Edge"
          active={target === "edge"}
          onClick={() => setTarget("edge")}
        />
        <RowToggle
          icon={<Icons.Rect size={13} />}
          label="Face"
          active={target === "face"}
          onClick={() => setTarget("face")}
        />
      </div>

      <SectionLabel>Vertex actions</SectionLabel>
      <div className="mb-4 flex flex-col gap-1.5">
        <RowToggle
          icon={<Icons.Plus size={13} />}
          label="Add vertex (dbl-click edge)"
          active={addVert}
          onClick={() => setAddVert((v) => !v)}
        />
        <RowToggle
          icon={<Icons.Minus size={13} />}
          label="Remove vertex"
          active={removeVert}
          onClick={() => setRemoveVert((v) => !v)}
        />
        <RowToggle
          icon={<Icons.Copy size={13} />}
          label="Bevel corner"
          active={bevel}
          onClick={() => setBevel((v) => !v)}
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
          icon={<Icons.Plus size={13} />}
          label="Right-angle lock"
          active={rightAngle}
          onClick={() => setRightAngle((v) => !v)}
        />
        <RowToggle
          icon={<Icons.Move size={13} />}
          label="Lock axis"
          active={lockAxis}
          onClick={() => setLockAxis((v) => !v)}
        />
      </div>
      <Slider
        label="Snap step"
        value={snapStep}
        min={0.1}
        max={5}
        step={0.1}
        unit="m"
        onChange={setSnapStep}
      />

      <div className="my-4 h-px bg-stroke" />
      <KeybindingCard rows={RESHAPE_KEYS} />
    </PanelShell>
  );
}
