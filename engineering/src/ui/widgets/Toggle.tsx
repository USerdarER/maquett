type Props = {
  label: string;
  icon: string;
  active: boolean;
  onClick: () => void;
};

export function Toggle({ label, icon, active, onClick }: Props) {
  return (
    <button
      onClick={onClick}
      className={`flex items-center gap-2 w-full px-3 py-[10px] rounded-md cursor-pointer transition-all duration-[250ms] font-mono text-[11px] tracking-[0.5px] border ${
        active
          ? "bg-warm-soft border-warm text-hi"
          : "bg-transparent border-stroke text-dim"
      }`}
    >
      <span className="text-sm w-[18px] text-center">{icon}</span>
      <span className="flex-1 text-left">{label}</span>
      <span
        className={`w-2 h-2 rounded-full transition-all duration-[250ms] ${
          active
            ? "bg-warm shadow-[0_0_6px_var(--color-warm)]"
            : "bg-stroke"
        }`}
      />
    </button>
  );
}
