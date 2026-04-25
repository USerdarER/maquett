// Right-side properties panel — context-driven.
// Shows Layers + Visibility by default; building props when a building is selected;
// tool-specific knobs when a creation tool is active.

const { useState } = React;

const LAYERS = [
  { id: "buildings", icon: <I.Building size={14}/>, label: "Buildings", count: 9 },
  { id: "roads", icon: <I.Road size={14}/>, label: "Roads", count: 3 },
  { id: "terrain", icon: <I.Terrain size={14}/>, label: "Terrain", count: 1 },
  { id: "contours", icon: <I.Layers size={14}/>, label: "Contour Lines", count: "1m" },
  { id: "trees", icon: <I.Tree size={14}/>, label: "Trees & Greenery", count: 16 },
  { id: "annotations", icon: <I.Annotate size={14}/>, label: "Annotations", count: 0 },
  { id: "sections", icon: <I.Section size={14}/>, label: "Section Cuts", count: 0 },
];

const PROPS_WIDTH = 296;

const PanelShell = ({ children, title, subtitle }) => (
  <aside style={{
    width: PROPS_WIDTH, minWidth: PROPS_WIDTH, height: "100%",
    display: "flex", flexDirection: "column",
    background: "var(--panel)", borderLeft: "1px solid var(--stroke)",
    overflow: "hidden",
  }}>
    <header style={{ padding: "14px 16px 12px", borderBottom: "1px solid var(--stroke)" }}>
      <div style={{
        fontFamily: "var(--font-mono)", fontSize: 10, letterSpacing: 2,
        textTransform: "uppercase", color: "var(--hi)", fontWeight: 600,
      }}>{title}</div>
      {subtitle && (
        <div style={{
          fontFamily: "var(--font-mono)", fontSize: 9, color: "var(--dim)",
          letterSpacing: 1, marginTop: 4,
        }}>{subtitle}</div>
      )}
    </header>
    <div style={{ flex: 1, overflowY: "auto", padding: "16px" }}>{children}</div>
  </aside>
);

const LayerRow = ({ layer, visible, locked, onToggleVis, onToggleLock, expanded, onExpand }) => (
  <div style={{
    display: "flex", alignItems: "center", gap: 8,
    padding: "7px 8px", borderRadius: 4,
    background: expanded ? "rgba(212,165,116,0.06)" : "transparent",
    border: `1px solid ${expanded ? "var(--warm-edge)" : "transparent"}`,
    cursor: "pointer",
  }}
    onClick={onExpand}>
    <span style={{ color: "var(--dim)" }}>{layer.icon}</span>
    <span style={{
      flex: 1, fontFamily: "var(--font-sans)", fontSize: 12,
      color: visible ? "var(--hi)" : "var(--dim)",
    }}>{layer.label}</span>
    <span style={{ fontFamily: "var(--font-mono)", fontSize: 9, color: "var(--dim)", minWidth: 18, textAlign: "right" }}>
      {layer.count}
    </span>
    <button onClick={(e) => { e.stopPropagation(); onToggleLock(); }}
      style={{
        padding: 4, color: locked ? "var(--warm)" : "var(--dim-2)",
        opacity: locked ? 1 : 0.6,
      }} title={locked ? "Unlock" : "Lock"}>
      {locked ? <I.Lock size={12}/> : <I.Unlock size={12}/>}
    </button>
    <button onClick={(e) => { e.stopPropagation(); onToggleVis(); }}
      style={{ padding: 4, color: visible ? "var(--accent)" : "var(--dim-2)" }}
      title={visible ? "Hide" : "Show"}>
      {visible ? <I.Eye size={12}/> : <I.EyeOff size={12}/>}
    </button>
  </div>
);

// ─── Default panel (no selection, no active tool) ───────────────────────
const DefaultPanel = ({ vis, setVis, locked, setLocked, sun, setSun }) => {
  const [expanded, setExpanded] = useState(null);
  return (
    <PanelShell title="Site / Layers" subtitle="ISTANBUL · 100m × 100m · 10,000 m²">
      <SectionLabel right={<button style={{ color: "var(--dim)" }}><I.Plus size={12}/></button>}>
        Layers
      </SectionLabel>
      <div style={{ display: "flex", flexDirection: "column", gap: 2, marginBottom: 24 }}>
        {LAYERS.map((l) => (
          <LayerRow key={l.id} layer={l}
            visible={vis[l.id] ?? true}
            locked={locked[l.id] ?? false}
            expanded={expanded === l.id}
            onExpand={() => setExpanded(expanded === l.id ? null : l.id)}
            onToggleVis={() => setVis({ ...vis, [l.id]: !(vis[l.id] ?? true) })}
            onToggleLock={() => setLocked({ ...locked, [l.id]: !(locked[l.id] ?? false) })}
          />
        ))}
      </div>

      <SectionLabel>Sun Position</SectionLabel>
      <Slider label="Azimuth" value={sun.az} min={0} max={360} unit="°"
        onChange={(v) => setSun({ ...sun, az: v })}/>
      <Slider label="Elevation" value={sun.el} min={5} max={85} unit="°"
        onChange={(v) => setSun({ ...sun, el: v })}/>

      <Divider/>
      <SectionLabel>Environment</SectionLabel>
      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        <RowToggle icon={<I.Grid size={13}/>} label="Ground grid" active={false} onClick={() => {}}/>
        <RowToggle icon={<I.Camera size={13}/>} label="Shadows" active={true} onClick={() => {}}/>
      </div>
    </PanelShell>
  );
};

