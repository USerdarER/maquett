// Right-side panel shown when a building is selected. Six sections inside
// PanelShell:
//   1. Header strip — warm-soft container with name input + close button.
//   2. Geometry    — Floors + Height (read-only) + Footprint/Volume/Vertices stat box.
//   3. Roof        — 4-button picker (Flat / Gable / Hip / Spire) with mini-SVG thumbs.
//   4. Material    — 5-row list with color/gradient swatches.
//   5. Façade      — Windows + Entrances buttons + Window-ratio slider.
//   6. Footer      — Delete + Duplicate buttons.
//
// Visual reference: design/handoff/editorPrototype/project/src/panel-properties.jsx
// (SelectionPanel 134–242, BUILDING_DATA 112–122, RoofIcon 124–132) and
// primitives.jsx (SectionLabel 3–14, NumberField 61–72).
//
// Non-breaking addition per ADR-019: nothing in App.tsx imports this yet.
// Step 11 mounts it via the Default → Selection routing rule.
//
// Real / stub split (matters at Step 11, not here):
//   REAL: Name input, Floors number field, Height read-only display,
//         derived Footprint/Volume/Vertices, Close (deselect), Delete.
//   STUB: Roof picker, Material picker, Windows/Entrances buttons,
//         Window-ratio slider, Duplicate. Each updates only local UI state
//         (or no-ops for Duplicate); none touches the reducer.
//
// Step 11 mount contract: `<SelectionPanel key={selectedId} id={selectedId}/>`.
// The key forces a re-mount when the user picks a different building so the
// stub-field useStates re-initialise to their defaults. Without the key, the
// new building would inherit the previous one's roof/material picks.

import { useState, type ReactNode } from "react";
import { Icons } from "../icons";
import { Slider } from "../widgets/Slider";
import { PanelShell } from "./PanelShell";
import { useEditState } from "../../editing/useEditState";

const FLOOR_HEIGHT_M = 3.2;

type RoofKind = "flat" | "gable" | "hip" | "spire";
type MaterialId = "concrete-light" | "concrete-dark" | "brick" | "glass" | "wood";

const ROOF_KINDS: readonly RoofKind[] = ["flat", "gable", "hip", "spire"];

type Material = { id: MaterialId; label: string; swatch: string };
const MATERIALS: readonly Material[] = [
  { id: "concrete-light", label: "Concrete · light", swatch: "#f5f2ed" },
  { id: "concrete-dark", label: "Concrete · dark", swatch: "#bbb5aa" },
  { id: "brick", label: "Brick", swatch: "#c89478" },
  {
    id: "glass",
    label: "Glass · clear",
    swatch: "linear-gradient(135deg,#b8d8e8 0%,#e6f0f5 100%)",
  },
  { id: "wood", label: "Timber", swatch: "#a87d54" },
];

// Duplicate of buildings.ts::polygonAreaXZ (private). Step 11/12 can dedupe.
function polygonAreaXZ(ring: Array<[number, number]>): number {
  let a = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    a += (ring[j][0] + ring[i][0]) * (ring[j][1] - ring[i][1]);
  }
  return Math.abs(a) / 2;
}

type SelectionPanelProps = {
  id: string;
};

