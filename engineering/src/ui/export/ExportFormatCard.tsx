// One row in the format picker. Visual port of
// design/handoff/editorPrototype/project/src/workspace-export.jsx
// `FormatCard` (lines 43–79) in Tailwind, using the project's design tokens.
//
// Active = warm border + soft warm background + check icon. Inactive = stroke
// border + faint dark background. The 44 × 44 extension badge on the left
// shows `.obj` / `.skp` / etc. as monospace.

import type { ExportFormat } from "../../export/types";
import { Icons } from "../icons";

type Props = {
  fmt: ExportFormat;
  active: boolean;
  onClick: () => void;
};

export function ExportFormatCard({ fmt, active, onClick }: Props) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`flex w-full cursor-pointer items-center gap-3.5 rounded-md border px-4 py-3.5 text-left transition-all duration-100 ${
        active
          ? "border-warm-edge bg-warm-soft text-hi"
          : "border-stroke bg-black/15 text-accent hover:bg-black/25"
      }`}
    >
      <div
        className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-md border ${
          active
            ? "border-warm-edge bg-warm/20 text-warm"
            : "border-stroke bg-black/30 text-accent"
        }`}
      >
        <span className="font-mono text-[11px] font-semibold tracking-[0.5px]">
          {fmt.extLabel}
        </span>
      </div>
      <div className="min-w-0 flex-1">
        <div
          className={`font-sans text-[13px] ${active ? "text-hi" : "text-accent"}`}
        >
          {fmt.name}
        </div>
        <div className="mt-0.5 font-mono text-[10px] tracking-[0.5px] text-dim">
          {fmt.desc}
        </div>
      </div>
      <span className="shrink-0 rounded-sm border border-stroke bg-black/20 px-1.5 py-0.5 font-mono text-[9px] tracking-[1px] text-dim">
        {fmt.estSize}
      </span>
      {active && <Icons.Check size={14} className="shrink-0 text-warm" />}
    </button>
  );
}
