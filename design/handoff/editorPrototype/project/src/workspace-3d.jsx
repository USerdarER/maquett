// 3D workspace — icon rail + canvas + properties panel.

const { useState: useS3 } = React;

const RAIL_TOOLS = [
  { id: "draw", icon: <I.Rect size={16}/>, label: "Draw volume", kbd: "B" },
  { id: "extrude", icon: <I.Extrude size={16}/>, label: "Extrude", kbd: "E" },
  { id: "reshape", icon: <I.Reshape size={16}/>, label: "Reshape", kbd: "R" },
  { id: "roof", icon: <I.Roof size={16}/>, label: "Roof", kbd: "F" },
  { divider: true },
  { id: "paint", icon: <I.Paint size={16}/>, label: "Paint", kbd: "P" },
  { id: "terrain", icon: <I.Terrain size={16}/>, label: "Terrain sculpt", kbd: "T" },
  { divider: true },
  { id: "annotate", icon: <I.Annotate size={16}/>, label: "Annotate", kbd: "A" },
  { id: "measure", icon: <I.Measure size={16}/>, label: "Measure", kbd: "L" },
  { id: "section", icon: <I.Section size={16}/>, label: "Section cut", kbd: "S" },
];

const IconRail = ({ active, onPick }) => (
  <div style={{
    width: 52, minWidth: 52, height: "100%",
    background: "var(--panel-2)", borderRight: "1px solid var(--stroke)",
    display: "flex", flexDirection: "column", alignItems: "center",
    padding: "10px 0", gap: 4,
  }}>
    {RAIL_TOOLS.map((t, i) => t.divider
      ? <div key={"d"+i} style={{ width: 28, height: 1, background: "var(--stroke)", margin: "6px 0" }}/>
      : <RailButton key={t.id} tool={t} active={active === t.id} onClick={() => onPick(t.id)}/>
    )}
    <div style={{ flex: 1 }}/>
    <RailButton tool={{ id: "help", icon: <I.Search size={16}/>, label: "Controls & keys", kbd: "?" }}
      active={active === "help"} onClick={() => onPick("help")}/>
    <RailButton tool={{ id: "_settings", icon: <I.Settings size={16}/>, label: "Preferences", kbd: "," }} active={active === "_settings"} onClick={() => onPick("_settings")}/>
  </div>
);

const RailButton = ({ tool, active, onClick }) => {
  const [hover, setHover] = useS3(false);
  return (
    <div style={{ position: "relative" }}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}>
      <button onClick={onClick}
        style={{
          width: 36, height: 36, borderRadius: 6,
          display: "flex", alignItems: "center", justifyContent: "center",
          border: `1px solid ${active ? "var(--warm-edge)" : "transparent"}`,
          background: active ? "var(--warm-soft)" : (hover ? "rgba(255,255,255,0.04)" : "transparent"),
          color: active ? "var(--hi)" : "var(--accent)",
          cursor: "pointer", transition: "all .12s ease",
        }}>
        {tool.icon}
      </button>
      {active && (
        <span style={{
          position: "absolute", left: -1, top: 8, bottom: 8, width: 2,
          background: "var(--warm)", borderRadius: 1,
        }}/>
      )}
      {hover && (
        <div style={{
          position: "absolute", left: 44, top: 8, zIndex: 100,
          padding: "5px 10px", background: "var(--panel)",
          border: "1px solid var(--stroke)", borderRadius: 4,
          display: "flex", alignItems: "center", gap: 8,
          whiteSpace: "nowrap", pointerEvents: "none",
          boxShadow: "0 4px 14px rgba(0,0,0,0.4)",
        }}>
          <span style={{ fontFamily: "var(--font-sans)", fontSize: 11, color: "var(--hi)" }}>{tool.label}</span>
          <Kbd>{tool.kbd}</Kbd>
        </div>
      )}
    </div>
  );
};

