// Right panel shown when activeTool === "section". Controlled by props from
// Workspace3D so TopoModel can react to section parameter changes via the
// `section` prop on its clipping-plane effect (ADR-024).
//
// Note: filename clashes with `panels/SelectionPanel.tsx` only by short prefix
// — they're distinct files. This is the *Section cut* tool panel.
//
// Visual reference: design/handoff/editorPrototype/project/src/panel-properties.jsx
// (ToolPanel `tool === "section"` branch, lines 633–656).

import { Icons } from "../../icons";
import { Slider } from "../../widgets/Slider";
import { RowToggle } from "../../widgets/RowToggle";
import { SectionLabel } from "../../widgets/SectionLabel";
import { PanelShell } from "../PanelShell";
import {
  INITIAL_SECTION,
  type SectionAxis,
  type SectionState,
} from "../../../scene/sectionPlane";

const AXES: ReadonlyArray<{ id: SectionAxis; label: string }> = [
  { id: "x", label: "X-Axis" },
  { id: "y", label: "Y-Axis" },
  { id: "z", label: "Z-Axis" },
];

type Props = {
  section?: SectionState;
  setSection?: (next: SectionState) => void;
};

export function SectionPanel({ section, setSection }: Props) {
  // Defensive defaults: ToolPanel always passes the props in production, but
  // the panel renders standalone in design previews and tests.
  const s = section ?? INITIAL_SECTION;
  const update = (patch: Partial<SectionState>) => setSection?.({ ...s, ...patch });

  return (
    <PanelShell title="Section Cut" subtitle="SLICE THE MODEL">
      <SectionLabel>Plane</SectionLabel>
      <div className="mb-4 grid grid-cols-3 gap-1.5">
        {AXES.map((a) => (
          <button
            key={a.id}
            type="button"
            onClick={() => update({ axis: a.id })}
            aria-pressed={s.axis === a.id}
            className={`cursor-pointer rounded p-2.5 font-mono text-[10px] uppercase tracking-[1px] ${
              s.axis === a.id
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
        value={s.position}
        min={0}
        max={100}
        unit="m"
        onChange={(v) => update({ position: v })}
      />
      <Slider
        label="Angle"
        value={s.angle}
        min={-45}
        max={45}
        unit="°"
        onChange={(v) => update({ angle: v })}
      />

      <div className="my-4 h-px bg-stroke" />
      {/* Show cut hatch — UI placeholder for a future SketchUp-style flat
          cap with hatch lines. The cut already shows filled interior walls
          (every scene material is DoubleSide by default per ADR-024), so
          this toggle has no current visual effect. */}
      <RowToggle
        icon={<Icons.Section size={13} />}
        label="Show cut hatch"
        active={s.showHatch}
        onClick={() => update({ showHatch: !s.showHatch })}
      />
      <div className="h-1.5" />
      <RowToggle
        icon={<Icons.Eye size={13} />}
        label="Hide back half"
        active={s.hideBack}
        onClick={() => update({ hideBack: !s.hideBack })}
      />
    </PanelShell>
  );
}
