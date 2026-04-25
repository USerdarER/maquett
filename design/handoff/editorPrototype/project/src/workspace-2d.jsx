// 2D Plan workspace — orthographic top-down with drafting controls.

const { useState: useS2 } = React;

const RAIL_2D_TOOLS = [
  { id: "select", icon: <I.Cursor size={16}/>, label: "Select", kbd: "V" },
  { id: "pan", icon: <I.Hand size={16}/>, label: "Pan", kbd: "H" },
  { divider: true },
  { id: "draw", icon: <I.Rect size={16}/>, label: "Draw shape", kbd: "B" },
  { id: "reshape", icon: <I.Reshape size={16}/>, label: "Reshape", kbd: "R" },
  { divider: true },
  { id: "dim", icon: <I.Measure size={16}/>, label: "Dimension", kbd: "D" },
  { id: "annotate", icon: <I.Annotate size={16}/>, label: "Annotate", kbd: "A" },
  { id: "north", icon: <I.North size={16}/>, label: "North arrow", kbd: "N" },
];

const Workspace2D = ({ vis, setVis, locked, setLocked, sun, setSun, siteRequest = 0 }) => {
  const [tool, setTool] = useS2("select");
  const [selectedId, setSelectedId] = useS2("b6");
  const [showGrid, setShowGrid] = useS2(true);
  const [showDims, setShowDims] = useS2(true);
  const [snapEnabled, setSnapEnabled] = useS2(true);
  const [scale, setScale] = useS2("1:200");

  React.useEffect(() => {
    if (siteRequest > 0) { setTool("select"); setSelectedId(null); }
  }, [siteRequest]);

  const showToolPanel = ["draw", "annotate"].includes(tool);
  const showSelectionPanel = !showToolPanel && selectedId && tool === "select";

  return (
    <div style={{ flex: 1, display: "flex", overflow: "hidden", position: "relative" }}>
      {/* Icon rail */}
      <div style={{
        width: 52, minWidth: 52, height: "100%",
        background: "var(--panel-2)", borderRight: "1px solid var(--stroke)",
        display: "flex", flexDirection: "column", alignItems: "center",
        padding: "10px 0", gap: 4,
      }}>
        {RAIL_2D_TOOLS.map((t, i) => t.divider
          ? <div key={"d"+i} style={{ width: 28, height: 1, background: "var(--stroke)", margin: "6px 0" }}/>
          : <RailButton key={t.id} tool={t} active={tool === t.id}
              onClick={() => { setTool(t.id); if (t.id !== "select") setSelectedId(null); }}/>
        )}
      </div>

      <div style={{ flex: 1, position: "relative", overflow: "hidden" }}>
        <Canvas2D
          selectedId={selectedId}
          onSelect={(id) => { setTool("select"); setSelectedId(id); }}
          showGrid={showGrid} showDims={showDims}
          showRoads={vis.roads ?? true} showContours={vis.contours ?? true}
          snapEnabled={snapEnabled}
        />

        {/* Top drafting bar — scale, snap, grid */}
        <div style={{
          position: "absolute", top: 14, left: 14, display: "flex", gap: 8,
        }}>
          <div style={{
            display: "flex", padding: 4, gap: 2,
            background: "rgba(35,35,48,0.85)", border: "1px solid var(--stroke)",
            borderRadius: 6, backdropFilter: "blur(8px)", alignItems: "center",
          }}>
            <span style={{
              padding: "0 10px", fontFamily: "var(--font-mono)", fontSize: 9,
              letterSpacing: 1.5, color: "var(--dim)",
            }}>SCALE</span>
            <select value={scale} onChange={(e) => setScale(e.target.value)}
              style={{
                background: "transparent", border: 0, color: "var(--hi)",
                fontFamily: "var(--font-mono)", fontSize: 11, padding: "4px 6px",
                cursor: "pointer", outline: "none",
              }}>
              {["1:50","1:100","1:200","1:500","1:1000"].map(s => (
                <option key={s} value={s} style={{ background: "var(--panel)" }}>{s}</option>
              ))}
            </select>
          </div>
          <div style={{
            display: "flex", padding: 4, gap: 2,
            background: "rgba(35,35,48,0.85)", border: "1px solid var(--stroke)",
            borderRadius: 6, backdropFilter: "blur(8px)",
          }}>
            <IconBtn icon={<I.Grid size={14}/>} active={showGrid}
              onClick={() => setShowGrid(!showGrid)} title="Toggle grid"/>
            <IconBtn icon={<I.Snap size={14}/>} active={snapEnabled}
              onClick={() => setSnapEnabled(!snapEnabled)} title="Toggle snap"/>
            <IconBtn icon={<I.Measure size={14}/>} active={showDims}
              onClick={() => setShowDims(!showDims)} title="Show dimensions"/>
          </div>
        </div>

        {/* Top-right zoom */}
        <div style={{
          position: "absolute", top: 14, right: 14,
          display: "flex", padding: 4, gap: 2,
          background: "rgba(35,35,48,0.85)", border: "1px solid var(--stroke)",
          borderRadius: 6, backdropFilter: "blur(8px)", alignItems: "center",
        }}>
          <IconBtn icon={<I.Minus size={14}/>} onClick={() => {}}/>
          <span style={{
            padding: "0 8px", fontFamily: "var(--font-mono)", fontSize: 11,
            color: "var(--hi)", letterSpacing: 1, minWidth: 50, textAlign: "center",
          }}>72%</span>
          <IconBtn icon={<I.Plus size={14}/>} onClick={() => {}}/>
          <div style={{ width: 1, height: 16, background: "var(--stroke)", margin: "0 2px" }}/>
          <IconBtn icon={<I.Reset size={14}/>} onClick={() => {}} title="Fit to screen"/>
        </div>

        {/* Cursor coords readout */}
        <div style={{
          position: "absolute", bottom: 16, left: 16,
          padding: "6px 10px", background: "rgba(35,35,48,0.85)",
          border: "1px solid var(--stroke)", borderRadius: 4,
          fontFamily: "var(--font-mono)", fontSize: 10, color: "var(--accent)",
          letterSpacing: 1, display: "flex", gap: 12,
          backdropFilter: "blur(8px)",
        }}>
          <span><span style={{ color: "var(--dim)" }}>X </span>+44.2m</span>
          <span><span style={{ color: "var(--dim)" }}>Y </span>−18.6m</span>
          <span><span style={{ color: "var(--dim)" }}>Δ </span>32.7m</span>
        </div>
      </div>

      {showToolPanel
        ? <ToolPanel tool={tool}/>
        : showSelectionPanel
          ? <SelectionPanel id={selectedId} onDeselect={() => setSelectedId(null)}/>
          : <DefaultPanel vis={vis} setVis={setVis} locked={locked} setLocked={setLocked} sun={sun} setSun={setSun}/>
      }
    </div>
  );
};

window.Workspace2D = Workspace2D;
