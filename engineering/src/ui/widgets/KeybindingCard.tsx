// Dark cheat-sheet card listing label/key pairs. Used at the bottom of the
// DrawPanel and MeasurePanel tool panels and as the body of HelpPanel.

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
    <div className="rounded border border-stroke bg-panel-2 px-3 py-2.5 font-mono text-[10px] leading-[1.7] text-dim">
      {rows.map((r) => (
        <div key={r.label} className="flex items-center justify-between">
          <span>{r.label}</span>
          <Kbd>{r.kbd}</Kbd>
        </div>
      ))}
    </div>
  );
}
