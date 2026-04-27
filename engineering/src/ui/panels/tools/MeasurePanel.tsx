// Right panel shown when activeTool === "measure". The **last-reading card**
// is real — reads state.measureDistance + state.measurePoints and renders the
// committed distance plus Δx/Δy/Δz between the two clicked points. Distance
// formatting is delegated to formatDistance() from editing/measureMode.ts so
// the panel matches the existing MeasureHint exactly (comma-decimal, 2 dp,
// trailing " m").
//
// Mode group is local useState — Distance is the only real mode; Area / Angle
// / Vertical drop are visual placeholders that highlight on click but don't
// alter the scene's measurePoints flow. Units / Precision / Behavior are
// pure stubs (useState for feedback, no real wire).
//
// Visual reference: design/handoff/editorPrototype/project/src/panel-properties.jsx
// (ToolPanel `tool === "measure"` branch, lines 519–574).
//
// Non-breaking addition per ADR-019: nothing in App.tsx imports this yet.

import { useState } from "react";
import { Icons } from "../../icons";
import { Slider } from "../../widgets/Slider";
import { RowToggle } from "../../widgets/RowToggle";
import { KeybindingCard } from "../../widgets/KeybindingCard";
import { SectionLabel } from "../../widgets/SectionLabel";
import { PanelShell } from "../PanelShell";
import { useEditState } from "../../../editing/useEditState";
import { formatDistance } from "../../../editing/measureMode";

type MeasureMode = "distance" | "area" | "angle" | "drop";
type Unit = "m" | "cm" | "mm" | "ft" | "in";

const UNITS: readonly Unit[] = ["m", "cm", "mm", "ft", "in"];

const MEASURE_KEYS = [
  { label: "Place point", kbd: "Click" },
  { label: "Constrain axis", kbd: "Shift" },
  { label: "Pin reading", kbd: "P" },
  { label: "Clear all", kbd: "⌘K" },
] as const;

export function MeasurePanel() {
  const { state } = useEditState();

  // Stubs (UI state only).
  const [mode, setMode] = useState<MeasureMode>("distance");
  const [unit, setUnit] = useState<Unit>("m");
  const [decimals, setDecimals] = useState(2);
  const [snapVerts, setSnapVerts] = useState(true);
  const [snapMids, setSnapMids] = useState(true);
  const [pinScene, setPinScene] = useState(false);
  const [showInPlan, setShowInPlan] = useState(true);

  // Real readout from reducer state.
  const points = state.measurePoints;
  const distance = state.measureDistance;
  const hasReading = points.length === 2 && distance !== null;
  const dx = hasReading ? Math.abs(points[1][0] - points[0][0]) : 0;
  const dy = hasReading ? Math.abs(points[1][1] - points[0][1]) : 0;
  const dz = hasReading ? Math.abs(points[1][2] - points[0][2]) : 0;

  return (
    <PanelShell title="Measure" subtitle="DISTANCE · AREA · ANGLE">
      <SectionLabel>Mode</SectionLabel>
      <div className="mb-4 flex flex-col gap-1.5">
        <RowToggle
          icon={<Icons.Measure size={13} />}
          label="Distance (2 points)"
          active={mode === "distance"}
          onClick={() => setMode("distance")}
        />
        <RowToggle
          icon={<Icons.Rect size={13} />}
          label="Area (polygon)"
          active={mode === "area"}
          onClick={() => setMode("area")}
        />
        <RowToggle
          icon={<Icons.Reshape size={13} />}
          label="Angle (3 points)"
          active={mode === "angle"}
          onClick={() => setMode("angle")}
        />
        <RowToggle
          icon={<Icons.Extrude size={13} />}
          label="Vertical drop"
          active={mode === "drop"}
          onClick={() => setMode("drop")}
        />
      </div>

      <SectionLabel>Units</SectionLabel>
      <div className="mb-4 flex gap-1">
        {UNITS.map((u) => (
          <button
            key={u}
            type="button"
            onClick={() => setUnit(u)}
            aria-pressed={unit === u}
            className={`flex-1 cursor-pointer rounded-[3px] border py-1.5 font-mono text-[11px] uppercase ${
              unit === u
                ? "border-accent bg-accent text-bg"
                : "border-stroke bg-transparent text-accent"
            }`}
          >
            {u}
          </button>
        ))}
      </div>

      <SectionLabel>Precision</SectionLabel>
      <Slider
        label="Decimals"
        value={decimals}
        min={0}
        max={4}
        step={1}
        onChange={setDecimals}
      />

      <SectionLabel>Behavior</SectionLabel>
      <div className="mb-4 flex flex-col gap-1.5">
        <RowToggle
          icon={<Icons.Snap size={13} />}
          label="Snap to vertices"
          active={snapVerts}
          onClick={() => setSnapVerts((v) => !v)}
        />
        <RowToggle
          icon={<Icons.Plus size={13} />}
          label="Snap to midpoints"
          active={snapMids}
          onClick={() => setSnapMids((v) => !v)}
        />
        <RowToggle
          icon={<Icons.Annotate size={13} />}
          label="Pin to scene"
          active={pinScene}
          onClick={() => setPinScene((v) => !v)}
        />
        <RowToggle
          icon={<Icons.Eye size={13} />}
          label="Show in plan + section"
          active={showInPlan}
          onClick={() => setShowInPlan((v) => !v)}
        />
      </div>

      <SectionLabel>Last reading</SectionLabel>
      <div className="mb-4 rounded border border-stroke bg-black/25 px-3.5 py-3">
        <div className="mb-1 font-mono text-[10px] uppercase tracking-[0.08em] text-dim">
          Distance
        </div>
        <div className="font-mono text-[22px] tracking-[0.02em] text-accent">
          {hasReading && distance !== null ? formatDistance(distance) : "—"}
        </div>
        <div className="mt-1.5 font-mono text-[10px] text-dim">
          {hasReading
            ? `Δx ${dx.toFixed(2)} · Δy ${dy.toFixed(2)} · Δz ${dz.toFixed(2)}`
            : "No measurement yet"}
        </div>
      </div>

      <div className="my-4 h-px bg-stroke" />
      <KeybindingCard rows={MEASURE_KEYS} />
    </PanelShell>
  );
}
