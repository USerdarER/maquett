// Mono-cap row-toggle: icon + label + small dot pill. Used everywhere a panel
// renders a list of binary or single-pick options (Default panel Environment
// section; every Tool panel's Mode / Constraints / Options groups). Promoted
// from DefaultPanel at Phase 3 Step 8.
//
// Visual reference: design/handoff/editorPrototype/project/src/primitives.jsx
// (RowToggle, lines 22–44).

import type { ReactNode } from "react";

type Props = {
  icon: ReactNode;
  label: string;
  active: boolean;
  onClick: () => void;
};

export function RowToggle({ icon, label, active, onClick }: Props) {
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
