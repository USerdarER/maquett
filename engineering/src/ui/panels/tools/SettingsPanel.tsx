// Right panel shown when activeTool === "settings". **Mostly a stub** —
// every input below updates local UI state only, EXCEPT the Appearance
// radio, which is the panel's first real preference: it writes to
// `<html data-theme>` + localStorage via `useAppearance()`. Future
// readers: don't assume the rest of this panel is wired the same way.
//
// Visual reference: design/handoff/editorPrototype/project/src/panel-properties.jsx
// (ToolPanel `tool === "_settings"` branch, lines 576–632 — note the
// prototype uses `_settings` underscore; engineering's ActiveTool uses
// `settings` without underscore, see SPEC §"Step 4").

import { useState } from "react";
import { Icons } from "../../icons";
import { Slider } from "../../widgets/Slider";
import { RowToggle } from "../../widgets/RowToggle";
import { SectionLabel } from "../../widgets/SectionLabel";
import { PanelShell } from "../PanelShell";
import { useAppearance } from "../../appearance";

type UnitSystem = "metric" | "imperial";

export function SettingsPanel() {
  const [appearance, setAppearance] = useAppearance();
  const [units, setUnits] = useState<UnitSystem>("metric");
  const [decimals, setDecimals] = useState(2);
  const [snapStep, setSnapStep] = useState(0.5);
  const [showGrid, setShowGrid] = useState(true);
  const [showNorth, setShowNorth] = useState(true);
  const [showContours, setShowContours] = useState(false);
  const [smoothShading, setSmoothShading] = useState(true);
  const [softShadows, setSoftShadows] = useState(true);
  const [fov, setFov] = useState(45);
  const [bgBrightness, setBgBrightness] = useState(18);
  const [invertOrbit, setInvertOrbit] = useState(false);
  const [twoFingerPan, setTwoFingerPan] = useState(true);
  const [smoothCam, setSmoothCam] = useState(true);
  const [orbitSpeed, setOrbitSpeed] = useState(60);
  const [zoomSpeed, setZoomSpeed] = useState(50);
  const [autosave, setAutosave] = useState(true);
  const [versionHist, setVersionHist] = useState(true);

  return (
    <PanelShell title="Preferences" subtitle="WORKSPACE · UNITS · BEHAVIOR">
      <SectionLabel>Units & precision</SectionLabel>
      <div className="mb-2.5 flex gap-1">
        {(["metric", "imperial"] as const).map((u) => (
          <button
            key={u}
            type="button"
            onClick={() => setUnits(u)}
            aria-pressed={units === u}
            className={`flex-1 cursor-pointer rounded-[3px] border py-1.5 font-mono text-[11px] uppercase tracking-[0.05em] ${
              units === u
                ? "border-accent bg-accent text-bg"
                : "border-stroke bg-transparent text-accent"
            }`}
          >
            {u}
          </button>
        ))}
      </div>
      <Slider
        label="Decimals"
        value={decimals}
        min={0}
        max={4}
        step={1}
        onChange={setDecimals}
      />
      <Slider
        label="Default snap step"
        value={snapStep}
        min={0.1}
        max={5}
        step={0.1}
        unit="m"
        onChange={setSnapStep}
      />

      <div className="h-1.5" />
      <SectionLabel>Appearance</SectionLabel>
      <div className="mb-2.5 flex gap-1">
        {(["dark", "light"] as const).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setAppearance(t)}
            aria-pressed={appearance === t}
            className={`flex-1 cursor-pointer rounded-[3px] border py-1.5 font-mono text-[11px] uppercase tracking-[0.05em] ${
              appearance === t
                ? "border-accent bg-accent text-bg"
                : "border-stroke bg-transparent text-accent"
            }`}
          >
            {t}
          </button>
        ))}
      </div>

      <div className="h-1.5" />
      <SectionLabel>Viewport</SectionLabel>
      <div className="mb-3.5 flex flex-col gap-1.5">
        <RowToggle
          icon={<Icons.Grid size={13} />}
          label="Show ground grid"
          active={showGrid}
          onClick={() => setShowGrid((v) => !v)}
        />
        <RowToggle
          icon={<Icons.North size={13} />}
          label="Show north arrow"
          active={showNorth}
          onClick={() => setShowNorth((v) => !v)}
        />
        <RowToggle
          icon={<Icons.Layers size={13} />}
          label="Show contours"
          active={showContours}
          onClick={() => setShowContours((v) => !v)}
        />
        <RowToggle
          icon={<Icons.Eye size={13} />}
          label="Smooth shading"
          active={smoothShading}
          onClick={() => setSmoothShading((v) => !v)}
        />
        <RowToggle
          icon={<Icons.Sun size={13} />}
          label="Soft shadows"
          active={softShadows}
          onClick={() => setSoftShadows((v) => !v)}
        />
      </div>
      <Slider
        label="FOV"
        value={fov}
        min={20}
        max={90}
        unit="°"
        onChange={setFov}
      />
      <Slider
        label="Background brightness"
        value={bgBrightness}
        min={0}
        max={100}
        unit="%"
        onChange={setBgBrightness}
      />

      <div className="h-1.5" />
      <SectionLabel>Input & camera</SectionLabel>
      <div className="mb-3.5 flex flex-col gap-1.5">
        <RowToggle
          icon={<Icons.Move size={13} />}
          label="Invert orbit Y"
          active={invertOrbit}
          onClick={() => setInvertOrbit((v) => !v)}
        />
        <RowToggle
          icon={<Icons.Move size={13} />}
          label="Two-finger pan"
          active={twoFingerPan}
          onClick={() => setTwoFingerPan((v) => !v)}
        />
        <RowToggle
          icon={<Icons.Camera size={13} />}
          label="Smooth camera"
          active={smoothCam}
          onClick={() => setSmoothCam((v) => !v)}
        />
      </div>
      <Slider
        label="Orbit speed"
        value={orbitSpeed}
        min={10}
        max={100}
        unit="%"
        onChange={setOrbitSpeed}
      />
      <Slider
        label="Zoom speed"
        value={zoomSpeed}
        min={10}
        max={100}
        unit="%"
        onChange={setZoomSpeed}
      />

      <div className="h-1.5" />
      <SectionLabel>Autosave</SectionLabel>
      <div className="mb-3.5 flex flex-col gap-1.5">
        <RowToggle
          icon={<Icons.Reset size={13} />}
          label="Autosave every 2 min"
          active={autosave}
          onClick={() => setAutosave((v) => !v)}
        />
        <RowToggle
          icon={<Icons.Layers size={13} />}
          label="Keep version history"
          active={versionHist}
          onClick={() => setVersionHist((v) => !v)}
        />
      </div>

      <div className="my-4 h-px bg-stroke" />
      <div className="flex items-center justify-between rounded border border-stroke bg-black/20 px-3 py-2.5 font-mono text-[10px] text-dim">
        <span>maquett build</span>
        <span className="text-accent">2026.04 · b1284</span>
      </div>
    </PanelShell>
  );
}
