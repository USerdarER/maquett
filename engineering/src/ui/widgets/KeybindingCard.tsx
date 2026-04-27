// Dark cheat-sheet card listing label/key pairs. Used at the bottom of most
// tool panels (DrawPanel, ExtrudePanel, ReshapePanel, RoofPanel, TerrainPanel,
// MeasurePanel) and as the body of HelpPanel.
//
// Visual reference: design/handoff/editorPrototype/project/src/panel-properties.jsx
// (the inline `<div style={{ padding: "10px 12px", background: "rgba(0,0,0,0.2)", … }}>`
// blocks repeated ~7 times in ToolPanel cases — extracted at Phase 3 Step 8).

import { Kbd } from "./Kbd";

type Row = {
  label: string;
  kbd: string;
};

type Props = {
  rows: readonly Row[];
};

export function KeybindingCard({ rows }: Props) {
  return (
    <div className="rounded border border-stroke bg-black/20 px-3 py-2.5 font-mono text-[10px] leading-[1.7] text-dim">
      {rows.map((r) => (
        <div key={r.label} className="flex items-center justify-between">
          <span>{r.label}</span>
          <Kbd>{r.kbd}</Kbd>
        </div>
      ))}
    </div>
  );
}
