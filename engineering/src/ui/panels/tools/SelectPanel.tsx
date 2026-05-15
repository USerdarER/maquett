// Right panel shown when activeTool === "select". Two states share the
// same tab slot so the user doesn't lose tab context when they pick or
// deselect a building:
//   - selectedId === null → SELECTION cheat-sheet card (Click / Esc / Del),
//                           matching the rows already in HelpPanel.
//   - selectedId !== null → delegates to SelectionPanel for the full
//                           geometry / roof / material / façade / footer
//                           controls. Re-keyed by id so its stub useStates
//                           re-init when the user picks a different
//                           building (per the SelectionPanel mount contract).
//
// Selection in this codebase is gated on mode === "select"
// (useSceneInteraction.ts:64), so when this panel mounts the user is in
// the right mode by construction — no extra mode check needed here.

import { useEditState } from "../../../editing/useEditState";
import { KeybindingCard } from "../../widgets/KeybindingCard";
import { SectionLabel } from "../../widgets/SectionLabel";
import { PanelShell } from "../PanelShell";
import { SelectionPanel } from "../SelectionPanel";

const SELECTION_KEYS = [
  { label: "Select building", kbd: "Click" },
  { label: "Clear selection", kbd: "Esc" },
  { label: "Delete selected", kbd: "Del" },
] as const;

export function SelectPanel() {
  const { state } = useEditState();
  const selectedId = state.selectedId;
  if (selectedId != null) {
    return <SelectionPanel key={selectedId} id={selectedId} />;
  }
  return (
    <PanelShell title="Selection">
      <SectionLabel>Selection</SectionLabel>
      <KeybindingCard rows={SELECTION_KEYS} />
    </PanelShell>
  );
}
