type Props = {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (n: number) => void;
  unit?: string;
  /**
   * Optional step. When omitted, the browser default (1) is used. Added at
   * Phase 3 Step 8 — Extrude / Reshape / Roof / Terrain tool panels need
   * fractional snap (0.05–0.1 m). Existing call sites (Default panel
   * azimuth/elevation, Selection panel window-ratio) leave it unset.
   */
  step?: number;
};

export function Slider({ label, value, min, max, onChange, unit = "", step }: Props) {
  const pct = ((value - min) / (max - min)) * 100;
  return (
    <div className="mb-4">
      <div className="flex justify-between mb-[5px]">
        <span className="text-[10px] text-dim uppercase tracking-[1.5px] font-mono">{label}</span>
        <span className="text-[11px] text-hi font-mono font-semibold">
          {value}
          {unit}
        </span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full h-[3px] appearance-none rounded-sm outline-none cursor-pointer"
        style={{
          background: `linear-gradient(to right, var(--color-warm) ${pct}%, var(--color-stroke) ${pct}%)`,
        }}
      />
    </div>
  );
}
