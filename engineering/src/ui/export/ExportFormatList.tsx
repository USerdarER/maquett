// Left column of the Export workspace. Header + grouped format cards.
// Filtered against VISIBLE_FORMAT_IDS so this phase shows OBJ + SketchUp;
// the design's 4 groups and 11 formats are coded against and unlock as
// each pipeline lands.
//
// Visual reference: design/handoff/editorPrototype/project/src/workspace-export.jsx
// (left aside, lines 263–300).

import type { ExportFormatGroup, ExportFormatId } from "../../export/types";
import { Icons } from "../icons";
import { ExportFormatCard } from "./ExportFormatCard";

type Props = {
  groups: ExportFormatGroup[];
  selected: ExportFormatId;
  onSelect: (id: ExportFormatId) => void;
};

export function ExportFormatList({ groups, selected, onSelect }: Props) {
  return (
    <aside className="flex w-[360px] shrink-0 flex-col overflow-auto border-r border-stroke bg-panel px-5 pb-6 pt-5">
      <div className="mb-1 font-mono text-[11px] font-semibold uppercase tracking-[2px] text-hi">
        Export
      </div>
      <div className="mb-[22px] font-mono text-[9px] tracking-[1px] text-dim">
        PICK A FORMAT · CONFIGURE · DOWNLOAD
      </div>

      {groups.map((g) => (
        <div key={g.id} className="mb-[22px]">
          <div className="mb-2.5 flex items-center gap-2 text-dim">
            <GroupIcon name={g.iconName} />
            <span className="font-mono text-[9px] uppercase tracking-[2px]">
              {g.label}
            </span>
            <div className="h-px flex-1 bg-stroke" />
          </div>
          <div className="flex flex-col gap-1.5">
            {g.formats.map((fmt) => (
              <ExportFormatCard
                key={fmt.id}
                fmt={fmt}
                active={selected === fmt.id}
                onClick={() => onSelect(fmt.id)}
              />
            ))}
          </div>
        </div>
      ))}
    </aside>
  );
}

function GroupIcon({ name }: { name: ExportFormatGroup["iconName"] }) {
  const Icon = Icons[name];
  return <Icon size={13} />;
}
