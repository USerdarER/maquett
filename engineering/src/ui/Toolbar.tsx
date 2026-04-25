import { useEditState } from "../editing/useEditState";

type ToolbarProps = {
  onImport: () => void;
  isImporting: boolean;
};

export function Toolbar({ onImport, isImporting }: ToolbarProps) {
  const { state, dispatch } = useEditState();
  const selectActive = state.mode === "idle";
  const drawActive = state.mode === "draw";
  const measureActive = state.mode === "measure";
  const deleteEnabled = state.selectedId !== null;
  const selected = state.buildings.find((b) => b.id === state.selectedId) ?? null;

  const onSelect = () => {
    if (state.mode === "draw") dispatch({ type: "cancelDraw" });
    else if (state.mode === "measure") dispatch({ type: "cancelMeasure" });
  };
  const onDraw = () => {
    if (state.mode === "draw") dispatch({ type: "cancelDraw" });
    else dispatch({ type: "enterDrawMode" });
  };
  const onMeasure = () => {
    if (state.mode === "measure") dispatch({ type: "cancelMeasure" });
    else dispatch({ type: "enterMeasureMode" });
  };
  const onDelete = () => dispatch({ type: "deleteSelected" });

  return (
    <div className="absolute bottom-4 left-1/2 -translate-x-1/2 flex gap-2 items-center bg-panel/85 backdrop-blur-[8px] px-[10px] py-2 rounded-lg border border-stroke">
      <ToolbarButton
        label={isImporting ? "Importing…" : "Import"}
        icon="⊕"
        active={false}
        disabled={isImporting}
        onClick={onImport}
      />
      <Divider />
      <ToolbarButton label="Select" icon="↖" active={selectActive} onClick={onSelect} />
      <ToolbarButton label="Draw" icon="▭" active={drawActive} onClick={onDraw} />
      {drawActive && (
        <label className="flex items-center gap-[6px]">
          <span className="text-[10px] text-dim font-mono tracking-[1px]">FLOORS</span>
          <input
            type="number"
            min={1}
            max={20}
            value={state.floorCount}
            onChange={(e) => dispatch({ type: "setFloorCount", n: Number(e.target.value) })}
          />
        </label>
      )}
      <ToolbarButton label="Measure" icon="↔" active={measureActive} onClick={onMeasure} />
      <Divider />
      <ToolbarButton
        label="Delete"
        icon="✕"
        active={false}
        disabled={!deleteEnabled}
        onClick={onDelete}
        variant="danger"
      />
      {selected && (
        <div className="text-[10px] text-dim font-mono pl-2 border-l border-stroke">
          <span className="text-warm">●</span> Selected · {selected.floors} floors
        </div>
      )}
    </div>
  );
}

type ButtonProps = {
  label: string;
  icon: string;
  active: boolean;
  disabled?: boolean;
  onClick: () => void;
  variant?: "default" | "danger";
};

function ToolbarButton({ label, icon, active, disabled, onClick, variant = "default" }: ButtonProps) {
  const borderClass = active
    ? "border-warm"
    : variant === "danger" && !disabled
      ? "border-warm/35"
      : "border-stroke";
  const textClass = disabled ? "text-stroke" : active ? "text-hi" : "text-accent";
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className={`flex items-center gap-[6px] px-[10px] py-[6px] rounded-md font-mono text-[11px] tracking-[0.8px] transition-all duration-200 border ${borderClass} ${textClass} ${active ? "bg-warm-soft" : "bg-transparent"} ${disabled ? "opacity-50 cursor-not-allowed" : "cursor-pointer"}`}
    >
      <span className="text-[13px]">{icon}</span>
      <span>{label}</span>
    </button>
  );
}

function Divider() {
  return <div className="w-px h-5 bg-stroke" />;
}
