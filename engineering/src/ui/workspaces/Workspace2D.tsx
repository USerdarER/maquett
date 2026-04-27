// 2D Plan workspace — placeholder. Phase 5 ships the real plan view.
//
// Per SPEC §Step 11: "full-bleed centered placeholder with the workspace icon,
// title, and a one-line 'Coming in Phase 5' caption."
//
// Mounted by App.tsx when `tab === "2d"`. No state, no logic — pure presentation.

import { Icons } from "../icons";

export function Workspace2D() {
  return (
    <div className="flex flex-1 items-center justify-center bg-bg">
      <div className="flex flex-col items-center gap-3 rounded-md border border-stroke bg-panel-2 px-10 py-9">
        <Icons.Plan size={36} className="text-warm" />
        <span className="font-mono text-[14px] uppercase tracking-[2px] text-hi">
          2D Plan
        </span>
        <span className="font-mono text-[10px] uppercase tracking-[1px] text-dim">
          Coming in Phase 5
        </span>
      </div>
    </div>
  );
}
