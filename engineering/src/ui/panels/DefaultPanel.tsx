// Default right panel (3D workspace) — shown when nothing is selected and
// no tool is active. Three sections inside PanelShell: Layers (7 rows with
// eye + lock toggles), Sun position (Azimuth + Elevation sliders), and
// Environment (Ground grid + Shadows row toggles, both stub).
//
// Visual reference: design/handoff/editorPrototype/project/src/panel-properties.jsx
// (DefaultPanel, lines 75–109; LayerRow 42–72) and primitives.jsx
// (SectionLabel 3–14, RowToggle 22–44).
//
// Non-breaking addition per ADR-019: nothing in App.tsx imports this yet.
// Step 11 lifts vis / locked / sun state from App.tsx and wires the panel
// into Workspace3D. The panel is purely presentational — every toggle
// dispatches a fresh record to setVis / setLocked, every slider patches sun.
//
// Real-vs-stub note: all 7 layer eyes are wired to scene groups —
// Buildings / Roads / Contours at Step 11; Terrain / Trees in the
// follow-up fix (issue #96); Greenery (parks) / Water through their
// own landscape subgroups. All 7 lock toggles remain stubs in this
// phase. Ground grid + Shadows render hardcoded — they look like
// toggles but onClick is a no-op (mirrors the prototype).

import type { ReactNode } from "react";
import { Icons } from "../icons";
import { Slider } from "../widgets/Slider";
import { SectionLabel } from "../widgets/SectionLabel";
import { RowToggle } from "../widgets/RowToggle";
import { PanelShell } from "./PanelShell";
import { useEditState } from "../../editing/useEditState";
import { formatBboxCenter } from "../format";
import { isLandmarkKind, isTowerKind } from "../../scene/buildings";

// ADR-038: the 4 detail-flag features that produce separable scene objects
// (Landmarks, Monuments, Walls, Plazas) graduate from import-only flags to
// first-class layer rows so they can be toggled independently of Buildings
// and Greenery. The remaining modifier flags (Roof shapes / Terrain hug)
// remain import-only — they bake into building geometry, so they have no
// separable scene object to attach a visibility toggle to. (Courtyards
// was promoted out of the flags entirely in ADR-039 — always on now.)
export type LayerId =
  | "buildings"
  | "landmarks"
  | "monuments"
  | "walls"
  | "roads"
  | "plazas"
  | "terrain"
  | "contours"
  | "trees"
  | "parks"
  | "water";
export type VisState = Record<LayerId, boolean>;
export type LockState = Record<LayerId, boolean>;
export type SunState = { az: number; el: number };

type DefaultPanelProps = {
  vis: VisState;
  setVis: (next: VisState) => void;
  locked: LockState;
  setLocked: (next: LockState) => void;
  sun: SunState;
  setSun: (next: SunState) => void;
};

// Order: structural cluster first (buildings → walls), then transport
// (roads), surfaces sitting on terrain (plazas), ground systems (terrain →
// contours), planted/natural (trees → parks), and water last. Mirrors the
// existing top-down "what to see" mental model.
const LAYER_ORDER: readonly LayerId[] = [
  "buildings",
  "landmarks",
  "monuments",
  "walls",
  "roads",
  "plazas",
  "terrain",
  "contours",
  "trees",
  "parks",
  "water",
];

const LAYER_ICONS: Record<LayerId, ReactNode> = {
  buildings: <Icons.Building size={14} />,
  landmarks: <Icons.Roof size={14} />,
  monuments: <Icons.Annotate size={14} />,
  walls: <Icons.Section size={14} />,
  roads: <Icons.Road size={14} />,
  plazas: <Icons.Plan size={14} />,
  terrain: <Icons.Terrain size={14} />,
  contours: <Icons.Layers size={14} />,
  trees: <Icons.Tree size={14} />,
  parks: <Icons.Terrain size={14} />,
  water: <Icons.Map size={14} />,
};

const LAYER_LABELS: Record<LayerId, string> = {
  buildings: "Buildings",
  landmarks: "Landmarks",
  monuments: "Monuments",
  walls: "Walls",
  roads: "Roads",
  plazas: "Plazas",
  terrain: "Terrain",
  contours: "Contour Lines",
  trees: "Trees",
  parks: "Greenery",
  water: "Water",
};

