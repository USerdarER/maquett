// Right panel shown when activeTool === "help". **Real, static.** Cheat
// sheet of camera + selection + draw + measure + tool hotkeys, organised
// into five sections.
//
// Letter-key tool hotkeys (B / E / R / F / P / T / A / L / S / ? / `,`) are
// **display-only** in this phase — see SPEC §"Step 5 — Left icon rail (3D)".
// HelpPanel renders them as discoverability hints; no `keybindings.ts`
// extension. The ones actually wired today are: Esc (cancel/deselect),
// Delete (delete selected building), and the camera-orbit / pan / zoom
// gestures attached in `cameraControls.ts`.
//
// The prototype lacks a HelpPanel so the contents below are synthesised from
// the rail's tool list + `cameraControls` + the existing Esc/Delete
// keybindings. Section cards mirror the prototype's KeybindingCard shape.

import { KeybindingCard } from "../../widgets/KeybindingCard";
import { SectionLabel } from "../../widgets/SectionLabel";
import { PanelShell } from "../PanelShell";

const CAMERA_KEYS = [
  { label: "Orbit", kbd: "Left-drag" },
  { label: "Pan", kbd: "Right-drag" },
  { label: "Zoom", kbd: "Wheel" },
] as const;

const SELECTION_KEYS = [
  { label: "Select building", kbd: "Click" },
  { label: "Clear selection", kbd: "Esc" },
  { label: "Delete selected", kbd: "Del" },
] as const;

const DRAW_KEYS = [
  { label: "Place corner", kbd: "Click" },
  { label: "Cancel", kbd: "Esc" },
] as const;

const MEASURE_KEYS = [
  { label: "Place point", kbd: "Click" },
  { label: "Exit", kbd: "Esc" },
] as const;

const TOOL_KEYS = [
  { label: "Draw volume", kbd: "B" },
  { label: "Extrude", kbd: "E" },
  { label: "Reshape", kbd: "R" },
  { label: "Roof", kbd: "F" },
  { label: "Paint", kbd: "P" },
  { label: "Terrain sculpt", kbd: "T" },
  { label: "Annotate", kbd: "A" },
  { label: "Measure", kbd: "L" },
  { label: "Section cut", kbd: "S" },
  { label: "Help", kbd: "?" },
  { label: "Preferences", kbd: "," },
] as const;

export function HelpPanel() {
  return (
    <PanelShell title="Help" subtitle="CONTROLS · KEYS">
      <SectionLabel>Camera</SectionLabel>
      <KeybindingCard rows={CAMERA_KEYS} />
      <div className="h-3.5" />

      <SectionLabel>Selection</SectionLabel>
      <KeybindingCard rows={SELECTION_KEYS} />
      <div className="h-3.5" />

      <SectionLabel>Draw</SectionLabel>
      <KeybindingCard rows={DRAW_KEYS} />
      <div className="h-3.5" />

      <SectionLabel>Measure</SectionLabel>
      <KeybindingCard rows={MEASURE_KEYS} />
      <div className="h-3.5" />

      <SectionLabel>Tools</SectionLabel>
      <KeybindingCard rows={TOOL_KEYS} />
    </PanelShell>
  );
}
