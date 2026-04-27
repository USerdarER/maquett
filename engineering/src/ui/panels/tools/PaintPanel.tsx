// Right panel shown when activeTool === "paint". **Stub** — material assignment
// is out of phase; the swatches are fully decorative.
//
// Visual reference: design/handoff/editorPrototype/project/src/panel-properties.jsx
// (ToolPanel `tool === "paint"` branch, lines 466–503).

import { useState } from "react";
import { Icons } from "../../icons";
import { RowToggle } from "../../widgets/RowToggle";
import { SectionLabel } from "../../widgets/SectionLabel";
import { PanelShell } from "../PanelShell";

type ApplyTo = "whole" | "face" | "roof";

const SWATCHES: readonly string[] = [
  "#f5f2ed",
  "#bbb5aa",
  "#c89478",
  "#a87d54",
  "#7a8c6e",
  "#d4a574",
  "linear-gradient(135deg,#b8d8e8,#e6f0f5)",
  "#3a3a48",
  "#e8e4de",
  "#92ba79",
  "#dfd5c2",
  "#5a4030",
];

export function PaintPanel() {
  const [active, setActive] = useState(6); // glass — matches prototype's "Active material" card
  const [applyTo, setApplyTo] = useState<ApplyTo>("whole");

  return (
    <PanelShell title="Paint Materials" subtitle="HOVER & CLICK TO APPLY">
      <SectionLabel>Active material</SectionLabel>
      <div className="mb-4 flex items-center gap-2.5 rounded-md border border-warm-edge bg-warm-soft px-3 py-2.5">
        <span
          className="h-7 w-7 rounded border border-stroke"
          style={{ background: SWATCHES[active] }}
        />
        <div>
          <div className="font-sans text-[12px] text-hi">Glass · clear</div>
          <div className="font-mono text-[9px] tracking-[1px] text-dim">
            FACADE · GLOSS 0.6
          </div>
        </div>
      </div>

      <SectionLabel>Library</SectionLabel>
      <div className="grid grid-cols-4 gap-1.5">
        {SWATCHES.map((s, i) => (
          <button
            key={i}
            type="button"
            onClick={() => setActive(i)}
            aria-pressed={active === i}
            aria-label={`Material swatch ${i + 1}`}
            className={`aspect-square cursor-pointer rounded border ${
              active === i ? "border-accent" : "border-stroke"
            }`}
            style={{ background: s }}
          />
        ))}
      </div>

      <div className="my-4 h-px bg-stroke" />
      <SectionLabel>Apply to</SectionLabel>
      <div className="flex flex-col gap-1.5">
        <RowToggle
          icon={<Icons.Building size={13} />}
          label="Whole building"
          active={applyTo === "whole"}
          onClick={() => setApplyTo("whole")}
        />
        <RowToggle
          icon={<Icons.Reshape size={13} />}
          label="Single face"
          active={applyTo === "face"}
          onClick={() => setApplyTo("face")}
        />
        <RowToggle
          icon={<Icons.Roof size={13} />}
          label="Roof only"
          active={applyTo === "roof"}
          onClick={() => setApplyTo("roof")}
        />
      </div>
    </PanelShell>
  );
}
