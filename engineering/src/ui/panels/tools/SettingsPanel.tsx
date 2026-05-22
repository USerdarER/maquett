// Right panel shown when activeTool === "settings". The Appearance radio is
// the only preference: it writes `<html data-theme>` + localStorage via
// `useAppearance()`. The Phase 3 stub inputs were removed in ADR-053.

import { SectionLabel } from "../../widgets/SectionLabel";
import { PanelShell } from "../PanelShell";
import { useAppearance } from "../../appearance";

export function SettingsPanel() {
  const [appearance, setAppearance] = useAppearance();

  return (
    <PanelShell title="Preferences" subtitle="APPEARANCE">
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
    </PanelShell>
  );
}