// ─── Selected building panel ─────────────────────────────────────────────
const BUILDING_DATA = {
  b1: { name: "Tower A", floors: 28, height: 90, roof: "flat", material: "concrete-light", area: 14400 },
  b2: { name: "Block 02", floors: 12, height: 50, roof: "flat", material: "concrete-light", area: 3500 },
  b3: { name: "Spire", floors: 38, height: 130, roof: "spire", material: "glass", area: 4800 },
  b4: { name: "House 04", floors: 4, height: 14, roof: "gable", material: "brick", area: 4200 },
  b5: { name: "Block 05", floors: 8, height: 28, roof: "flat", material: "concrete-light", area: 4200 },
  b6: { name: "Office", floors: 14, height: 56, roof: "flat", material: "glass", area: 5600 },
  b7: { name: "Hall", floors: 6, height: 22, roof: "hip", material: "concrete-light", area: 4200 },
  b8: { name: "Annex", floors: 3, height: 10, roof: "flat", material: "brick", area: 2000 },
  b9: { name: "Wing 09", floors: 5, height: 16, roof: "gable", material: "brick", area: 4200 },
};

const RoofIcon = ({ kind, active }) => (
  <svg width="36" height="22" viewBox="0 0 36 22" fill="none"
    stroke={active ? "var(--warm)" : "var(--accent)"} strokeWidth="1.2">
    {kind === "flat" && <><path d="M4 6 L32 6"/><path d="M6 6 L6 18 L30 18 L30 6"/></>}
    {kind === "gable" && <><path d="M4 10 L18 3 L32 10"/><path d="M6 10 L6 18 L30 18 L30 10"/></>}
    {kind === "hip" && <><path d="M4 11 L12 5 L24 5 L32 11"/><path d="M6 11 L6 18 L30 18 L30 11"/></>}
    {kind === "spire" && <><path d="M18 2 L12 11 L24 11 Z"/><path d="M14 11 L14 18 L22 18 L22 11"/></>}
  </svg>
);

