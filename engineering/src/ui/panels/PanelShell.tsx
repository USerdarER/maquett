// Generic right-column shell — 296 px aside with a header (mono-cap title +
// optional subtitle) and a scrollable body. Used by DefaultPanel today and
// by SelectionPanel / ToolPanel in later steps.
//
// Visual reference: design/handoff/editorPrototype/project/src/panel-properties.jsx
// (PanelShell, lines 19–40).
//
// Non-breaking addition per ADR-019: nothing in App.tsx imports this yet.
// Step 11 wires it into Workspace3D alongside the rail and viewport controls.

import type { ReactNode } from "react";

type PanelShellProps = {
  title: string;
  subtitle?: string;
  children: ReactNode;
};

export function PanelShell({ title, subtitle, children }: PanelShellProps) {
  return (
    <aside className="flex h-full w-[296px] min-w-[296px] flex-col overflow-hidden border-l border-stroke bg-panel">
      <header className="border-b border-stroke px-4 pb-3 pt-3.5">
        <div className="font-mono text-[10px] font-semibold uppercase tracking-[2px] text-hi">
          {title}
        </div>
        {subtitle && (
          <div className="mt-1 font-mono text-[9px] tracking-[1px] text-dim">
            {subtitle}
          </div>
        )}
      </header>
      <div className="flex-1 overflow-y-auto p-4">{children}</div>
    </aside>
  );
}
