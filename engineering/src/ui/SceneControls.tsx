import clsx from "clsx";
import { theme, themeHex } from "../theme";
import { Slider } from "./widgets/Slider";
import { Toggle } from "./widgets/Toggle";

type Props = {
  showBuildings: boolean;
  setShowBuildings: (v: boolean) => void;
  showRoads: boolean;
  setShowRoads: (v: boolean) => void;
  showContours: boolean;
  setShowContours: (v: boolean) => void;
  lightAngle: number;
  setLightAngle: (n: number) => void;
  lightElevation: number;
  setLightElevation: (n: number) => void;
  buildingCount: number;
};

const LEGEND_ITEMS = [
  { color: themeHex(theme.terrain), label: "Terrain surface" },
  { color: themeHex(theme.contour), label: "1m contour interval" },
  { color: themeHex(theme.road), label: "Road network" },
  { color: themeHex(theme.building), label: "Building volumes" },
  { color: "var(--color-warm)", label: "Selected building" },
];

const SECTION_LABEL = "text-[9px] text-dim uppercase tracking-[2px] font-mono";

export function SceneControls({
  showBuildings,
  setShowBuildings,
  showRoads,
  setShowRoads,
  showContours,
  setShowContours,
  lightAngle,
  setLightAngle,
  lightElevation,
  setLightElevation,
  buildingCount,
}: Props) {
  return (
    <div className="w-[260px] min-w-[260px] h-full flex flex-col overflow-hidden bg-panel border-r border-stroke">
      <div className="px-[18px] pt-5 pb-4 border-b border-stroke">
        <div className="text-[11px] font-bold tracking-[3px] text-hi font-mono">MAQUETT</div>
        <div className="text-[9px] text-dim mt-1 font-mono tracking-[1px]">
          100m × 100m · 10,000 m² · 1m contours
        </div>
      </div>

      <div className="flex-1 overflow-auto px-4 py-[18px]">
        <div className={clsx(SECTION_LABEL, "mb-[10px]")}>Visibility</div>
        <div className="flex flex-col gap-[6px] mb-6">
          <Toggle label="Buildings" icon="▣" active={showBuildings} onClick={() => setShowBuildings(!showBuildings)} />
          <Toggle label="Roads" icon="═" active={showRoads} onClick={() => setShowRoads(!showRoads)} />
          <Toggle label="Contour Lines" icon="◎" active={showContours} onClick={() => setShowContours(!showContours)} />
        </div>

        <div className={clsx(SECTION_LABEL, "mb-3")}>Sun Position</div>
        <Slider label="Azimuth" value={lightAngle} min={0} max={360} onChange={setLightAngle} unit="°" />
        <Slider label="Elevation" value={lightElevation} min={5} max={85} onChange={setLightElevation} unit="°" />

        <div className="mt-5 p-[14px] bg-black/15 rounded-md border border-stroke">
          <div className={clsx(SECTION_LABEL, "mb-[10px]")}>Legend</div>
          {LEGEND_ITEMS.map((item) => (
            <div key={item.label} className="flex items-center gap-2 mb-[6px]">
              <span
                className="w-3 h-3 rounded-sm border border-stroke shrink-0"
                style={{ background: item.color }}
              />
              <span className="text-[10px] text-dim font-mono">{item.label}</span>
            </div>
          ))}
        </div>

        <div className="mt-4 p-[14px] bg-black/10 rounded-md border border-stroke">
          <div className={clsx(SECTION_LABEL, "mb-2")}>Controls</div>
          <div className="text-[10px] text-dim font-mono leading-[1.8]">
            Left drag → Orbit
            <br />
            Right drag → Pan
            <br />
            Scroll → Zoom
            <br />
            Click → Select building
            <br />
            Delete → Remove selected
          </div>
        </div>
      </div>

      <div className="px-4 py-3 border-t border-stroke bg-black/20">
        <div className="flex justify-between items-center">
          <span className="text-[9px] text-dim font-mono">{buildingCount} buildings</span>
          <span className="text-[8px] text-warm font-mono">● prototype</span>
        </div>
      </div>
    </div>
  );
}
