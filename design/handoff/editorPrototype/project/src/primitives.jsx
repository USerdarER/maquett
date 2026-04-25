// Shared primitives: section labels, slim toggles, sliders, panels, divider.

const SectionLabel = ({ children, right }) => (
  <div style={{
    display: "flex", justifyContent: "space-between", alignItems: "center",
    margin: "0 0 10px 0",
  }}>
    <span style={{
      fontFamily: "var(--font-mono)", fontSize: 9, letterSpacing: 2,
      textTransform: "uppercase", color: "var(--dim)",
    }}>{children}</span>
    {right}
  </div>
);

const Divider = ({ vertical }) => (
  vertical
    ? <div style={{ width: 1, height: 16, background: "var(--stroke)" }}/>
    : <div style={{ height: 1, background: "var(--stroke)", margin: "16px 0" }}/>
);

const RowToggle = ({ icon, label, active, onClick, badge }) => (
  <button onClick={onClick}
    style={{
      display: "flex", alignItems: "center", gap: 8,
      width: "100%", padding: "8px 10px", borderRadius: 6,
      border: `1px solid ${active ? "var(--warm-edge)" : "var(--stroke)"}`,
      background: active ? "var(--warm-soft)" : "rgba(0,0,0,0.15)",
      color: active ? "var(--hi)" : "var(--accent)",
      fontFamily: "var(--font-mono)", fontSize: 11, letterSpacing: 0.4,
      cursor: "pointer", transition: "all .15s ease",
    }}>
    <span style={{ color: active ? "var(--warm)" : "var(--dim)", display: "inline-flex" }}>{icon}</span>
    <span style={{ flex: 1, textAlign: "left" }}>{label}</span>
    {badge != null && (
      <span style={{ fontSize: 9, color: "var(--dim)" }}>{badge}</span>
    )}
    <span style={{
      width: 6, height: 6, borderRadius: "50%",
      background: active ? "var(--warm)" : "transparent",
      border: `1px solid ${active ? "var(--warm)" : "var(--dim-2)"}`,
    }}/>
  </button>
);

const Slider = ({ label, value, min, max, step = 1, unit, onChange }) => (
  <div style={{ marginBottom: 14 }}>
    <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 6 }}>
      <span style={{ fontFamily: "var(--font-mono)", fontSize: 10, color: "var(--dim)", letterSpacing: 1 }}>
        {label.toUpperCase()}
      </span>
      <span style={{ fontFamily: "var(--font-mono)", fontSize: 10, color: "var(--hi)" }}>
        {value}{unit || ""}
      </span>
    </div>
    <input type="range" min={min} max={max} step={step} value={value}
      onChange={(e) => onChange(Number(e.target.value))}/>
  </div>
);

const NumberField = ({ label, value, onChange, suffix, width = 64 }) => (
  <label style={{ display: "flex", alignItems: "center", gap: 8 }}>
    <span style={{ fontFamily: "var(--font-mono)", fontSize: 10, color: "var(--dim)", letterSpacing: 1 }}>
      {label.toUpperCase()}
    </span>
    <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
      <input type="number" value={value} onChange={(e) => onChange(Number(e.target.value))}
        style={{ width }}/>
      {suffix && <span style={{ fontFamily: "var(--font-mono)", fontSize: 10, color: "var(--dim)" }}>{suffix}</span>}
    </div>
  </label>
);

// 28x28 icon button — used in icon rail & top-right cluster
const IconBtn = ({ icon, active, disabled, onClick, title, danger, large }) => {
  const size = large ? 36 : 28;
  return (
    <button onClick={onClick} disabled={disabled} title={title}
      style={{
        width: size, height: size, borderRadius: 6,
        display: "inline-flex", alignItems: "center", justifyContent: "center",
        border: `1px solid ${active ? "var(--warm-edge)" : "transparent"}`,
        background: active ? "var(--warm-soft)" : "transparent",
        color: disabled ? "var(--dim-2)" : danger ? "var(--danger)"
          : active ? "var(--hi)" : "var(--accent)",
        cursor: disabled ? "not-allowed" : "pointer",
        transition: "all .12s ease",
      }}
      onMouseEnter={(e) => { if (!disabled && !active) e.currentTarget.style.background = "rgba(255,255,255,0.04)"; }}
      onMouseLeave={(e) => { if (!disabled && !active) e.currentTarget.style.background = "transparent"; }}>
      {icon}
    </button>
  );
};

const Pill = ({ children, color = "dim" }) => (
  <span style={{
    display: "inline-flex", alignItems: "center", gap: 4,
    padding: "2px 6px", borderRadius: 3,
    fontFamily: "var(--font-mono)", fontSize: 9, letterSpacing: 0.5,
    color: color === "warm" ? "var(--warm)" : "var(--dim)",
    background: color === "warm" ? "var(--warm-soft)" : "rgba(0,0,0,0.2)",
    border: `1px solid ${color === "warm" ? "var(--warm-edge)" : "var(--stroke)"}`,
  }}>{children}</span>
);

const Kbd = ({ children }) => (
  <span style={{
    display: "inline-block", padding: "1px 5px",
    fontFamily: "var(--font-mono)", fontSize: 9, color: "var(--dim)",
    background: "rgba(0,0,0,0.3)", border: "1px solid var(--stroke)",
    borderRadius: 3, minWidth: 16, textAlign: "center",
  }}>{children}</span>
);

Object.assign(window, { SectionLabel, Divider, RowToggle, Slider, NumberField, IconBtn, Pill, Kbd });
