// Default right panel (3D workspace) — shown when nothing is selected and
// no tool is active. Three sections inside PanelShell: Layers (7 rows with
// eye + lock toggles), Sun position (Azimuth + Elevation sliders), and
// Environment (Ground grid + Shadows row toggles, both stub).
//
// Visual reference: design/handoff/editorPrototype/project/src/panel-properties.jsx
// (DefaultPanel, lines 75–109; LayerRow 42–72) and primitives.jsx
// (SectionLabel 3–14, RowToggle 22–44).
//
// Non-breaking addition per ADR-019: nothing in App.tsx imports this yet.
// Step 11 lifts vis / locked / sun state from App.tsx and wires the panel
// into Workspace3D. The panel is purely presentational — every toggle
// dispatches a fresh record to setVis / setLocked, every slider patches sun.
//
// Real-vs-stub note (matters at Step 11, not here): of the 7 layer eyes,
// Buildings / Roads / Contours are wired into TopoModel render props at
// Step 11; Terrain / Trees / Annotations / Sections are dead bits whose
// toggle visually flips but does not affect the scene. All 7 lock toggles
// are stubs in this phase. Ground grid + Shadows render hardcoded — they
// look like toggles but onClick is a no-op (mirrors the prototype).

import type { ReactNode } from "react";
import { Icons } from "../icons";
import { Slider } from "../widgets/Slider";
import { PanelShell } from "./PanelShell";
import { useEditState } from "../../editing/useEditState";
import type { BBox } from "../../geo/types";

export type LayerId =
  | "buildings"
  | "roads"
  | "terrain"
  | "contours"
  | "trees"
  | "annotations"
  | "sections";
export type VisState = Record<LayerId, boolean>;
export type LockState = Record<LayerId, boolean>;
export type SunState = { az: number; el: number };

type DefaultPanelProps = {
  vis: VisState;
  setVis: (next: VisState) => void;
  locked: LockState;
  setLocked: (next: LockState) => void;
  sun: SunState;
  setSun: (next: SunState) => void;
};

const PROCEDURAL_SIDE_M = 100;
const SEED_ROAD_COUNT = 3;

const LAYER_ORDER: readonly LayerId[] = [
  "buildings",
  "roads",
  "terrain",
  "contours",
  "trees",
  "annotations",
  "sections",
];

const LAYER_ICONS: Record<LayerId, ReactNode> = {
  buildings: <Icons.Building size={14} />,
  roads: <Icons.Road size={14} />,
  terrain: <Icons.Terrain size={14} />,
  contours: <Icons.Layers size={14} />,
  trees: <Icons.Tree size={14} />,
  annotations: <Icons.Annotate size={14} />,
  sections: <Icons.Section size={14} />,
};

const LAYER_LABELS: Record<LayerId, string> = {
  buildings: "Buildings",
  roads: "Roads",
  terrain: "Terrain",
  contours: "Contour Lines",
  trees: "Trees & Greenery",
  annotations: "Annotations",
  sections: "Section Cuts",
};

// Duplicate of StatusBar.tsx::formatBboxCenter — extracting would touch
// StatusBar (Step 6 is non-breaking). Step 11/12 can dedupe.
function formatBboxCenter(b: BBox): string {
  const lat = (b.north + b.south) / 2;
  const lng = (b.east + b.west) / 2;
  const latStr = `${Math.abs(lat).toFixed(4)}°${lat >= 0 ? "N" : "S"}`;
  const lngStr = `${Math.abs(lng).toFixed(4)}°${lng >= 0 ? "E" : "W"}`;
  return `${latStr} ${lngStr}`;
}

