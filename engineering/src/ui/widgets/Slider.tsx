type Props = {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (n: number) => void;
  unit?: string;
};

export function Slider({ label, value, min, max, onChange, unit = "" }: Props) {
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