// Floating contextual hint at bottom of canvas (replaces the old toolbar)
const ContextHint = ({ tool, selectedId }) => {
  const hints = {
    select: { icon: <I.Cursor size={12}/>, msg: selectedId ? "Building selected · drag to move · Delete to remove" : "Click any building to select · drag-rect to multi-select" },
    draw: { icon: <I.Rect size={12}/>, msg: "Click two corners to place a rectangular volume · Esc to cancel" },
    extrude: { icon: <I.Extrude size={12}/>, msg: "Click a face · drag to push or pull" },
    reshape: { icon: <I.Reshape size={12}/>, msg: "Drag vertices · double-click an edge to add a vertex" },
    roof: { icon: <I.Roof size={12}/>, msg: "Click a building · pick roof type from the panel" },
    paint: { icon: <I.Paint size={12}/>, msg: "Pick a material · click a face or building to apply" },
    terrain: { icon: <I.Terrain size={12}/>, msg: "Drag on terrain to raise · hold Alt to lower · brackets resize brush" },
    annotate: { icon: <I.Annotate size={12}/>, msg: "Click to anchor · type your label · Enter to confirm" },
    measure: { icon: <I.Measure size={12}/>, msg: "Click two points to measure distance · Shift to chain" },
    section: { icon: <I.Section size={12}/>, msg: "Drag the plane handle · the model slices in real time" },
  };
  const h = hints[tool] || hints.select;
  return (
    <div style={{
      position: "absolute", bottom: 16, left: "50%", transform: "translateX(-50%)",
      display: "flex", alignItems: "center", gap: 10,
      padding: "8px 14px", background: "rgba(35,35,48,0.85)",
      border: "1px solid var(--stroke)", borderRadius: 8,
      backdropFilter: "blur(8px)",
      fontFamily: "var(--font-mono)", fontSize: 11, color: "var(--accent)",
      letterSpacing: 0.3, pointerEvents: "none",
    }}>
      <span style={{ color: "var(--warm)" }}>{h.icon}</span>
      <span>{h.msg}</span>
    </div>
  );
};

// Top-right viewport cluster (camera, view presets, fit)
// Small button with tooltip on hover (matches FRAME ALL behavior)
const TipBtn = ({ children, tip, active, onClick }) => {
  const [hover, setHover] = useS3(false);
  return (
    <button onClick={onClick}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      style={{
        padding: "5px 10px", borderRadius: 4, cursor: "pointer", position: "relative",
        background: active ? "var(--warm-soft)" : "transparent",
        color: active ? "var(--hi)" : "var(--dim)",
        fontFamily: "var(--font-mono)", fontSize: 10, letterSpacing: 1,
        border: `1px solid ${active ? "var(--warm-edge)" : "transparent"}`,
      }}>
      {children}
      {hover && (
        <span style={{
          position: "absolute", top: "calc(100% + 6px)", left: "50%",
          transform: "translateX(-50%)",
          padding: "5px 10px", background: "var(--panel)",
          border: "1px solid var(--stroke)", borderRadius: 4,
          fontFamily: "var(--font-sans)", fontSize: 11, color: "var(--hi)",
          letterSpacing: 0.3, whiteSpace: "nowrap", pointerEvents: "none",
          boxShadow: "0 4px 14px rgba(0,0,0,0.4)", zIndex: 100,
          textTransform: "none",
        }}>{tip}</span>
      )}
    </button>
  );
};

const ViewportControls = ({ projection, setProjection, onResetView }) => (
  <div style={{
    position: "absolute", top: 14, right: 14, display: "flex",
    flexDirection: "column", gap: 8, alignItems: "flex-end",
  }}>
    <div style={{
      display: "flex", padding: 4, gap: 2,
      background: "rgba(35,35,48,0.85)", border: "1px solid var(--stroke)",
      borderRadius: 6, backdropFilter: "blur(8px)",
    }}>
      <TipBtn active={projection === "persp"} onClick={() => setProjection("persp")}
        tip="Perspective — natural depth, foreshortens distance">PERSP</TipBtn>
      <TipBtn active={projection === "ortho"} onClick={() => setProjection("ortho")}
        tip="Orthographic — parallel projection, true sizes">ORTHO</TipBtn>
    </div>
    <div style={{
      display: "flex", padding: 4, gap: 2,
      background: "rgba(35,35,48,0.85)", border: "1px solid var(--stroke)",
      borderRadius: 6, backdropFilter: "blur(8px)",
    }}>
      {[
        { id: "iso", label: "ISO", tip: "Isometric — 3/4 angled view", active: true },
        { id: "top", label: "TOP", tip: "Top-down plan view", active: false },
        { id: "front", label: "F", tip: "Front elevation", active: false },
        { id: "side", label: "S", tip: "Side elevation", active: false },
      ].map((v) => (
        <TipBtn key={v.id} active={v.active} onClick={onResetView} tip={v.tip}>
          {v.label}
        </TipBtn>
      ))}
    </div>
    <button title="Frame all"
      style={{
        width: 32, height: 32, borderRadius: 6, cursor: "pointer",
        background: "rgba(35,35,48,0.85)", border: "1px solid var(--stroke)",
        backdropFilter: "blur(8px)", color: "var(--accent)",
        display: "flex", alignItems: "center", justifyContent: "center",
        position: "relative",
      }}
      onMouseEnter={(e) => {
        const t = e.currentTarget.querySelector("[data-tip]");
        if (t) t.style.opacity = "1";
      }}
      onMouseLeave={(e) => {
        const t = e.currentTarget.querySelector("[data-tip]");
        if (t) t.style.opacity = "0";
      }}>
      <I.Reset size={14}/>
      <span data-tip style={{
        position: "absolute", right: "calc(100% + 8px)", top: "50%",
        transform: "translateY(-50%)",
        padding: "5px 10px", background: "var(--panel)",
        border: "1px solid var(--stroke)", borderRadius: 4,
        fontFamily: "var(--font-mono)", fontSize: 10, color: "var(--hi)",
        letterSpacing: 1, whiteSpace: "nowrap", pointerEvents: "none",
        opacity: 0, transition: "opacity .12s ease",
        boxShadow: "0 4px 14px rgba(0,0,0,0.4)",
      }}>FRAME ALL</span>
    </button>
  </div>
);

