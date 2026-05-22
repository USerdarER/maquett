// Right panel shown when activeTool === "draw". Floors is real: reads
// state.floorCount and dispatches setFloorCount. The card below lists the
// click-to-place keybindings.

import { NumberField } from "../../widgets/NumberField";
import { KeybindingCard } from "../../widgets/KeybindingCard";
import { SectionLabel } from "../../widgets/SectionLabel";
import { PanelShell } from "../PanelShell";
import { useEditState } from "../../../editing/useEditState";

const DRAW_KEYS = [
  { label: "Place corner 1", kbd: "Click" },
  { label: "Place corner 2", kbd: "Click" },
  { label: "Cancel", kbd: "Esc" },
] as const;

export function DrawPanel() {
  const { state, dispatch } = useEditState();

  return (
    <PanelShell title="Draw Volume" subtitle="2 CLICKS TO PLACE FOOTPRINT">
      <SectionLabel>Defaults</SectionLabel>
      <div className="mb-4">
        <NumberField
          label="Floors"
          value={state.floorCount}
          onChange={(n) => dispatch({ type: "setFloorCount", n })}
        />
      </div>

      <div className="my-4 h-px bg-stroke" />
      <KeybindingCard rows={DRAW_KEYS} />
    </PanelShell>
  );
}