export function DefaultPanel({
  vis,
  setVis,
  locked,
  setLocked,
  sun,
  setSun,
}: DefaultPanelProps) {
  const { state } = useEditState();
  // DefaultPanel mounts inside the editor branch of App.tsx, which only
  // renders once `state.importedScene` is non-null (Phase 5 / ADR-025).
  const scene = state.importedScene;
  if (!scene) return null;

  const sideW = scene.worldWidth;
  const sideH = scene.worldHeight;
  const area = sideW * sideH;
  const bboxLabel = formatBboxCenter(scene.bbox);
  const subtitle = `${bboxLabel} · ${sideW.toFixed(0)}m × ${sideH.toFixed(0)}m · ${area.toLocaleString()} m²`;

  // ADR-038: counts split by Building.kind so the Buildings row reports only
  // generic buildings, Landmarks groups historic/religious/landmark kinds,
  // and Monuments combines tower-kind buildings with the standalone monument
  // markers (memorials, obelisks). Buildings created by the Draw tool have
  // no `kind` set and route to Buildings (generic) by default. Predicates
  // are imported from `scene/buildings.ts` so the panel and the TopoModel
  // partition can never disagree on what counts as a landmark or a tower.
  const genericBuildingCount = state.buildings.filter(
    (b) => !isLandmarkKind(b.kind) && !isTowerKind(b.kind),
  ).length;
  const landmarkBuildingCount = state.buildings.filter((b) =>
    isLandmarkKind(b.kind),
  ).length;
  const towerBuildingCount = state.buildings.filter((b) =>
    isTowerKind(b.kind),
  ).length;
  const monumentMarkerCount = scene.monuments?.length ?? 0;

  const counts: Record<LayerId, ReactNode> = {
    buildings: genericBuildingCount,
    landmarks: landmarkBuildingCount,
    monuments: monumentMarkerCount + towerBuildingCount,
    walls: scene.walls?.length ?? 0,
    roads: scene.roadPaths.length,
    plazas: scene.landscape?.filter((a) => a.kind === "plaza").length ?? 0,
    terrain: 1,
    contours: "1m",
    trees: scene.trees?.length ?? 0,
    parks: scene.landscape?.filter((a) => a.kind === "park").length ?? 0,
    water: scene.landscape?.filter((a) => a.kind === "water").length ?? 0,
  };

  return (
    <PanelShell title="Site / Layers" subtitle={subtitle}>
      <SectionLabel
        right={
          <button
            type="button"
            onClick={() => {}}
            aria-label="Add layer"
            className="cursor-pointer text-dim"
          >
            <Icons.Plus size={12} />
          </button>
        }
      >
        Layers
      </SectionLabel>
      <div className="mb-6 flex flex-col gap-0.5">
        {LAYER_ORDER.map((id) => (
          <LayerRow
            key={id}
            id={id}
            count={counts[id]}
            visible={vis[id]}
            locked={locked[id]}
            onToggleVis={() => setVis({ ...vis, [id]: !vis[id] })}
            onToggleLock={() => setLocked({ ...locked, [id]: !locked[id] })}
          />
        ))}
      </div>

      <SectionLabel>Sun Position</SectionLabel>
      <Slider
        label="Azimuth"
        value={sun.az}
        min={0}
        max={360}
        unit="°"
        onChange={(v) => setSun({ ...sun, az: v })}
      />
      <Slider
        label="Elevation"
        value={sun.el}
        min={5}
        max={85}
        unit="°"
        onChange={(v) => setSun({ ...sun, el: v })}
      />

      <div className="my-4 h-px bg-stroke" />
      <SectionLabel>Environment</SectionLabel>
      <div className="flex flex-col gap-1.5">
        <RowToggle
          icon={<Icons.Grid size={13} />}
          label="Ground grid"
          active={false}
          onClick={() => {}}
        />
        <RowToggle
          icon={<Icons.Camera size={13} />}
          label="Shadows"
          active={true}
          onClick={() => {}}
        />
      </div>
    </PanelShell>
  );
}

function LayerRow({
  id,
  count,
  visible,
  locked,
  onToggleVis,
  onToggleLock,
}: {
  id: LayerId;
  count: ReactNode;
  visible: boolean;
  locked: boolean;
  onToggleVis: () => void;
  onToggleLock: () => void;
}) {
  return (
    <div className="flex items-center gap-2 rounded px-2 py-[7px]">
      <span className="text-dim">{LAYER_ICONS[id]}</span>
      <span
        className={`flex-1 font-sans text-[12px] ${visible ? "text-hi" : "text-dim"}`}
      >
        {LAYER_LABELS[id]}
      </span>
      <span className="min-w-[18px] text-right font-mono text-[9px] text-dim">
        {count}
      </span>
      <button
        type="button"
        onClick={onToggleLock}
        aria-label={locked ? "Unlock" : "Lock"}
        aria-pressed={locked}
        className={`cursor-pointer p-1 ${locked ? "text-warm" : "text-dim-2 opacity-60"}`}
      >
        {locked ? <Icons.Lock size={12} /> : <Icons.Unlock size={12} />}
      </button>
      <button
        type="button"
        onClick={onToggleVis}
        aria-label={visible ? "Hide" : "Show"}
        aria-pressed={visible}
        className={`cursor-pointer p-1 ${visible ? "text-accent" : "text-dim-2"}`}
      >
        {visible ? <Icons.Eye size={12} /> : <Icons.EyeOff size={12} />}
      </button>
    </div>
  );
}