// Help panel — controls & keys (replaces what was in DefaultPanel before)
const HelpPanel = ({ onClose }) => (
  <PanelShell title="Controls & Keys" subtitle="MOUSE · KEYBOARD · GESTURES">
    <SectionLabel>Navigation</SectionLabel>
    <div style={{
      padding: "10px 12px", background: "rgba(0,0,0,0.2)",
      border: "1px solid var(--stroke)", borderRadius: 4,
      fontFamily: "var(--font-mono)", fontSize: 10, color: "var(--accent)",
      lineHeight: 1.9, marginBottom: 18,
    }}>
      <div style={{ display: "flex", justifyContent: "space-between" }}><span style={{ color: "var(--dim)" }}>Orbit</span><Kbd>Left drag</Kbd></div>
      <div style={{ display: "flex", justifyContent: "space-between" }}><span style={{ color: "var(--dim)" }}>Pan</span><Kbd>Right drag</Kbd></div>
      <div style={{ display: "flex", justifyContent: "space-between" }}><span style={{ color: "var(--dim)" }}>Zoom</span><Kbd>Scroll</Kbd></div>
      <div style={{ display: "flex", justifyContent: "space-between" }}><span style={{ color: "var(--dim)" }}>Frame all</span><Kbd>F</Kbd></div>
    </div>

    <SectionLabel>Selection</SectionLabel>
    <div style={{
      padding: "10px 12px", background: "rgba(0,0,0,0.2)",
      border: "1px solid var(--stroke)", borderRadius: 4,
      fontFamily: "var(--font-mono)", fontSize: 10, color: "var(--accent)",
      lineHeight: 1.9, marginBottom: 18,
    }}>
      <div style={{ display: "flex", justifyContent: "space-between" }}><span style={{ color: "var(--dim)" }}>Select</span><Kbd>Click</Kbd></div>
      <div style={{ display: "flex", justifyContent: "space-between" }}><span style={{ color: "var(--dim)" }}>Add to selection</span><Kbd>Shift+Click</Kbd></div>
      <div style={{ display: "flex", justifyContent: "space-between" }}><span style={{ color: "var(--dim)" }}>Marquee select</span><Kbd>Drag empty</Kbd></div>
      <div style={{ display: "flex", justifyContent: "space-between" }}><span style={{ color: "var(--dim)" }}>Move selection</span><Kbd>Drag</Kbd></div>
      <div style={{ display: "flex", justifyContent: "space-between" }}><span style={{ color: "var(--dim)" }}>Duplicate</span><Kbd>Alt+Drag</Kbd></div>
      <div style={{ display: "flex", justifyContent: "space-between" }}><span style={{ color: "var(--dim)" }}>Delete</span><Kbd>⌫</Kbd></div>
      <div style={{ display: "flex", justifyContent: "space-between" }}><span style={{ color: "var(--dim)" }}>Deselect</span><Kbd>Esc</Kbd></div>
    </div>

    <SectionLabel>Tools</SectionLabel>
    <div style={{
      padding: "10px 12px", background: "rgba(0,0,0,0.2)",
      border: "1px solid var(--stroke)", borderRadius: 4,
      fontFamily: "var(--font-mono)", fontSize: 10, color: "var(--accent)",
      lineHeight: 1.9, marginBottom: 18,
    }}>
      <div style={{ display: "flex", justifyContent: "space-between" }}><span style={{ color: "var(--dim)" }}>Draw volume</span><Kbd>B</Kbd></div>
      <div style={{ display: "flex", justifyContent: "space-between" }}><span style={{ color: "var(--dim)" }}>Extrude</span><Kbd>E</Kbd></div>
      <div style={{ display: "flex", justifyContent: "space-between" }}><span style={{ color: "var(--dim)" }}>Reshape</span><Kbd>R</Kbd></div>
      <div style={{ display: "flex", justifyContent: "space-between" }}><span style={{ color: "var(--dim)" }}>Paint</span><Kbd>P</Kbd></div>
      <div style={{ display: "flex", justifyContent: "space-between" }}><span style={{ color: "var(--dim)" }}>Measure</span><Kbd>L</Kbd></div>
      <div style={{ display: "flex", justifyContent: "space-between" }}><span style={{ color: "var(--dim)" }}>Section cut</span><Kbd>S</Kbd></div>
    </div>

    <SectionLabel>Project</SectionLabel>
    <div style={{
      padding: "10px 12px", background: "rgba(0,0,0,0.2)",
      border: "1px solid var(--stroke)", borderRadius: 4,
      fontFamily: "var(--font-mono)", fontSize: 10, color: "var(--accent)",
      lineHeight: 1.9,
    }}>
      <div style={{ display: "flex", justifyContent: "space-between" }}><span style={{ color: "var(--dim)" }}>Undo</span><Kbd>⌘Z</Kbd></div>
      <div style={{ display: "flex", justifyContent: "space-between" }}><span style={{ color: "var(--dim)" }}>Redo</span><Kbd>⌘⇧Z</Kbd></div>
      <div style={{ display: "flex", justifyContent: "space-between" }}><span style={{ color: "var(--dim)" }}>Save</span><Kbd>⌘S</Kbd></div>
      <div style={{ display: "flex", justifyContent: "space-between" }}><span style={{ color: "var(--dim)" }}>Import map</span><Kbd>⌘I</Kbd></div>
    </div>
  </PanelShell>
);

