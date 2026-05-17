// Default right panel (3D workspace) — shown when nothing is selected and
// no tool is active. Three sections inside PanelShell: Sun (Time-of-day +
// Season bars), Layers (9 rows with eye + lock toggles), and Environment
// (Ground grid + Shadows row toggles, both stub). Sun sits at the top
// per issue #219 — it's a quick scene-wide adjustment, so it reads
// better above the longer Layers list.
//
// Visual reference: design/handoff/editorPrototype/project/src/panel-properties.jsx
// (DefaultPanel, lines 75–109; LayerRow 42–72) and primitives.jsx
// (SectionLabel 3–14, RowToggle 22–44).
//
// Sun input flow: SunControls is a controlled widget. It receives
// `sun.timeOfDay` + `sun.dayOfYear` from this panel and dispatches
// change callbacks that patch the App-level SunInput state. Workspace3D
// derives `(az, el)` from that input plus the imported site's centre
// lat/lng via `scene/sunPosition.ts::computeSunPosition` and feeds the
// derived pair to TopoModel. The legacy Azimuth/Elevation sliders were
// removed once the time-and-season pair could express the same range
// of shadow studies.
//
// Real-vs-stub note: all 7 layer eyes are wired to scene groups —
// Buildings / Roads / Contours at Step 11; Terrain / Trees in the
// follow-up fix (issue #96); Greenery (parks) / Water through their
// own landscape subgroups. All 7 lock toggles remain stubs in this
// phase. Ground grid + Shadows render hardcoded — they look like
// toggles but onClick is a no-op (mirrors the prototype).

import type { ReactNode } from "react";
import { Icons } from "../icons";
import { SectionLabel } from "../widgets/SectionLabel";
import { RowToggle } from "../widgets/RowToggle";
import { SunControls } from "../widgets/SunControls";
import { PanelShell } from "./PanelShell";
import { useEditState } from "../../editing/useEditState";
import { theme, themeHex } from "../../theme";
import type { SunInput } from "../../scene/sunPosition";

// ADR-040: Landmarks and Monuments fold back into the Buildings layer; only
// Walls and Plazas remain promoted to first-class layer rows. The remaining
// modifier flags (Roof shapes / Terrain hug) stay import-only — they bake
// into building geometry, so they have no separable scene object to attach
// a visibility toggle to. (Courtyards was promoted out of the flags entirely
// in ADR-039 — always on now.)
export type LayerId =
  | "buildings"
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

type DefaultPanelProps = {
  vis: VisState;
  setVis: (next: VisState) => void;
  locked: LockState;
  setLocked: (next: LockState) => void;
  sun: SunInput;
  setSun: (next: SunInput) => void;
};

// Order: structural cluster first (buildings → walls), then transport
// (roads), surfaces sitting on terrain (plazas), ground systems (terrain →
// contours), planted/natural (trees → parks), and water last. Mirrors the
// existing top-down "what to see" mental model.
const LAYER_ORDER: readonly LayerId[] = [
  "buildings",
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
  walls: "Walls",
  roads: "Roads",
  plazas: "Plazas",
  terrain: "Terrain",
  contours: "Contour Lines",
  trees: "Trees",
  parks: "Greenery",
  water: "Water",
};

// Swatch colour per layer — the actual scene-material colour, not a UI
// token, so the panel reflects what the geometry renders with. Sources:
// buildings/walls materialCache, roads roads.ts, plazas/parks/water/trees
// landscape.ts, terrain/contours terrain.ts. Trees use the foliage tint
// (the dominant mass); the trunk is a minor accent. Color *editing* is a
// separate feature — see follow-up issue.
const LAYER_COLORS: Record<LayerId, number> = {
  buildings: theme.building,
  walls: theme.wallBase,
  roads: theme.road,
  plazas: theme.plazaSurface,
  terrain: theme.terrain,
  contours: theme.contour,
  trees: theme.tree,
  parks: theme.park,
  water: theme.water,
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

  // ADR-040: every imported building (generic / historic / religious /
  // landmark / tower) plus standalone monument markers (memorials, obelisks)
  // contributes to the single Buildings count.
  const buildingCount =
    state.buildings.length + (scene.monuments?.length ?? 0);

  const counts: Record<LayerId, ReactNode> = {
    buildings: buildingCount,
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
    <PanelShell title="Site / Layers">
      <SunControls
        timeOfDay={sun.timeOfDay}
        dayOfYear={sun.dayOfYear}
        onTimeChange={(n) => setSun({ ...sun, timeOfDay: n })}
        onDayChange={(n) => setSun({ ...sun, dayOfYear: n })}
      />

      <div className="my-4 h-px bg-stroke" />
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
  const colorHex = themeHex(LAYER_COLORS[id]);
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
      <span
        className={`h-3 w-3 shrink-0 rounded-[3px] border border-stroke ${visible ? "" : "opacity-40"}`}
        style={{ background: colorHex }}
        title={colorHex}
      />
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