export function SelectionPanel({ id }: SelectionPanelProps) {
  const { state, dispatch } = useEditState();
  const idx = state.buildings.findIndex((b) => b.id === id);
  const b = idx >= 0 ? state.buildings[idx] : null;

  // Stubs — local UI state only (resets via key={id} re-mount at Step 11).
  const [roof, setRoof] = useState<RoofKind>("flat");
  const [material, setMaterial] = useState<MaterialId>("concrete-light");
  const [windowRatio, setWindowRatio] = useState(45);
  const [windowsActive, setWindowsActive] = useState(false);
  const [entrancesActive, setEntrancesActive] = useState(false);

  if (!b) return null;

  const fallbackName = `Building #${idx + 1}`;
  const displayedName = b.name ?? fallbackName;
  const totalH = b.height ?? b.floors * FLOOR_HEIGHT_M;
  const footprintArea =
    b.footprint && b.footprint.length >= 3
      ? polygonAreaXZ(b.footprint)
      : b.w * b.d;
  const volume = footprintArea * totalH;
  const vertexCount = b.footprint?.length ?? 4;
  const subtitle = `BUILDING · ID ${id.slice(0, 8).toUpperCase()}`;

  return (
    <PanelShell title="Selection" subtitle={subtitle}>
      <div className="mb-[18px] flex items-center gap-2.5 rounded-md border border-warm-edge bg-warm-soft px-3 py-2.5">
        <span className="h-2 w-2 rounded-full bg-warm" />
        <input
          type="text"
          value={displayedName}
          onChange={(e) =>
            dispatch({ type: "renameBuilding", id, name: e.target.value })
          }
          aria-label="Building name"
          className="flex-1 border-0 bg-transparent p-0 font-sans text-[13px] text-hi outline-none"
        />
        <button
          type="button"
          onClick={() => dispatch({ type: "deselect" })}
          aria-label="Close selection"
          className="cursor-pointer p-1 text-dim"
        >
          <Icons.Close size={12} />
        </button>
      </div>

      <SectionLabel>Geometry</SectionLabel>
      <div className="mb-4 grid grid-cols-2 gap-2.5">
        <NumberField
          label="Floors"
          value={b.floors}
          onChange={(n) => dispatch({ type: "setBuildingFloors", id, n })}
        />
        <NumberField
          label="Height"
          value={Number(totalH.toFixed(1))}
          suffix="m"
          readOnly
        />
      </div>
      <div className="mb-5 grid grid-cols-2 gap-x-4 gap-y-2 rounded border border-stroke bg-black/20 px-3 py-2.5 font-mono text-[10px] text-dim">
        <span>Footprint</span>
        <span className="text-right text-accent">
          {footprintArea.toFixed(0)} m²
        </span>
        <span>Volume</span>
        <span className="text-right text-accent">
          {volume.toLocaleString(undefined, { maximumFractionDigits: 0 })} m³
        </span>
        <span>Vertices</span>
        <span className="text-right text-accent">{vertexCount}</span>
      </div>

      <SectionLabel>Roof</SectionLabel>
      <div className="mb-5 grid grid-cols-4 gap-1.5">
        {ROOF_KINDS.map((k) => (
          <button
            key={k}
            type="button"
            onClick={() => setRoof(k)}
            aria-pressed={roof === k}
            aria-label={`${k} roof`}
            className={`flex cursor-pointer flex-col items-center gap-1.5 rounded px-1 py-2.5 ${
              roof === k
                ? "border border-warm-edge bg-warm-soft"
                : "border border-stroke bg-black/15"
            }`}
          >
            <RoofIcon kind={k} active={roof === k} />
            <span
              className={`font-mono text-[9px] uppercase tracking-[1px] ${
                roof === k ? "text-warm" : "text-dim"
              }`}
            >
              {k}
            </span>
          </button>
        ))}
      </div>

      <SectionLabel>Material</SectionLabel>
      <div className="mb-5 flex flex-col gap-1">
        {MATERIALS.map((m) => (
          <button
            key={m.id}
            type="button"
            onClick={() => setMaterial(m.id)}
            aria-pressed={material === m.id}
            aria-label={m.label}
            className={`flex cursor-pointer items-center gap-2.5 rounded px-2 py-1.5 ${
              material === m.id
                ? "border border-warm-edge bg-warm-soft"
                : "border border-transparent"
            }`}
          >
            <span
              className="h-4 w-4 rounded-[3px] border border-stroke"
              style={{ background: m.swatch }}
            />
            <span
              className={`flex-1 text-left font-sans text-[12px] ${
                material === m.id ? "text-hi" : "text-accent"
              }`}
            >
              {m.label}
            </span>
            {material === m.id && <Icons.Check size={12} />}
          </button>
        ))}
      </div>

      <SectionLabel>Façade</SectionLabel>
      <div className="mb-5 flex flex-col gap-1.5">
        <div className="grid grid-cols-2 gap-1.5">
          <FacadeBtn
            icon={<Icons.Window size={14} />}
            label="Windows"
            active={windowsActive}
            onClick={() => setWindowsActive((v) => !v)}
          />
          <FacadeBtn
            icon={<Icons.Door size={14} />}
            label="Entrances"
            active={entrancesActive}
            onClick={() => setEntrancesActive((v) => !v)}
          />
        </div>
        <Slider
          label="Window ratio"
          value={windowRatio}
          min={0}
          max={90}
          unit="%"
          onChange={setWindowRatio}
        />
      </div>

      <div className="my-4 h-px bg-stroke" />
      <div className="flex gap-1.5">
        <DangerBtn
          icon={<Icons.Trash size={12} />}
          label="Delete"
          onClick={() => dispatch({ type: "deleteSelected" })}
        />
        <DangerBtn
          icon={<Icons.Copy size={12} />}
          label="Duplicate"
          onClick={() => {}}
        />
      </div>
    </PanelShell>
  );
}

