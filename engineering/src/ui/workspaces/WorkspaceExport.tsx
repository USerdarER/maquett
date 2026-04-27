// Export workspace — placeholder. Phase 4 ships the real export pipeline
// (glTF / STL / PNG / SVG / PDF).
//
// Per SPEC §Step 11: "full-bleed centered placeholder with the workspace icon,
// title, and a one-line 'Coming in Phase 4' caption."
//
// Mounted by App.tsx when `tab === "export"`. No state, no logic.

import { Icons } from "../icons";

export function WorkspaceExport() {
  return (
    <div className="flex flex-1 items-center justify-center bg-bg">
      <div className="flex flex-col items-center gap-3 rounded-md border border-stroke bg-panel-2 px-10 py-9">
        <Icons.Export size={36} className="text-warm" />
        <span className="font-mono text-[14px] uppercase tracking-[2px] text-hi">
          Export
        </span>
        <span className="font-mono text-[10px] uppercase tracking-[1px] text-dim">
          Coming in Phase 4
        </span>
      </div>
    </div>
  );
}
