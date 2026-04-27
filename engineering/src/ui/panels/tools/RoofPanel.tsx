// Right panel shown when activeTool === "roof". **Stub** — roof generation is
// out of phase; the picker is fully decorative.
//
// Note: this panel's `RoofStyle` (Flat/Gable/Hip/Shed/Mansard/Butterfly) is a
// distinct concept from `Building.roofShape` (OSM-import: pyramidal / conical
// / dome / onion). Different vocabularies, different data; the stub picker
// lives entirely in local UI state and never touches building data.
//
// Visual reference: design/handoff/editorPrototype/project/src/panel-properties.jsx
// (ToolPanel `tool === "roof"` branch, lines 379–429).

import { useState } from "react";
import { Icons } from "../../icons";
import { Slider } from "../../widgets/Slider";
import { RowToggle } from "../../widgets/RowToggle";
import { KeybindingCard } from "../../widgets/KeybindingCard";
import { SectionLabel } from "../../widgets/SectionLabel";
import { PanelShell } from "../PanelShell";

type RoofStyle =
  | "flat"
  | "gable"
  | "hip"
  | "shed"
  | "mansard"
  | "butterfly";

const ROOF_KEYS = [
  { label: "Cap volume", kbd: "Click top" },
  { label: "Rotate ridge", kbd: "Tab" },
  { label: "Adjust pitch", kbd: "Drag handle" },
] as const;

const STYLES: ReadonlyArray<{ id: RoofStyle; label: string }> = [
  { id: "flat", label: "Flat" },
  { id: "gable", label: "Gable" },
  { id: "hip", label: "Hip" },
  { id: "shed", label: "Shed (mono-pitch)" },
  { id: "mansard", label: "Mansard" },
  { id: "butterfly", label: "Butterfly" },
];

const ROOF_MATERIALS: ReadonlyArray<{ swatch: string; label: string }> = [
  { swatch: "#3a3530", label: "Slate" },
  { swatch: "#5a4a3e", label: "Shingle" },
  { swatch: "#8a7560", label: "Tile" },
  { swatch: "#9a9590", label: "Metal" },
];

export function RoofPanel() {
  const [style, setStyle] = useState<RoofStyle>("gable");
  const [pitch, setPitch] = useState(32);
  const [ridgeOffset, setRidgeOffset] = useState(0);
  const [eave, setEave] = useState(0.6);
  const [fascia, setFascia] = useState(0.2);
  const [matIdx, setMatIdx] = useState(0);
  const [gutters, setGutters] = useState(true);
  const [rafters, setRafters] = useState(false);
  const [solar, setSolar] = useState(false);

  return (
    <PanelShell title="Roof" subtitle="CAP A VOLUME · PICK A STYLE">
      <SectionLabel>Style</SectionLabel>
      <div className="mb-4 flex flex-col gap-1.5">
        {STYLES.map((s) => (
          <RowToggle
            key={s.id}
            icon={s.id === "flat" ? <Icons.Rect size={13} /> : <Icons.Roof size={13} />}
            label={s.label}
            active={style === s.id}
            onClick={() => setStyle(s.id)}
          />
        ))}
      </div>

      <SectionLabel>Geometry</SectionLabel>
      <Slider
        label="Pitch"
        value={pitch}
        min={0}
        max={60}
        unit="°"
        onChange={setPitch}
      />
      <Slider
        label="Ridge offset"
        value={ridgeOffset}
        min={-50}
        max={50}
        unit="%"
        onChange={setRidgeOffset}
      />
      <Slider
        label="Eave overhang"
        value={eave}
        min={0}
        max={3}
        step={0.1}
        unit="m"
        onChange={setEave}
      />
      <Slider
        label="Fascia depth"
        value={fascia}
        min={0}
        max={1}
        step={0.05}
        unit="m"
        onChange={setFascia}
      />

      <div className="h-1.5" />
      <SectionLabel>Material</SectionLabel>
      <div className="mb-3.5 grid grid-cols-4 gap-1.5">
        {ROOF_MATERIALS.map((m, i) => (
          <button
            key={m.label}
            type="button"
            onClick={() => setMatIdx(i)}
            aria-pressed={matIdx === i}
            aria-label={m.label}
            className={`aspect-square cursor-pointer rounded-[3px] border ${
              matIdx === i ? "border-accent" : "border-stroke"
            }`}
            style={{ background: m.swatch }}
          />
        ))}
      </div>

      <SectionLabel>Options</SectionLabel>
      <div className="mb-4 flex flex-col gap-1.5">
        <RowToggle
          icon={<Icons.Plus size={13} />}
          label="Add gutters"
          active={gutters}
          onClick={() => setGutters((v) => !v)}
        />
        <RowToggle
          icon={<Icons.Layers size={13} />}
          label="Show rafters"
          active={rafters}
          onClick={() => setRafters((v) => !v)}
        />
        <RowToggle
          icon={<Icons.Sun size={13} />}
          label="Solar-ready outline"
          active={solar}
          onClick={() => setSolar((v) => !v)}
        />
      </div>

      <div className="my-4 h-px bg-stroke" />
      <KeybindingCard rows={ROOF_KEYS} />
    </PanelShell>
  );
}
