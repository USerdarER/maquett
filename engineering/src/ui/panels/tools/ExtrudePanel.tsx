// Right panel shown when activeTool === "extrude". **Stub** — every input
// updates only local UI state; nothing reaches the scene. Phase 4 ships the
// real push/pull face implementation.
//
// Visual reference: design/handoff/editorPrototype/project/src/panel-properties.jsx
// (ToolPanel `tool === "extrude"` branch, lines 302–342).

import { useState } from "react";
import { Icons } from "../../icons";
import { Slider } from "../../widgets/Slider";
import { NumberField } from "../../widgets/NumberField";
import { RowToggle } from "../../widgets/RowToggle";
import { KeybindingCard } from "../../widgets/KeybindingCard";
import { SectionLabel } from "../../widgets/SectionLabel";
import { PanelShell } from "../PanelShell";

type ExtrudeMode = "pushpull" | "normal" | "free";

const EXTRUDE_KEYS = [
  { label: "Pick face", kbd: "Click" },
  { label: "Push / pull", kbd: "Drag" },
  { label: "Type exact distance", kbd: "Number" },
  { label: "Cancel", kbd: "Esc" },
] as const;

export function ExtrudePanel() {
  const [mode, setMode] = useState<ExtrudeMode>("pushpull");
  const [offset, setOffset] = useState(3.2);
  const [snapStep, setSnapStep] = useState(0.5);
  const [snapGrid, setSnapGrid] = useState(true);
  const [keepPlanar, setKeepPlanar] = useState(true);
  const [autoBridge, setAutoBridge] = useState(true);

  return (
    <PanelShell title="Extrude" subtitle="CLICK A FACE · DRAG TO PUSH/PULL">
      <SectionLabel>Mode</SectionLabel>
      <div className="mb-4 flex flex-col gap-1.5">
        <RowToggle
          icon={<Icons.Extrude size={13} />}
          label="Push / pull face"
          active={mode === "pushpull"}
          onClick={() => setMode("pushpull")}
        />
        <RowToggle
          icon={<Icons.Plus size={13} />}
          label="Extrude along normal"
          active={mode === "normal"}
          onClick={() => setMode("normal")}
        />
        <RowToggle
          icon={<Icons.Move size={13} />}
          label="Free-direction extrude"
          active={mode === "free"}
          onClick={() => setMode("free")}
        />
      </div>

      <SectionLabel>Distance</SectionLabel>
      <Slider
        label="Offset"
        value={offset}
        min={-20}
        max={20}
        step={0.1}
        unit="m"
        onChange={setOffset}
      />
      <NumberField
        label="Snap step"
        value={snapStep}
        suffix="m"
        onChange={setSnapStep}
      />

      <div className="h-3.5" />
      <SectionLabel>Behaviour</SectionLabel>
      <div className="mb-4 flex flex-col gap-1.5">
        <RowToggle
          icon={<Icons.Snap size={13} />}
          label="Snap to grid"
          active={snapGrid}
          onClick={() => setSnapGrid((v) => !v)}
        />
        <RowToggle
          icon={<Icons.Reshape size={13} />}
          label="Keep face planar"
          active={keepPlanar}
          onClick={() => setKeepPlanar((v) => !v)}
        />
        <RowToggle
          icon={<Icons.Copy size={13} />}
          label="Auto-bridge new faces"
          active={autoBridge}
          onClick={() => setAutoBridge((v) => !v)}
        />
      </div>

      <div className="my-4 h-px bg-stroke" />
      <KeybindingCard rows={EXTRUDE_KEYS} />
    </PanelShell>
  );
}
