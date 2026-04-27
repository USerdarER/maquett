// Stacked label + boxed numeric input. Used by Selection panel (Floors,
// Height read-only) and tool panels (DrawPanel Floors + Floor-h, ExtrudePanel
// Snap step, ReshapePanel snap step, etc.). Promoted from SelectionPanel at
// Phase 3 Step 8.
//
// Visual reference: design/handoff/editorPrototype/project/src/primitives.jsx
// (NumberField, lines 61–72).

type Props = {
  label: string;
  value: number;
  onChange?: (n: number) => void;
  suffix?: string;
  readOnly?: boolean;
};

export function NumberField({ label, value, onChange, suffix, readOnly }: Props) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="font-mono text-[10px] uppercase tracking-[1px] text-dim">
        {label}
      </span>
      <div className="flex items-center gap-1 rounded border border-stroke bg-black/20 px-2 py-1.5">
        <input
          type="number"
          value={value}
          readOnly={readOnly}
          onChange={
            readOnly ? undefined : (e) => onChange?.(Number(e.target.value))
          }
          className={`w-full bg-transparent font-mono text-[12px] outline-none ${
            readOnly ? "cursor-default text-dim" : "text-hi"
          }`}
        />
        {suffix && (
          <span className="font-mono text-[10px] text-dim">{suffix}</span>
        )}
      </div>
    </label>
  );
}
