// Top-right viewport overlay — three pill groups stacked vertically:
//
//   [PERSP | ORTHO]
//   [ISO | TOP | F | S]
//   [Frame all]
//
// Pure presentational component. Camera state lives in `cameraControls.ts`
// (the handle exposes `setProjection` / `animateToView` / `frameAll`); the
// parent at Step 11 (Workspace3D) bridges the handle to these props.
//
// Visual reference: design/handoff/editorPrototype/project/src/workspace-3d.jsx
// (ViewportControls + TipBtn, lines 108–200).
//
// Non-breaking addition per ADR-019: nothing in App.tsx imports this yet.
// Step 11 wires it into Workspace3D.
//
// Tooltips use CSS `group-hover` to match Step 5's IconRail pattern (no
// per-button useState). `activeView` is null on cold load — first preset
// click sets it; orbiting via mouse-drag does NOT clear it (matches
// prototype). TipBtn / FrameAllBtn stay file-local — single consumer.

import type { ReactNode } from "react";
import { Icons } from "../icons";

export type Projection = "persp" | "ortho";
export type ViewPreset = "iso" | "top" | "front" | "side";

type Props = {
  projection: Projection;
  setProjection: (kind: Projection) => void;
  /** Currently highlighted preset. `null` when no preset has been picked yet. */
  activeView: ViewPreset | null;
  onView: (view: ViewPreset) => void;
  onFrameAll: () => void;
  previewMode: boolean;
  onTogglePreview: () => void;
};

const VIEW_PRESETS: ReadonlyArray<{ id: ViewPreset; label: string; tip: string }> = [
  { id: "iso",   label: "ISO", tip: "Isometric — 3/4 angled view" },
  { id: "top",   label: "TOP", tip: "Top-down plan view" },
  { id: "front", label: "F",   tip: "Front elevation" },
  { id: "side",  label: "S",   tip: "Side elevation" },
];

export function ViewportControls({
  projection,
  setProjection,
  activeView,
  onView,
  onFrameAll,
  previewMode,
  onTogglePreview,
}: Props) {
  return (
    <div
      className={`absolute top-3.5 right-3.5 flex flex-col items-end gap-2 transition-opacity duration-[var(--chrome-slide-duration)] ease-[cubic-bezier(0.4,0,0.2,1)] ${
        previewMode ? "pointer-events-none opacity-0" : "pointer-events-auto opacity-100"
      }`}
    >
      <PillGroup>
        <TipBtn
          active={projection === "persp"}
          onClick={() => setProjection("persp")}
          tip="Perspective — natural depth, foreshortens distance"
        >
          PERSP
        </TipBtn>
        <TipBtn
          active={projection === "ortho"}
          onClick={() => setProjection("ortho")}
          tip="Orthographic — parallel projection, true sizes"
        >
          ORTHO
        </TipBtn>
      </PillGroup>
      <PillGroup>
        {VIEW_PRESETS.map((v) => (
          <TipBtn
            key={v.id}
            active={activeView === v.id}
            onClick={() => onView(v.id)}
            tip={v.tip}
          >
            {v.label}
          </TipBtn>
        ))}
      </PillGroup>
      <div className="flex gap-1">
        <FrameAllBtn onClick={onFrameAll} />
        <PreviewBtn active={previewMode} onClick={onTogglePreview} />
      </div>
    </div>
  );
}

function PillGroup({ children }: { children: ReactNode }) {
  return (
    <div className="flex gap-0.5 rounded-md border border-stroke bg-panel/85 p-1 backdrop-blur-[8px]">
      {children}
    </div>
  );
}

function TipBtn({
  active,
  onClick,
  tip,
  children,
}: {
  active: boolean;
  onClick: () => void;
  tip: string;
  children: ReactNode;
}) {
  return (
    <div className="group relative">
      <button
        type="button"
        onClick={onClick}
        aria-pressed={active}
        className={`cursor-pointer rounded border px-2.5 py-[5px] font-mono text-[10px] tracking-[1px] transition-colors ${
          active
            ? "border-warm-edge bg-warm-soft text-hi"
            : "border-transparent bg-transparent text-dim hover:text-accent"
        }`}
      >
        {children}
      </button>
      <span className="pointer-events-none absolute left-1/2 top-[calc(100%+6px)] z-[100] -translate-x-1/2 whitespace-nowrap rounded border border-stroke bg-panel px-2.5 py-[5px] font-sans text-[11px] text-hi opacity-0 shadow-[0_4px_14px_rgba(0,0,0,0.4)] transition-opacity group-hover:opacity-100">
        {tip}
      </span>
    </div>
  );
}

function FrameAllBtn({ onClick }: { onClick: () => void }) {
  return (
    <div className="group relative">
      <button
        type="button"
        onClick={onClick}
        aria-label="Frame all"
        className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-md border border-stroke bg-panel/85 text-accent backdrop-blur-[8px] hover:text-hi"
      >
        <Icons.Reset size={14} />
      </button>
      <span className="pointer-events-none absolute right-[calc(100%+8px)] top-1/2 z-[100] -translate-y-1/2 whitespace-nowrap rounded border border-stroke bg-panel px-2.5 py-[5px] font-mono text-[10px] tracking-[1px] text-hi opacity-0 shadow-[0_4px_14px_rgba(0,0,0,0.4)] transition-opacity group-hover:opacity-100">
        FRAME ALL
      </span>
    </div>
  );
}

function PreviewBtn({ active, onClick }: { active: boolean; onClick: () => void }) {
  // Tooltip is anchored below the button (not to the left like FrameAll) so
  // the two side-by-side tooltips don't collide when both are visible. Active
  // pill style matches TipBtn's pressed state, since the rest of the cluster
  // fades out during preview — this is the user's only visual cue that
  // preview is on.
  return (
    <div className="group relative">
      <button
        type="button"
        onClick={onClick}
        aria-label="Preview"
        aria-pressed={active}
        className={`flex h-8 w-8 cursor-pointer items-center justify-center rounded-md border backdrop-blur-[8px] ${
          active
            ? "border-warm-edge bg-warm-soft text-hi"
            : "border-stroke bg-panel/85 text-accent hover:text-hi"
        }`}
      >
        <Icons.Eye size={14} />
      </button>
      <span className="pointer-events-none absolute top-[calc(100%+6px)] left-1/2 z-[100] -translate-x-1/2 whitespace-nowrap rounded border border-stroke bg-panel px-2.5 py-[5px] font-mono text-[10px] tracking-[1px] text-hi opacity-0 shadow-[0_4px_14px_rgba(0,0,0,0.4)] transition-opacity group-hover:opacity-100">
        PREVIEW · P
      </span>
    </div>
  );
}