function SectionLabel({ children }: { children: ReactNode }) {
  return (
    <div className="mb-2.5 flex items-center justify-between">
      <span className="font-mono text-[9px] uppercase tracking-[2px] text-dim">
        {children}
      </span>
    </div>
  );
}

function NumberField({
  label,
  value,
  onChange,
  suffix,
  readOnly,
}: {
  label: string;
  value: number;
  onChange?: (n: number) => void;
  suffix?: string;
  readOnly?: boolean;
}) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="font-mono text-[10px] uppercase tracking-[1px] text-dim">
        {label}
      </span>
      <div className="flex items-center gap-1 rounded border border-stroke bg-black/20 px-2 py-1.5">
        <input
          type="number"
          value={value}
          readOnly={readOnly}
          onChange={
            readOnly
              ? undefined
              : (e) => onChange?.(Number(e.target.value))
          }
          className={`w-full bg-transparent font-mono text-[12px] outline-none ${
            readOnly ? "cursor-default text-dim" : "text-hi"
          }`}
        />
        {suffix && (
          <span className="font-mono text-[10px] text-dim">{suffix}</span>
        )}
      </div>
    </label>
  );
}

function RoofIcon({ kind, active }: { kind: RoofKind; active: boolean }) {
  const stroke = active ? "var(--color-warm)" : "var(--color-accent)";
  return (
    <svg
      width="36"
      height="22"
      viewBox="0 0 36 22"
      fill="none"
      stroke={stroke}
      strokeWidth="1.2"
    >
      {kind === "flat" && (
        <>
          <path d="M4 6 L32 6" />
          <path d="M6 6 L6 18 L30 18 L30 6" />
        </>
      )}
      {kind === "gable" && (
        <>
          <path d="M4 10 L18 3 L32 10" />
          <path d="M6 10 L6 18 L30 18 L30 10" />
        </>
      )}
      {kind === "hip" && (
        <>
          <path d="M4 11 L12 5 L24 5 L32 11" />
          <path d="M6 11 L6 18 L30 18 L30 11" />
        </>
      )}
      {kind === "spire" && (
        <>
          <path d="M18 2 L12 11 L24 11 Z" />
          <path d="M14 11 L14 18 L22 18 L22 11" />
        </>
      )}
    </svg>
  );
}

function FacadeBtn({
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
      className={`flex cursor-pointer items-center gap-2 rounded border px-2.5 py-2 font-mono text-[10px] uppercase tracking-[0.5px] ${
        active
          ? "border-warm-edge bg-warm-soft text-hi"
          : "border-stroke bg-black/15 text-accent"
      }`}
    >
      <span className={`inline-flex ${active ? "text-warm" : "text-dim"}`}>
        {icon}
      </span>
      <span>{label}</span>
    </button>
  );
}

function DangerBtn({
  icon,
  label,
  onClick,
}: {
  icon: ReactNode;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded border border-stroke bg-transparent px-2.5 py-2 font-mono text-[10px] uppercase tracking-[0.5px] text-accent"
    >
      <span className="inline-flex">{icon}</span>
      <span>{label}</span>
    </button>
  );
}
