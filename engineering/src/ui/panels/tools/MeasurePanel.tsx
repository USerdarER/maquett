// Right panel shown when activeTool === "measure". The last-reading card is
// real — reads state.measureDistance + state.measurePoints and renders the
// committed distance plus Δx/Δy/Δz between the two clicked points. Distance
// formatting is delegated to formatDistance() from editing/measureMode.ts
// (comma-decimal, 2 dp, trailing " m"). The card below lists the keybindings.

import { KeybindingCard } from "../../widgets/KeybindingCard";
import { SectionLabel } from "../../widgets/SectionLabel";
import { PanelShell } from "../PanelShell";
import { useEditState } from "../../../editing/useEditState";
import { formatDistance } from "../../../editing/measureMode";

const MEASURE_KEYS = [
  { label: "Place point", kbd: "Click" },
  { label: "Constrain axis", kbd: "Shift" },
  { label: "Pin reading", kbd: "P" },
  { label: "Clear all", kbd: "⌘K" },
] as const;

export function MeasurePanel() {
  const { state } = useEditState();

  // Real readout from reducer state.
  const points = state.measurePoints;
  const distance = state.measureDistance;
  const hasReading = points.length === 2 && distance !== null;
  const dx = hasReading ? Math.abs(points[1][0] - points[0][0]) : 0;
  const dy = hasReading ? Math.abs(points[1][1] - points[0][1]) : 0;
  const dz = hasReading ? Math.abs(points[1][2] - points[0][2]) : 0;

  return (
    <PanelShell title="Measure" subtitle="DISTANCE">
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
