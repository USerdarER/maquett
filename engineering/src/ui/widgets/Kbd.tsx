// Single-key chip used inside KeybindingCard rows. Display-only; mirrors the
// prototype's `Kbd` primitive verbatim.
//
// Visual reference: design/handoff/editorPrototype/project/src/primitives.jsx
// (Kbd, lines 107–114).

import type { ReactNode } from "react";

type Props = {
  children: ReactNode;
};

export function Kbd({ children }: Props) {
  return (
    <span className="inline-block min-w-4 rounded-[3px] border border-stroke bg-surface-raised px-[5px] py-px text-center font-mono text-[9px] text-accent">
      {children}
    </span>
  );
}
