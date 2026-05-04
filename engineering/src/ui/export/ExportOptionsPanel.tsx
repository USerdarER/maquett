// Right column of the Export workspace. Header (format name + desc), then
// the per-format option block, then a pinned action bar at the bottom with
// filename input + content summary + EXPORT button.
//
// In Phase 4 slices 1 + 2 the reachable formats are OBJ + SketchUp (Collada
// under the hood); both share the MeshOptions block. IFC / 2D-CAD / image
// blocks remain stubbed out pending their respective format wires.

import type { ExportFormat, GeometryFlags } from "../../export/types";
import { Icons } from "../icons";
import { MeshOptions } from "./MeshOptions";
import type { MeshDecorativeState } from "./meshOptionsState";

type Props = {
  fmt: ExportFormat;
  filename: string;
  setFilename: (next: string) => void;
  geometry: GeometryFlags;
  setGeometry: (next: GeometryFlags) => void;
  includeMaterials: boolean;
  setIncludeMaterials: (next: boolean) => void;
  meshDecorative: MeshDecorativeState;
  setMeshDecorative: (next: MeshDecorativeState) => void;
  buildingCount: number;
  canExport: boolean;
  onExport: () => void;
};

export function ExportOptionsPanel({
  fmt,
  filename,
  setFilename,
  geometry,
  setGeometry,
  includeMaterials,
  setIncludeMaterials,
  meshDecorative,
  setMeshDecorative,
  buildingCount,
  canExport,
  onExport,
}: Props) {
  // Whether to render the mesh-options block. OBJ + SketchUp use it today;
  // FBX / glTF / STL are coded against (their writers are deferred). Once
  // IFC / DXF / etc. come back online, this dispatch picks the right block
  // per fmt.id.
  const isMeshFormat =
    fmt.id === "obj" ||
    fmt.id === "fbx" ||
    fmt.id === "gltf" ||
    fmt.id === "stl" ||
    fmt.id === "skp";

  return (
    <aside className="flex w-[320px] shrink-0 flex-col border-l border-stroke bg-panel">
      {/* Scrollable options body */}
      <div className="flex-1 overflow-auto p-4">
        <div className="mb-1 font-mono text-[10px] font-semibold uppercase tracking-[2px] text-hi">
          {fmt.name} options
        </div>
        <div className="mb-[18px] font-mono text-[9px] uppercase tracking-[1px] text-dim">
          {fmt.desc}
        </div>

        {isMeshFormat && (
          <MeshOptions
            geometry={geometry}
            setGeometry={setGeometry}
            includeMaterials={includeMaterials}
            setIncludeMaterials={setIncludeMaterials}
            decorative={meshDecorative}
            setDecorative={setMeshDecorative}
          />
        )}
      </div>

      {/* Pinned action bar — filename + summary + EXPORT button. The
          design pins this in the centre column under a preview canvas; this
          phase drops the centre and pins it here instead, so the panel
          retains the same affordances without rearranging the page. */}
      <div className="border-t border-stroke bg-panel-2 p-4">
        <div className="mb-1.5 font-mono text-[9px] tracking-[1.5px] text-dim">
          FILENAME
        </div>
        <div className="mb-3 flex items-center gap-1.5">
          <input
            type="text"
            value={filename}
            onChange={(e) => setFilename(e.target.value)}
            spellCheck={false}
            className="min-w-0 flex-1 rounded border border-stroke bg-black/20 px-2 py-1.5 font-mono text-[12px] text-hi outline-none"
          />
          <span className="shrink-0 font-mono text-[12px] text-warm">
            {fmt.extLabel}
          </span>
        </div>

        <div className="mb-3 rounded border border-stroke bg-black/20 px-2.5 py-1.5 font-mono text-[10px] leading-[1.5] tracking-[0.5px] text-dim">
          <div>
            Size · <span className="text-accent">{fmt.estSize}</span>
          </div>
          <div>
            {buildingCount} {buildingCount === 1 ? "building" : "buildings"}
          </div>
        </div>

        <button
          type="button"
          onClick={onExport}
          disabled={!canExport}
          className={`flex w-full items-center justify-center gap-2 rounded-md border px-4 py-2.5 font-mono text-[11px] font-semibold tracking-[1px] transition-all duration-100 ${
            canExport
              ? "cursor-pointer border-warm bg-warm text-[#1b1b22] hover:brightness-110"
              : "cursor-not-allowed border-stroke bg-black/20 text-dim"
          }`}
        >
          <Icons.Download size={14} />
          <span>EXPORT</span>
        </button>
      </div>
    </aside>
  );
}