const SelectionPanel = ({ id, onDeselect }) => {
  const b = BUILDING_DATA[id] || BUILDING_DATA.b1;
  const [floors, setFloors] = useState(b.floors);
  const [roof, setRoof] = useState(b.roof);
  const [material, setMaterial] = useState(b.material);
  const [name, setName] = useState(b.name);

  return (
    <PanelShell title="Selection" subtitle={`BUILDING · ID ${id.toUpperCase()}`}>
      <div style={{
        display: "flex", alignItems: "center", gap: 10, marginBottom: 18,
        padding: "10px 12px", background: "var(--warm-soft)",
        border: "1px solid var(--warm-edge)", borderRadius: 6,
      }}>
        <span style={{ width: 8, height: 8, borderRadius: "50%", background: "var(--warm)" }}/>
        <input type="text" value={name} onChange={(e) => setName(e.target.value)}
          style={{
            flex: 1, background: "transparent", border: 0, padding: 0,
            color: "var(--hi)", fontSize: 13, fontFamily: "var(--font-sans)",
          }}/>
        <button onClick={onDeselect} style={{ color: "var(--dim)", padding: 4 }}>
          <I.Close size={12}/>
        </button>
      </div>

      <SectionLabel>Geometry</SectionLabel>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginBottom: 16 }}>
        <NumberField label="Floors" value={floors} onChange={setFloors} width="100%"/>
        <NumberField label="Height" value={floors * 3.2} onChange={() => {}} suffix="m" width="100%"/>
      </div>
      <div style={{
        padding: "10px 12px", background: "rgba(0,0,0,0.2)",
        border: "1px solid var(--stroke)", borderRadius: 4,
        fontFamily: "var(--font-mono)", fontSize: 10, color: "var(--dim)",
        display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px 16px", marginBottom: 20,
      }}>
        <span>Footprint</span><span style={{ color: "var(--accent)", textAlign: "right" }}>{(b.area / floors).toFixed(0)} m²</span>
        <span>Volume</span><span style={{ color: "var(--accent)", textAlign: "right" }}>{(b.area * 3.2).toLocaleString()} m³</span>
        <span>Vertices</span><span style={{ color: "var(--accent)", textAlign: "right" }}>4</span>
      </div>

      <SectionLabel>Roof</SectionLabel>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr 1fr", gap: 6, marginBottom: 20 }}>
        {["flat", "gable", "hip", "spire"].map((k) => (
          <button key={k} onClick={() => setRoof(k)}
            style={{
              padding: "10px 4px", borderRadius: 4,
              border: `1px solid ${roof === k ? "var(--warm-edge)" : "var(--stroke)"}`,
              background: roof === k ? "var(--warm-soft)" : "rgba(0,0,0,0.15)",
              display: "flex", flexDirection: "column", alignItems: "center", gap: 6,
              cursor: "pointer",
            }}>
            <RoofIcon kind={k} active={roof === k}/>
            <span style={{
              fontFamily: "var(--font-mono)", fontSize: 9, letterSpacing: 1,
              color: roof === k ? "var(--warm)" : "var(--dim)",
            }}>{k.toUpperCase()}</span>
          </button>
        ))}
      </div>

      <SectionLabel>Material</SectionLabel>
      <div style={{ display: "flex", flexDirection: "column", gap: 4, marginBottom: 20 }}>
        {[
          { id: "concrete-light", label: "Concrete · light", swatch: "#f5f2ed" },
          { id: "concrete-dark", label: "Concrete · dark", swatch: "#bbb5aa" },
          { id: "brick", label: "Brick", swatch: "#c89478" },
          { id: "glass", label: "Glass · clear", swatch: "linear-gradient(135deg,#b8d8e8 0%,#e6f0f5 100%)" },
          { id: "wood", label: "Timber", swatch: "#a87d54" },
        ].map((m) => (
          <button key={m.id} onClick={() => setMaterial(m.id)}
            style={{
              display: "flex", alignItems: "center", gap: 10,
              padding: "6px 8px", borderRadius: 4, cursor: "pointer",
              border: `1px solid ${material === m.id ? "var(--warm-edge)" : "transparent"}`,
              background: material === m.id ? "var(--warm-soft)" : "transparent",
            }}>
            <span style={{
              width: 16, height: 16, borderRadius: 3,
              border: "1px solid var(--stroke)",
              background: m.swatch,
            }}/>
            <span style={{
              flex: 1, textAlign: "left",
              fontFamily: "var(--font-sans)", fontSize: 12,
              color: material === m.id ? "var(--hi)" : "var(--accent)",
            }}>{m.label}</span>
            {material === m.id && <I.Check size={12}/>}
          </button>
        ))}
      </div>

      <SectionLabel>Façade</SectionLabel>
      <div style={{ display: "flex", flexDirection: "column", gap: 6, marginBottom: 20 }}>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
          <button style={facadeBtn}><I.Window size={14}/><span>Windows</span></button>
          <button style={facadeBtn}><I.Door size={14}/><span>Entrances</span></button>
        </div>
        <Slider label="Window ratio" value={45} min={0} max={90} unit="%" onChange={() => {}}/>
      </div>

      <Divider/>
      <div style={{ display: "flex", gap: 6 }}>
        <button style={dangerBtn}><I.Trash size={12}/><span>Delete</span></button>
        <button style={dangerBtn}><I.Copy size={12}/><span>Duplicate</span></button>
      </div>
    </PanelShell>
  );
};

const facadeBtn = {
  display: "flex", alignItems: "center", gap: 8,
  padding: "8px 10px", borderRadius: 4,
  border: "1px solid var(--stroke)", background: "rgba(0,0,0,0.15)",
  color: "var(--accent)", cursor: "pointer",
  fontFamily: "var(--font-mono)", fontSize: 10, letterSpacing: 0.5,
};

const dangerBtn = {
  flex: 1, display: "flex", alignItems: "center", justifyContent: "center", gap: 6,
  padding: "8px 10px", borderRadius: 4,
  border: "1px solid var(--stroke)", background: "transparent",
  color: "var(--accent)", cursor: "pointer",
  fontFamily: "var(--font-mono)", fontSize: 10, letterSpacing: 0.5,
};

