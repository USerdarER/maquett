// Mono-cap section heading shared across the Default / Selection / Tool panels.
// Optional `right` slot for an inline action button. Promoted from DefaultPanel
// + SelectionPanel at Phase 3 Step 8 — every panel has multiple SectionLabels
// and the duplicated inline copies were costing ~35 sites.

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