export function DefaultPanel({
  vis,
  setVis,
  locked,
  setLocked,
  sun,
  setSun,
}: DefaultPanelProps) {
  const { state } = useEditState();
  const scene = state.importedScene;
  const sideW = scene ? scene.worldWidth : PROCEDURAL_SIDE_M;
  const sideH = scene ? scene.worldHeight : PROCEDURAL_SIDE_M;
  const area = sideW * sideH;
  const bboxLabel = scene?.bbox ? formatBboxCenter(scene.bbox) : "PROCEDURAL";
  const subtitle = `${bboxLabel} · ${sideW.toFixed(0)}m × ${sideH.toFixed(0)}m · ${area.toLocaleString()} m²`;

  const counts: Record<LayerId, ReactNode> = {
    buildings: state.buildings.length,
    roads: scene?.roadPaths.length ?? SEED_ROAD_COUNT,
    terrain: 1,
    contours: "1m",
    trees: scene?.trees?.length ?? 0,
    annotations: 0,
    sections: 0,
  };

  return (
    <PanelShell title="Site / Layers" subtitle={subtitle}>
      <SectionLabel
        right={
          <button
            type="button"
            onClick={() => {}}
            aria-label="Add layer"
            className="cursor-pointer text-dim"
          >
            <Icons.Plus size={12} />
          </button>
        }
      >
        Layers
      </SectionLabel>
      <div className="mb-6 flex flex-col gap-0.5">
        {LAYER_ORDER.map((id) => (
          <LayerRow
            key={id}
            id={id}
            count={counts[id]}
            visible={vis[id]}
            locked={locked[id]}
            onToggleVis={() => setVis({ ...vis, [id]: !vis[id] })}
            onToggleLock={() => setLocked({ ...locked, [id]: !locked[id] })}
          />
        ))}
      </div>

      <SectionLabel>Sun Position</SectionLabel>
      <Slider
        label="Azimuth"
        value={sun.az}
        min={0}
        max={360}
        unit="°"
        onChange={(v) => setSun({ ...sun, az: v })}
      />
      <Slider
        label="Elevation"
        value={sun.el}
        min={5}
        max={85}
        unit="°"
        onChange={(v) => setSun({ ...sun, el: v })}
      />

      <div className="my-4 h-px bg-stroke" />
      <SectionLabel>Environment</SectionLabel>
      <div className="flex flex-col gap-1.5">
        <RowToggle
          icon={<Icons.Grid size={13} />}
          label="Ground grid"
          active={false}
          onClick={() => {}}
        />
        <RowToggle
          icon={<Icons.Camera size={13} />}
          label="Shadows"
          active={true}
          onClick={() => {}}
        />
      </div>
    </PanelShell>
  );
}

function SectionLabel({
  children,
  right,
}: {
  children: ReactNode;
  right?: ReactNode;
}) {
  return (
    <div className="mb-2.5 flex items-center justify-between">
      <span className="font-mono text-[9px] uppercase tracking-[2px] text-dim">
        {children}
      </span>
      {right}
    </div>
  );
}

function LayerRow({
  id,
  count,
  visible,
  locked,
  onToggleVis,
  onToggleLock,
}: {
  id: LayerId;
  count: ReactNode;
  visible: boolean;
  locked: boolean;
  onToggleVis: () => void;
  onToggleLock: () => void;
}) {
  return (
    <div className="flex items-center gap-2 rounded px-2 py-[7px]">
      <span className="text-dim">{LAYER_ICONS[id]}</span>
      <span
        className={`flex-1 font-sans text-[12px] ${visible ? "text-hi" : "text-dim"}`}
      >
        {LAYER_LABELS[id]}
      </span>
      <span className="min-w-[18px] text-right font-mono text-[9px] text-dim">
        {count}
      </span>
      <button
        type="button"
        onClick={onToggleLock}
        aria-label={locked ? "Unlock" : "Lock"}
        aria-pressed={locked}
        className={`cursor-pointer p-1 ${locked ? "text-warm" : "text-dim-2 opacity-60"}`}
      >
        {locked ? <Icons.Lock size={12} /> : <Icons.Unlock size={12} />}
      </button>
      <button
        type="button"
        onClick={onToggleVis}
        aria-label={visible ? "Hide" : "Show"}
        aria-pressed={visible}
        className={`cursor-pointer p-1 ${visible ? "text-accent" : "text-dim-2"}`}
      >
        {visible ? <Icons.Eye size={12} /> : <Icons.EyeOff size={12} />}
      </button>
    </div>
  );
}

function RowToggle({
  icon,
  label,
  active,
  onClick,
}: {
  icon: ReactNode;
  label: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`flex w-full cursor-pointer items-center gap-2 rounded-md border px-2.5 py-2 font-mono text-[11px] tracking-[0.4px] transition-all duration-150 ${
        active
          ? "border-warm-edge bg-warm-soft text-hi"
          : "border-stroke bg-black/15 text-accent"
      }`}
    >
      <span className={`inline-flex ${active ? "text-warm" : "text-dim"}`}>
        {icon}
      </span>
      <span className="flex-1 text-left">{label}</span>
      <span
        className={`h-1.5 w-1.5 rounded-full border ${
          active ? "border-warm bg-warm" : "border-dim-2 bg-transparent"
        }`}
      />
    </button>
  );
}
