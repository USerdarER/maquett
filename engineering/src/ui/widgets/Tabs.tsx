// Mono-cap tab strip used in the right-panel header. Active tab gets a warm
// underline; inactive tabs are dim. Reuses the same typography as
// SectionLabel so it visually replaces the panel title without changing the
// header rhythm. Controlled component — parent owns the active id.

type Tab = { id: string; label: string };

type TabsProps = {
  tabs: readonly Tab[];
  activeId: string;
  onChange: (id: string) => void;
};

export function Tabs({ tabs, activeId, onChange }: TabsProps) {
  return (
    <div className="flex items-end gap-4">
      {tabs.map((t) => {
        const active = t.id === activeId;
        return (
          <button
            key={t.id}
            type="button"
            onClick={() => onChange(t.id)}
            aria-pressed={active}
            className={`cursor-pointer border-b-[2px] pb-1 font-mono text-[10px] uppercase tracking-[2px] transition-colors duration-100 ${
              active
                ? "border-warm-edge text-hi"
                : "border-transparent text-dim hover:text-accent"
            }`}
          >
            {t.label}
          </button>
        );
      })}
    </div>
  );
}

export type { Tab };