const Workspace3D = ({ vis, setVis, locked, setLocked, sun, setSun, siteRequest = 0 }) => {
  const [tool, setTool] = useS3(null);
  const [selectedId, setSelectedId] = useS3("b3");
  const [projection, setProjection] = useS3("persp");

  React.useEffect(() => {
    if (siteRequest > 0) { setTool(null); setSelectedId(null); }
  }, [siteRequest]);

  // Determine right-panel content
  const showHelp = tool === "help";
  const showToolPanel = ["draw", "extrude", "reshape", "roof", "terrain", "paint", "annotate", "measure", "section", "_settings"].includes(tool);
  const showSelectionPanel = !showToolPanel && !showHelp && selectedId && !tool;

  return (
    <div style={{ flex: 1, display: "flex", overflow: "hidden", position: "relative" }}>
      <IconRail active={tool} onPick={(t) => {
        // toggle: clicking the same tool returns to default
        setTool(tool === t ? null : t);
        if (t && t !== "help") setSelectedId(null);
      }}/>

      <div style={{ flex: 1, position: "relative", overflow: "hidden" }}>
        <Canvas3D
          selectedId={selectedId}
          onSelect={(id) => { setTool(null); setSelectedId(id); }}
          sunAzimuth={sun.az}
          sunElevation={sun.el}
          showBuildings={vis.buildings ?? true}
          showRoads={vis.roads ?? true}
          showContours={vis.contours ?? true}
          showTrees={vis.trees ?? true}
        />
        <ViewportControls projection={projection} setProjection={setProjection}/>
        <ContextHint tool={tool} selectedId={selectedId}/>
      </div>

      {showHelp
        ? <HelpPanel onClose={() => setTool(null)}/>
        : showToolPanel
          ? <ToolPanel tool={tool}/>
          : showSelectionPanel
            ? <SelectionPanel id={selectedId} onDeselect={() => setSelectedId(null)}/>
            : <DefaultPanel vis={vis} setVis={setVis} locked={locked} setLocked={setLocked} sun={sun} setSun={setSun}/>
      }
    </div>
  );
};

window.Workspace3D = Workspace3D;
