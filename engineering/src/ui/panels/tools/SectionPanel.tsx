// Right panel shown when activeTool === "section". **Stub** — section cuts
// are listed in FEATURE_AUDIT.md as a Phase 4+ candidate; this panel is fully
// decorative.
//
// Note: filename clashes with `panels/SelectionPanel.tsx` only by short prefix
// — they're distinct files. This is the *Section cut* tool panel.
//
// Visual reference: design/handoff/editorPrototype/project/src/panel-properties.jsx
// (ToolPanel `tool === "section"` branch, lines 633–656).

import { useState } from "react";
import { Icons } from "../../icons";
import { Slider } from "../../widgets/Slider";
import { RowToggle } from "../../widgets/RowToggle";
import { SectionLabel } from "../../widgets/SectionLabel";
import { PanelShell } from "../PanelShell";

type Axis = "x" | "y" | "z";

const AXES: ReadonlyArray<{ id: Axis; label: string }> = [
  { id: "x", label: "X-Axis" },
  { id: "y", label: "Y-Axis" },
  { id: "z", label: "Z-Axis" },
];

export function SectionPanel() {
  const [axis, setAxis] = useState<Axis>("x");
  const [position, setPosition] = useState(42);
  const [angle, setAngle] = useState(0);
  const [showHatch, setShowHatch] = useState(true);
  const [hideBack, setHideBack] = useState(true);

  return (
    <PanelShell title="Section Cut" subtitle="SLICE THE MODEL">
      <SectionLabel>Plane</SectionLabel>
      <div className="mb-4 grid grid-cols-3 gap-1.5">
        {AXES.map((a) => (
          <button
            key={a.id}
            type="button"
            onClick={() => setAxis(a.id)}
            aria-pressed={axis === a.id}
            className={`cursor-pointer rounded p-2.5 font-mono text-[10px] uppercase tracking-[1px] ${
              axis === a.id
                ? "border border-warm-edge bg-warm-soft text-hi"
                : "border border-stroke bg-black/15 text-accent"
            }`}
          >
            {a.label}
          </button>
        ))}
      </div>

      <Slider
        label="Position"
        value={position}
        min={0}
        max={100}
        unit="m"
        onChange={setPosition}
      />
      <Slider
        label="Angle"
        value={angle}
        min={-45}
        max={45}
        unit="°"
        onChange={setAngle}
      />

      <div className="my-4 h-px bg-stroke" />
      <RowToggle
        icon={<Icons.Section size={13} />}
        label="Show cut hatch"
        active={showHatch}
        onClick={() => setShowHatch((v) => !v)}
      />
      <div className="h-1.5" />
      <RowToggle
        icon={<Icons.Eye size={13} />}
        label="Hide back half"
        active={hideBack}
        onClick={() => setHideBack((v) => !v)}
      />
    </PanelShell>
  );
}