// ─── Tool-specific panels ───────────────────────────────────────────────
const ToolPanel = ({ tool }) => {
  if (tool === "draw") {
    return (
      <PanelShell title="Draw Volume" subtitle="2 CLICKS TO PLACE FOOTPRINT">
        <SectionLabel>Defaults</SectionLabel>
        <NumberField label="Floors" value={4} onChange={() => {}} width={60}/>
        <div style={{ height: 12 }}/>
        <NumberField label="Floor h" value={3.2} onChange={() => {}} suffix="m" width={60}/>
        <Divider/>
        <SectionLabel>Footprint</SectionLabel>
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <RowToggle icon={<I.Rect size={13}/>} label="Rectangle" active={true} onClick={() => {}}/>
          <RowToggle icon={<I.Reshape size={13}/>} label="Polygon" active={false} onClick={() => {}}/>
        </div>
        <div style={{ height: 18 }}/>
        <SectionLabel>Constraints</SectionLabel>
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <RowToggle icon={<I.Snap size={13}/>} label="Snap to grid" active={true} onClick={() => {}}/>
          <RowToggle icon={<I.Snap size={13}/>} label="Align to roads" active={false} onClick={() => {}}/>
          <RowToggle icon={<I.Plus size={13}/>} label="Right-angle lock" active={true} onClick={() => {}}/>
        </div>
        <Divider/>
        <div style={{
          padding: "10px 12px", background: "rgba(0,0,0,0.2)",
          border: "1px solid var(--stroke)", borderRadius: 4,
          fontFamily: "var(--font-mono)", fontSize: 10,
          color: "var(--dim)", lineHeight: 1.7,
        }}>
          <div style={{ display: "flex", justifyContent: "space-between" }}>
            <span>Place corner 1</span><Kbd>Click</Kbd>
          </div>
          <div style={{ display: "flex", justifyContent: "space-between" }}>
            <span>Place corner 2</span><Kbd>Click</Kbd>
          </div>
          <div style={{ display: "flex", justifyContent: "space-between" }}>
            <span>Cancel</span><Kbd>Esc</Kbd>
          </div>
        </div>
      </PanelShell>
    );
  }
  if (tool === "extrude") {
    return (
      <PanelShell title="Extrude" subtitle="CLICK A FACE · DRAG TO PUSH/PULL">
        <SectionLabel>Mode</SectionLabel>
        <div style={{ display: "flex", flexDirection: "column", gap: 6, marginBottom: 18 }}>
          <RowToggle icon={<I.Extrude size={13}/>} label="Push / pull face" active={true} onClick={() => {}}/>
          <RowToggle icon={<I.Plus size={13}/>} label="Extrude along normal" active={false} onClick={() => {}}/>
          <RowToggle icon={<I.Move size={13}/>} label="Free-direction extrude" active={false} onClick={() => {}}/>
        </div>
        <SectionLabel>Distance</SectionLabel>
        <Slider label="Offset" value={3.2} min={-20} max={20} step={0.1} unit="m" onChange={() => {}}/>
        <NumberField label="Snap step" value={0.5} onChange={() => {}} suffix="m" width={70}/>
        <div style={{ height: 14 }}/>
        <SectionLabel>Behaviour</SectionLabel>
        <div style={{ display: "flex", flexDirection: "column", gap: 6, marginBottom: 18 }}>
          <RowToggle icon={<I.Snap size={13}/>} label="Snap to grid" active={true} onClick={() => {}}/>
          <RowToggle icon={<I.Reshape size={13}/>} label="Keep face planar" active={true} onClick={() => {}}/>
          <RowToggle icon={<I.Copy size={13}/>} label="Auto-bridge new faces" active={true} onClick={() => {}}/>
        </div>
        <Divider/>
        <div style={{
          padding: "10px 12px", background: "rgba(0,0,0,0.2)",
          border: "1px solid var(--stroke)", borderRadius: 4,
          fontFamily: "var(--font-mono)", fontSize: 10, color: "var(--dim)", lineHeight: 1.7,
        }}>
          <div style={{ display: "flex", justifyContent: "space-between" }}>
            <span>Pick face</span><Kbd>Click</Kbd>
          </div>
          <div style={{ display: "flex", justifyContent: "space-between" }}>
            <span>Push / pull</span><Kbd>Drag</Kbd>
          </div>
          <div style={{ display: "flex", justifyContent: "space-between" }}>
            <span>Type exact distance</span><Kbd>Number</Kbd>
          </div>
          <div style={{ display: "flex", justifyContent: "space-between" }}>
            <span>Cancel</span><Kbd>Esc</Kbd>
          </div>
        </div>
      </PanelShell>
    );
  }
  if (tool === "reshape") {
    return (
      <PanelShell title="Reshape" subtitle="EDIT VERTICES · EDGES · FOOTPRINT">
        <SectionLabel>Target</SectionLabel>
        <div style={{ display: "flex", flexDirection: "column", gap: 6, marginBottom: 18 }}>
          <RowToggle icon={<I.Reshape size={13}/>} label="Vertex" active={true} onClick={() => {}}/>
          <RowToggle icon={<I.Plus size={13}/>} label="Edge" active={false} onClick={() => {}}/>
          <RowToggle icon={<I.Rect size={13}/>} label="Face" active={false} onClick={() => {}}/>
        </div>
        <SectionLabel>Vertex actions</SectionLabel>
        <div style={{ display: "flex", flexDirection: "column", gap: 6, marginBottom: 18 }}>
          <RowToggle icon={<I.Plus size={13}/>} label="Add vertex (dbl-click edge)" active={false} onClick={() => {}}/>
          <RowToggle icon={<I.Minus size={13}/>} label="Remove vertex" active={false} onClick={() => {}}/>
          <RowToggle icon={<I.Copy size={13}/>} label="Bevel corner" active={false} onClick={() => {}}/>
        </div>
        <SectionLabel>Constraints</SectionLabel>
        <div style={{ display: "flex", flexDirection: "column", gap: 6, marginBottom: 18 }}>
          <RowToggle icon={<I.Snap size={13}/>} label="Snap to grid" active={true} onClick={() => {}}/>
          <RowToggle icon={<I.Plus size={13}/>} label="Right-angle lock" active={false} onClick={() => {}}/>
          <RowToggle icon={<I.Move size={13}/>} label="Lock axis" active={false} onClick={() => {}}/>
        </div>
        <Slider label="Snap step" value={0.5} min={0.1} max={5} step={0.1} unit="m" onChange={() => {}}/>
        <Divider/>
        <div style={{
          padding: "10px 12px", background: "rgba(0,0,0,0.2)",
          border: "1px solid var(--stroke)", borderRadius: 4,
          fontFamily: "var(--font-mono)", fontSize: 10, color: "var(--dim)", lineHeight: 1.7,
        }}>
          <div style={{ display: "flex", justifyContent: "space-between" }}><span>Move vertex</span><Kbd>Drag</Kbd></div>
          <div style={{ display: "flex", justifyContent: "space-between" }}><span>Add vertex</span><Kbd>Dbl-click</Kbd></div>
          <div style={{ display: "flex", justifyContent: "space-between" }}><span>Remove vertex</span><Kbd>⌫</Kbd></div>
          <div style={{ display: "flex", justifyContent: "space-between" }}><span>Done</span><Kbd>Enter</Kbd></div>
        </div>
      </PanelShell>
    );
  }
  if (tool === "roof") {
    return (
      <PanelShell title="Roof" subtitle="CAP A VOLUME · PICK A STYLE">
        <SectionLabel>Style</SectionLabel>
        <div style={{ display: "flex", flexDirection: "column", gap: 6, marginBottom: 18 }}>
          <RowToggle icon={<I.Rect size={13}/>} label="Flat" active={false} onClick={() => {}}/>
          <RowToggle icon={<I.Roof size={13}/>} label="Gable" active={true} onClick={() => {}}/>
          <RowToggle icon={<I.Roof size={13}/>} label="Hip" active={false} onClick={() => {}}/>
          <RowToggle icon={<I.Roof size={13}/>} label="Shed (mono-pitch)" active={false} onClick={() => {}}/>
          <RowToggle icon={<I.Roof size={13}/>} label="Mansard" active={false} onClick={() => {}}/>
          <RowToggle icon={<I.Roof size={13}/>} label="Butterfly" active={false} onClick={() => {}}/>
        </div>
        <SectionLabel>Geometry</SectionLabel>
        <Slider label="Pitch" value={32} min={0} max={60} unit="°" onChange={() => {}}/>
        <Slider label="Ridge offset" value={0} min={-50} max={50} unit="%" onChange={() => {}}/>
        <Slider label="Eave overhang" value={0.6} min={0} max={3} step={0.1} unit="m" onChange={() => {}}/>
        <Slider label="Fascia depth" value={0.2} min={0} max={1} step={0.05} unit="m" onChange={() => {}}/>
        <div style={{ height: 6 }}/>
        <SectionLabel>Material</SectionLabel>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 6, marginBottom: 14 }}>
          {[
            { c: "#3a3530", label: "Slate" },
            { c: "#5a4a3e", label: "Shingle" },
            { c: "#8a7560", label: "Tile" },
            { c: "#9a9590", label: "Metal" },
          ].map((m, i) => (
            <button key={m.label} title={m.label} style={{
              aspectRatio: "1", background: m.c,
              border: i === 0 ? "1px solid var(--accent)" : "1px solid var(--stroke)",
              borderRadius: 3, cursor: "pointer",
            }}/>
          ))}
        </div>
        <SectionLabel>Options</SectionLabel>
        <div style={{ display: "flex", flexDirection: "column", gap: 6, marginBottom: 18 }}>
          <RowToggle icon={<I.Plus size={13}/>} label="Add gutters" active={true} onClick={() => {}}/>
          <RowToggle icon={<I.Layers size={13}/>} label="Show rafters" active={false} onClick={() => {}}/>
          <RowToggle icon={<I.Sun size={13}/>} label="Solar-ready outline" active={false} onClick={() => {}}/>
        </div>
        <Divider/>
        <div style={{
          padding: "10px 12px", background: "rgba(0,0,0,0.2)",
          border: "1px solid var(--stroke)", borderRadius: 4,
          fontFamily: "var(--font-mono)", fontSize: 10, color: "var(--dim)", lineHeight: 1.7,
        }}>
          <div style={{ display: "flex", justifyContent: "space-between" }}><span>Cap volume</span><Kbd>Click top</Kbd></div>
          <div style={{ display: "flex", justifyContent: "space-between" }}><span>Rotate ridge</span><Kbd>Tab</Kbd></div>
          <div style={{ display: "flex", justifyContent: "space-between" }}><span>Adjust pitch</span><Kbd>Drag handle</Kbd></div>
        </div>
      </PanelShell>
    );
  }
  if (tool === "terrain") {
    return (
      <PanelShell title="Terrain Sculpt" subtitle="RAISE · LOWER · SMOOTH GROUND">
        <SectionLabel>Mode</SectionLabel>
        <div style={{ display: "flex", flexDirection: "column", gap: 6, marginBottom: 18 }}>
          <RowToggle icon={<I.Plus size={13}/>} label="Raise" active={true} onClick={() => {}}/>
          <RowToggle icon={<I.Minus size={13}/>} label="Lower" active={false} onClick={() => {}}/>
          <RowToggle icon={<I.Reset size={13}/>} label="Smooth" active={false} onClick={() => {}}/>
          <RowToggle icon={<I.Terrain size={13}/>} label="Flatten to height" active={false} onClick={() => {}}/>
        </div>
        <SectionLabel>Brush</SectionLabel>
        <Slider label="Radius" value={12} min={1} max={60} unit="m" onChange={() => {}}/>
        <Slider label="Strength" value={45} min={0} max={100} unit="%" onChange={() => {}}/>
        <Slider label="Falloff" value={70} min={0} max={100} unit="%" onChange={() => {}}/>
        <div style={{ height: 6 }}/>
        <SectionLabel>Constraints</SectionLabel>
        <div style={{ display: "flex", flexDirection: "column", gap: 6, marginBottom: 18 }}>
          <RowToggle icon={<I.Building size={13}/>} label="Preserve under buildings" active={true} onClick={() => {}}/>
          <RowToggle icon={<I.Road size={13}/>} label="Preserve under roads" active={true} onClick={() => {}}/>
          <RowToggle icon={<I.Layers size={13}/>} label="Update contours live" active={true} onClick={() => {}}/>
        </div>
        <Divider/>
        <div style={{
          padding: "10px 12px", background: "rgba(0,0,0,0.2)",
          border: "1px solid var(--stroke)", borderRadius: 4,
          fontFamily: "var(--font-mono)", fontSize: 10, color: "var(--dim)", lineHeight: 1.7,
        }}>
          <div style={{ display: "flex", justifyContent: "space-between" }}><span>Sculpt</span><Kbd>Drag</Kbd></div>
          <div style={{ display: "flex", justifyContent: "space-between" }}><span>Invert (lower)</span><Kbd>Alt+Drag</Kbd></div>
          <div style={{ display: "flex", justifyContent: "space-between" }}><span>Resize brush</span><Kbd>[ ]</Kbd></div>
          <div style={{ display: "flex", justifyContent: "space-between" }}><span>Reset terrain</span><Kbd>⌘R</Kbd></div>
        </div>
      </PanelShell>
    );
  }
  if (tool === "paint") {
    return (
      <PanelShell title="Paint Materials" subtitle="HOVER & CLICK TO APPLY">
        <SectionLabel>Active material</SectionLabel>
        <div style={{
          display: "flex", alignItems: "center", gap: 10,
          padding: "10px 12px", borderRadius: 6,
          border: "1px solid var(--warm-edge)", background: "var(--warm-soft)",
          marginBottom: 18,
        }}>
          <span style={{ width: 28, height: 28, borderRadius: 4, background: "linear-gradient(135deg,#b8d8e8,#e6f0f5)", border: "1px solid var(--stroke)" }}/>
          <div>
            <div style={{ fontFamily: "var(--font-sans)", fontSize: 12, color: "var(--hi)" }}>Glass · clear</div>
            <div style={{ fontFamily: "var(--font-mono)", fontSize: 9, color: "var(--dim)", letterSpacing: 1 }}>FACADE · GLOSS 0.6</div>
          </div>
        </div>
        <SectionLabel>Library</SectionLabel>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 6 }}>
          {[
            "#f5f2ed","#bbb5aa","#c89478","#a87d54","#7a8c6e","#d4a574",
            "linear-gradient(135deg,#b8d8e8,#e6f0f5)","#3a3a48","#e8e4de","#92ba79","#dfd5c2","#5a4030",
          ].map((s, i) => (
            <button key={i} style={{
              aspectRatio: "1", borderRadius: 4,
              border: "1px solid var(--stroke)", background: s, cursor: "pointer",
            }}/>
          ))}
        </div>
        <Divider/>
        <SectionLabel>Apply to</SectionLabel>
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <RowToggle icon={<I.Building size={13}/>} label="Whole building" active={true} onClick={() => {}}/>
          <RowToggle icon={<I.Reshape size={13}/>} label="Single face" active={false} onClick={() => {}}/>
          <RowToggle icon={<I.Roof size={13}/>} label="Roof only" active={false} onClick={() => {}}/>
        </div>
      </PanelShell>
    );
  }
  if (tool === "annotate") {
    return (
      <PanelShell title="Annotate" subtitle="LABELS · DIMENSIONS · NOTES">
        <SectionLabel>Type</SectionLabel>
        <div style={{ display: "flex", flexDirection: "column", gap: 6, marginBottom: 18 }}>
          <RowToggle icon={<I.Annotate size={13}/>} label="Text callout" active={true} onClick={() => {}}/>
          <RowToggle icon={<I.Measure size={13}/>} label="Dimension line" active={false} onClick={() => {}}/>
          <RowToggle icon={<I.North size={13}/>} label="North arrow" active={false} onClick={() => {}}/>
        </div>
        <SectionLabel>Style</SectionLabel>
        <Slider label="Text size" value={11} min={8} max={24} unit="px" onChange={() => {}}/>
        <Slider label="Leader length" value={32} min={0} max={80} unit="px" onChange={() => {}}/>
      </PanelShell>
    );
  }
  if (tool === "measure") {
    return (
      <PanelShell title="Measure" subtitle="DISTANCE · AREA · ANGLE">
        <SectionLabel>Mode</SectionLabel>
        <div style={{ display: "flex", flexDirection: "column", gap: 6, marginBottom: 18 }}>
          <RowToggle icon={<I.Measure size={13}/>} label="Distance (2 points)" active={true} onClick={() => {}}/>
          <RowToggle icon={<I.Rect size={13}/>} label="Area (polygon)" active={false} onClick={() => {}}/>
          <RowToggle icon={<I.Reshape size={13}/>} label="Angle (3 points)" active={false} onClick={() => {}}/>
          <RowToggle icon={<I.Extrude size={13}/>} label="Vertical drop" active={false} onClick={() => {}}/>
        </div>
        <SectionLabel>Units</SectionLabel>
        <div style={{ display: "flex", gap: 4, marginBottom: 18 }}>
          {["m", "cm", "mm", "ft", "in"].map((u, i) => (
            <button key={u} style={{
              flex: 1, padding: "6px 0",
              background: i === 0 ? "var(--accent)" : "transparent",
              color: i === 0 ? "#1a1715" : "var(--text)",
              border: "1px solid " + (i === 0 ? "var(--accent)" : "var(--stroke)"),
              borderRadius: 3, fontFamily: "var(--font-mono)", fontSize: 11,
              cursor: "pointer", textTransform: "uppercase",
            }}>{u}</button>
          ))}
        </div>
        <SectionLabel>Precision</SectionLabel>
        <Slider label="Decimals" value={2} min={0} max={4} step={1} unit="" onChange={() => {}}/>
        <div style={{ height: 6 }}/>
        <SectionLabel>Behavior</SectionLabel>
        <div style={{ display: "flex", flexDirection: "column", gap: 6, marginBottom: 18 }}>
          <RowToggle icon={<I.Snap size={13}/>} label="Snap to vertices" active={true} onClick={() => {}}/>
          <RowToggle icon={<I.Plus size={13}/>} label="Snap to midpoints" active={true} onClick={() => {}}/>
          <RowToggle icon={<I.Annotate size={13}/>} label="Pin to scene" active={false} onClick={() => {}}/>
          <RowToggle icon={<I.Eye size={13}/>} label="Show in plan + section" active={true} onClick={() => {}}/>
        </div>
        <SectionLabel>Last reading</SectionLabel>
        <div style={{
          padding: "12px 14px", background: "rgba(0,0,0,0.25)",
          border: "1px solid var(--stroke)", borderRadius: 4,
          marginBottom: 14,
        }}>
          <div style={{ fontFamily: "var(--font-mono)", fontSize: 10, color: "var(--dim)", letterSpacing: ".08em", marginBottom: 4 }}>DISTANCE</div>
          <div style={{ fontFamily: "var(--font-mono)", fontSize: 22, color: "var(--text)", letterSpacing: ".02em" }}>14.62 m</div>
          <div style={{ fontFamily: "var(--font-mono)", fontSize: 10, color: "var(--dim)", marginTop: 6 }}>Δx 12.40 · Δy 0.00 · Δz 7.74</div>
        </div>
        <Divider/>
        <div style={{
          padding: "10px 12px", background: "rgba(0,0,0,0.2)",
          border: "1px solid var(--stroke)", borderRadius: 4,
          fontFamily: "var(--font-mono)", fontSize: 10, color: "var(--dim)", lineHeight: 1.7,
        }}>
          <div style={{ display: "flex", justifyContent: "space-between" }}><span>Place point</span><Kbd>Click</Kbd></div>
          <div style={{ display: "flex", justifyContent: "space-between" }}><span>Constrain axis</span><Kbd>Shift</Kbd></div>
          <div style={{ display: "flex", justifyContent: "space-between" }}><span>Pin reading</span><Kbd>P</Kbd></div>
          <div style={{ display: "flex", justifyContent: "space-between" }}><span>Clear all</span><Kbd>⌘K</Kbd></div>
        </div>
      </PanelShell>
    );
  }
  if (tool === "_settings") {
    return (
      <PanelShell title="Preferences" subtitle="WORKSPACE · UNITS · BEHAVIOR">
        <SectionLabel>Units & precision</SectionLabel>
        <div style={{ display: "flex", gap: 4, marginBottom: 10 }}>
          {["Metric", "Imperial"].map((u, i) => (
            <button key={u} style={{
              flex: 1, padding: "6px 0",
              background: i === 0 ? "var(--accent)" : "transparent",
              color: i === 0 ? "#1a1715" : "var(--text)",
              border: "1px solid " + (i === 0 ? "var(--accent)" : "var(--stroke)"),
              borderRadius: 3, fontFamily: "var(--font-mono)", fontSize: 11,
              cursor: "pointer", textTransform: "uppercase", letterSpacing: ".05em",
            }}>{u}</button>
          ))}
        </div>
        <Slider label="Decimals" value={2} min={0} max={4} step={1} unit="" onChange={() => {}}/>
        <Slider label="Default snap step" value={0.5} min={0.1} max={5} step={0.1} unit="m" onChange={() => {}}/>
        <div style={{ height: 6 }}/>
        <SectionLabel>Viewport</SectionLabel>
        <div style={{ display: "flex", flexDirection: "column", gap: 6, marginBottom: 14 }}>
          <RowToggle icon={<I.Grid size={13}/>} label="Show ground grid" active={true} onClick={() => {}}/>
          <RowToggle icon={<I.North size={13}/>} label="Show north arrow" active={true} onClick={() => {}}/>
          <RowToggle icon={<I.Layers size={13}/>} label="Show contours" active={false} onClick={() => {}}/>
          <RowToggle icon={<I.Eye size={13}/>} label="Smooth shading" active={true} onClick={() => {}}/>
          <RowToggle icon={<I.Sun size={13}/>} label="Soft shadows" active={true} onClick={() => {}}/>
        </div>
        <Slider label="FOV" value={45} min={20} max={90} unit="°" onChange={() => {}}/>
        <Slider label="Background brightness" value={18} min={0} max={100} unit="%" onChange={() => {}}/>
        <div style={{ height: 6 }}/>
        <SectionLabel>Input & camera</SectionLabel>
        <div style={{ display: "flex", flexDirection: "column", gap: 6, marginBottom: 14 }}>
          <RowToggle icon={<I.Move size={13}/>} label="Invert orbit Y" active={false} onClick={() => {}}/>
          <RowToggle icon={<I.Move size={13}/>} label="Two-finger pan" active={true} onClick={() => {}}/>
          <RowToggle icon={<I.Camera size={13}/>} label="Smooth camera" active={true} onClick={() => {}}/>
        </div>
        <Slider label="Orbit speed" value={60} min={10} max={100} unit="%" onChange={() => {}}/>
        <Slider label="Zoom speed" value={50} min={10} max={100} unit="%" onChange={() => {}}/>
        <div style={{ height: 6 }}/>
        <SectionLabel>Autosave</SectionLabel>
        <div style={{ display: "flex", flexDirection: "column", gap: 6, marginBottom: 14 }}>
          <RowToggle icon={<I.Reset size={13}/>} label="Autosave every 2 min" active={true} onClick={() => {}}/>
          <RowToggle icon={<I.Layers size={13}/>} label="Keep version history" active={true} onClick={() => {}}/>
        </div>
        <Divider/>
        <div style={{
          display: "flex", justifyContent: "space-between", alignItems: "center",
          padding: "10px 12px", background: "rgba(0,0,0,0.2)",
          border: "1px solid var(--stroke)", borderRadius: 4,
          fontFamily: "var(--font-mono)", fontSize: 10, color: "var(--dim)",
        }}>
          <span>maquett build</span>
          <span style={{ color: "var(--text)" }}>2026.04 · b1284</span>
        </div>
      </PanelShell>
    );
  }
  if (tool === "section") {
    return (
      <PanelShell title="Section Cut" subtitle="SLICE THE MODEL">
        <SectionLabel>Plane</SectionLabel>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 6, marginBottom: 18 }}>
          {["X-Axis", "Y-Axis", "Z-Axis"].map((a, i) => (
            <button key={a} style={{
              padding: "10px", borderRadius: 4, cursor: "pointer",
              border: `1px solid ${i === 0 ? "var(--warm-edge)" : "var(--stroke)"}`,
              background: i === 0 ? "var(--warm-soft)" : "rgba(0,0,0,0.15)",
              color: i === 0 ? "var(--hi)" : "var(--accent)",
              fontFamily: "var(--font-mono)", fontSize: 10, letterSpacing: 1,
            }}>{a.toUpperCase()}</button>
          ))}
        </div>
        <Slider label="Position" value={42} min={0} max={100} unit="m" onChange={() => {}}/>
        <Slider label="Angle" value={0} min={-45} max={45} unit="°" onChange={() => {}}/>
        <Divider/>
        <RowToggle icon={<I.Section size={13}/>} label="Show cut hatch" active={true} onClick={() => {}}/>
        <div style={{ height: 6 }}/>
        <RowToggle icon={<I.Eye size={13}/>} label="Hide back half" active={true} onClick={() => {}}/>
      </PanelShell>
    );
  }
  return null;
};

Object.assign(window, { DefaultPanel, SelectionPanel, ToolPanel, PanelShell });
