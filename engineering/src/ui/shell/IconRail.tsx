// Left icon rail (3D workspace) — 52 px column. The Select tool sits at
// the top, separated from the authoring tools by a divider; below are 9
// authoring tools split by 2 further dividers, then 2 footer items (Help,
// Preferences). Active button shows border-warm-edge + bg-warm-soft + a
// 2 px warm bar pinned at the left edge. Hover reveals a label-plus-kbd
// tooltip via CSS group-hover (no per-button useState).
//
// Visual reference: design/handoff/editorPrototype/project/src/workspace-3d.jsx
// (IconRail + RailButton, lines 5–75) and primitives.jsx (Kbd, lines 107–114).
//
// Non-breaking addition per ADR-019: nothing in App.tsx imports this yet.
// Step 11 wires it into Workspace3D. The rail is intentionally
// presentational — it emits raw `onPick(id)` clicks; the parent computes
// the toggle rule (`tool === id ? null : id`) and bridges to the reducer
// via `applyToolTransition` from toolMode.ts. Hotkey labels (V / B / E /
// R / F / P / T / A / L / S / ? / ,) are display-only — keybindings.ts
// is untouched in this phase.

import type { ReactNode } from "react";
import { Icons } from "../icons";
import type { ActiveTool } from "../toolMode";

type RailTool = {
  id: Exclude<ActiveTool, null>;
  icon: ReactNode;
  label: string;
  kbd: string;
};
type RailItem = RailTool | { divider: true };

const RAIL_TOOLS: readonly RailItem[] = [
  { id: "select", icon: <Icons.Cursor size={16} />, label: "Select", kbd: "V" },
  { divider: true },
  { id: "draw", icon: <Icons.Rect size={16} />, label: "Draw volume", kbd: "B" },
  { id: "extrude", icon: <Icons.Extrude size={16} />, label: "Extrude", kbd: "E" },
  { id: "reshape", icon: <Icons.Reshape size={16} />, label: "Reshape", kbd: "R" },
  { id: "roof", icon: <Icons.Roof size={16} />, label: "Roof", kbd: "F" },
  { divider: true },
  { id: "paint", icon: <Icons.Paint size={16} />, label: "Paint", kbd: "P" },
  { id: "terrain", icon: <Icons.Terrain size={16} />, label: "Terrain sculpt", kbd: "T" },
  { divider: true },
  { id: "annotate", icon: <Icons.Annotate size={16} />, label: "Annotate", kbd: "A" },
  { id: "measure", icon: <Icons.Measure size={16} />, label: "Measure", kbd: "L" },
  { id: "section", icon: <Icons.Section size={16} />, label: "Section cut", kbd: "S" },
];

// Help reuses the magnifying-glass icon as the prototype does — engineering's
// icons module has no dedicated Help glyph, and "find controls" reads cleanly.
const FOOTER_TOOLS: readonly RailTool[] = [
  { id: "help", icon: <Icons.Search size={16} />, label: "Controls & keys", kbd: "?" },
  { id: "settings", icon: <Icons.Settings size={16} />, label: "Preferences", kbd: "," },
];

type IconRailProps = {
  tool: ActiveTool;
  onPick: (next: ActiveTool) => void;
};

export function IconRail({ tool, onPick }: IconRailProps) {
  return (
    <div className="flex h-full w-[52px] min-w-[52px] flex-col items-center gap-1 border-r border-stroke bg-panel-2 py-2.5">
      {RAIL_TOOLS.map((item, i) =>
        "divider" in item ? (
          <div key={`d${i}`} className="my-1.5 h-px w-7 bg-stroke" />
        ) : (
          <RailButton
            key={item.id}
            item={item}
            active={tool === item.id}
            onClick={() => onPick(item.id)}
          />
        ),
      )}
      <div className="flex-1" />
      {FOOTER_TOOLS.map((item) => (
        <RailButton
          key={item.id}
          item={item}
          active={tool === item.id}
          onClick={() => onPick(item.id)}
        />
      ))}
    </div>
  );
}

function RailButton({
  item,
  active,
  onClick,
}: {
  item: RailTool;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <div className="group relative">
      <button
        type="button"
        onClick={onClick}
        aria-pressed={active}
        aria-label={item.label}
        className={`flex h-9 w-9 cursor-pointer items-center justify-center rounded-md border transition-all duration-100 ${
          active
            ? "border-warm-edge bg-warm-soft text-hi"
            : "border-transparent text-accent hover:bg-[rgba(255,255,255,0.04)]"
        }`}
      >
        {item.icon}
      </button>
      {active && (
        <span className="pointer-events-none absolute bottom-2 left-[-1px] top-2 w-[2px] rounded-[1px] bg-warm" />
      )}
      <div className="pointer-events-none absolute left-11 top-2 z-[100] flex items-center gap-2 whitespace-nowrap rounded border border-stroke bg-panel px-2.5 py-1.5 opacity-0 shadow-[0_4px_14px_rgba(0,0,0,0.4)] transition-opacity duration-100 group-hover:opacity-100">
        <span className="font-sans text-[11px] text-hi">{item.label}</span>
        <span className="inline-block min-w-4 rounded-[3px] border border-stroke bg-[rgba(0,0,0,0.3)] px-1.5 py-px text-center font-mono text-[9px] text-dim">
          {item.kbd}
        </span>
      </div>
    </div>
  );
}
