// Mono-cap section heading shared across the Default / Selection / Tool panels.
// Optional `right` slot for inline action buttons (e.g. the Plus button next to
// "Layers" on the Default panel). Promoted from DefaultPanel + SelectionPanel
// at Phase 3 Step 8 — every tool panel has multiple SectionLabels and the
// duplicated inline copies were costing ~35 sites.
//
// Visual reference: design/handoff/editorPrototype/project/src/primitives.jsx
// (SectionLabel, lines 3–14).

import type { ReactNode } from "react";

type Props = {
  children: ReactNode;
  right?: ReactNode;
};

export function SectionLabel({ children, right }: Props) {
  return (
    <div className="mb-2.5 flex items-center justify-between">
      <span className="font-mono text-[9px] uppercase tracking-[2px] text-dim">
        {children}
      </span>
      {right}
    </div>
  );
}
