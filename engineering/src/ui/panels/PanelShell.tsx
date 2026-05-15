// Generic right-column shell — 296 px aside with a header (mono-cap title or
// tab strip + optional subtitle) and a scrollable body. Used by DefaultPanel,
// SelectionPanel, and ToolPanel.
//
// Two render modes, switched via PanelShellContext:
//
//   bare === false (default)
//     Renders the full <aside> + <header> + scrollable body. Used when the
//     panel is the top-level right-column content (SelectionPanel today, and
//     TabbedRightPanel — which itself owns the outer aside).
//
//   bare === true
//     Renders only the body (no aside, no header, no scroll container). The
//     outer container is responsible for the shell. TabbedRightPanel sets
//     this so the leaf panels (DefaultPanel, the per-tool panels) can keep
//     their existing `<PanelShell title=...>...</PanelShell>` wrappers
//     without drawing a second nested aside inside a tab.
//
// Visual reference: design/handoff/editorPrototype/project/src/panel-properties.jsx
// (PanelShell, lines 19–40).

import { createContext, useContext } from "react";
import type { ReactNode } from "react";
import { Tabs } from "../widgets/Tabs";
import type { Tab } from "../widgets/Tabs";

type PanelShellContextValue = { bare: boolean };

const PanelShellContext = createContext<PanelShellContextValue>({
  bare: false,
});

export function PanelShellProvider({
  bare,
  children,
}: {
  bare: boolean;
  children: ReactNode;
}) {
  return (
    <PanelShellContext.Provider value={{ bare }}>
      {children}
    </PanelShellContext.Provider>
  );
}

type PanelShellProps = {
  title: string;
  subtitle?: string;
  children: ReactNode;
  // When `tabs` is non-empty, the header renders the tab strip in place of
  // the title text. Active tab + change callback must also be supplied.
  tabs?: readonly Tab[];
  activeTab?: string;
  onTabChange?: (id: string) => void;
};

export function PanelShell({
  title,
  subtitle,
  children,
  tabs,
  activeTab,
  onTabChange,
}: PanelShellProps) {
  const { bare } = useContext(PanelShellContext);

  if (bare) {
    return <>{children}</>;
  }

  const hasTabs = tabs && tabs.length > 0 && activeTab && onTabChange;

  return (
    <aside className="flex h-full w-[296px] min-w-[296px] flex-col overflow-hidden border-l border-stroke bg-panel">
      <header className="border-b border-stroke px-4 pb-3 pt-3.5">
        {hasTabs ? (
          <Tabs tabs={tabs} activeId={activeTab} onChange={onTabChange} />
        ) : (
          <div className="font-mono text-[10px] font-semibold uppercase tracking-[2px] text-hi">
            {title}
          </div>
        )}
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
