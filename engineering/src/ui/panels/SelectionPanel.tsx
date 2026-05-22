// Right-side panel shown when a building is selected. Three sections inside
// PanelShell:
//   1. Header strip — warm-soft container with name input + close button.
//   2. Geometry    — Floors + Height (read-only) + Footprint/Volume/Vertices stat box.
//   3. Footer      — Delete button.
//
// Mounted via the Default → Selection routing rule with
// `<SelectionPanel key={selectedId} id={selectedId} />` so it re-mounts when
// the user picks a different building.

import type { ReactNode } from "react";
import { Icons } from "../icons";
import { SectionLabel } from "../widgets/SectionLabel";
import { NumberField } from "../widgets/NumberField";
import { PanelShell } from "./PanelShell";
import { useEditState } from "../../editing/useEditState";
import { polygonAreaXZ } from "../../scene/geometry";

const FLOOR_HEIGHT_M = 3.2;

type SelectionPanelProps = {
  id: string;
};

export function SelectionPanel({ id }: SelectionPanelProps) {
  const { state, dispatch } = useEditState();
  const idx = state.buildings.findIndex((b) => b.id === id);
  const b = idx >= 0 ? state.buildings[idx] : null;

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

      <div className="my-4 h-px bg-stroke" />
      <div className="flex">
        <DangerBtn
          icon={<Icons.Trash size={12} />}
          label="Delete"
          onClick={() => dispatch({ type: "deleteSelected" })}
        />
      </div>
    </PanelShell>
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
