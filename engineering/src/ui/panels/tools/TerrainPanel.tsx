// Right panel shown when activeTool === "terrain". **Stub** — terrain editing
// is out of phase; sliders and toggles update only local UI state.
//
// Visual reference: design/handoff/editorPrototype/project/src/panel-properties.jsx
// (ToolPanel `tool === "terrain"` branch, lines 431–464).

import { useState } from "react";
import { Icons } from "../../icons";
import { Slider } from "../../widgets/Slider";
import { RowToggle } from "../../widgets/RowToggle";
import { KeybindingCard } from "../../widgets/KeybindingCard";
import { SectionLabel } from "../../widgets/SectionLabel";
import { PanelShell } from "../PanelShell";

type TerrainMode = "raise" | "lower" | "smooth" | "flatten";

const TERRAIN_KEYS = [
  { label: "Sculpt", kbd: "Drag" },
  { label: "Invert (lower)", kbd: "Alt+Drag" },
  { label: "Resize brush", kbd: "[ ]" },
  { label: "Reset terrain", kbd: "⌘R" },
] as const;

export function TerrainPanel() {
  const [mode, setMode] = useState<TerrainMode>("raise");
  const [radius, setRadius] = useState(12);
  const [strength, setStrength] = useState(45);
  const [falloff, setFalloff] = useState(70);
  const [preserveBuildings, setPreserveBuildings] = useState(true);
  const [preserveRoads, setPreserveRoads] = useState(true);
  const [liveContours, setLiveContours] = useState(true);

  return (
    <PanelShell title="Terrain Sculpt" subtitle="RAISE · LOWER · SMOOTH GROUND">
      <SectionLabel>Mode</SectionLabel>
      <div className="mb-4 flex flex-col gap-1.5">
        <RowToggle
          icon={<Icons.Plus size={13} />}
          label="Raise"
          active={mode === "raise"}
          onClick={() => setMode("raise")}
        />
        <RowToggle
          icon={<Icons.Minus size={13} />}
          label="Lower"
          active={mode === "lower"}
          onClick={() => setMode("lower")}
        />
        <RowToggle
          icon={<Icons.Reset size={13} />}
          label="Smooth"
          active={mode === "smooth"}
          onClick={() => setMode("smooth")}
        />
        <RowToggle
          icon={<Icons.Terrain size={13} />}
          label="Flatten to height"
          active={mode === "flatten"}
          onClick={() => setMode("flatten")}
        />
      </div>

      <SectionLabel>Brush</SectionLabel>
      <Slider
        label="Radius"
        value={radius}
        min={1}
        max={60}
        unit="m"
        onChange={setRadius}
      />
      <Slider
        label="Strength"
        value={strength}
        min={0}
        max={100}
        unit="%"
        onChange={setStrength}
      />
      <Slider
        label="Falloff"
        value={falloff}
        min={0}
        max={100}
        unit="%"
        onChange={setFalloff}
      />

      <div className="h-1.5" />
      <SectionLabel>Constraints</SectionLabel>
      <div className="mb-4 flex flex-col gap-1.5">
        <RowToggle
          icon={<Icons.Building size={13} />}
          label="Preserve under buildings"
          active={preserveBuildings}
          onClick={() => setPreserveBuildings((v) => !v)}
        />
        <RowToggle
          icon={<Icons.Road size={13} />}
          label="Preserve under roads"
          active={preserveRoads}
          onClick={() => setPreserveRoads((v) => !v)}
        />
        <RowToggle
          icon={<Icons.Layers size={13} />}
          label="Update contours live"
          active={liveContours}
          onClick={() => setLiveContours((v) => !v)}
        />
      </div>

      <div className="my-4 h-px bg-stroke" />
      <KeybindingCard rows={TERRAIN_KEYS} />
    </PanelShell>
  );
}
