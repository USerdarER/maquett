// App shell — top chrome with workspace tabs + the three workspaces.

const { useState: useSA } = React;

const TABS = [
  { id: "3d", label: "3D Model", icon: <I.Cube size={14}/> },
  { id: "2d", label: "2D Plan", icon: <I.Plan size={14}/> },
  { id: "export", label: "Export", icon: <I.Export size={14}/> },
];

const TopChrome = ({ tab, setTab, projectName, onUndo, onRedo, onImport, onShowSite }) => (
  <header style={{
    height: 44, minHeight: 44, display: "flex", alignItems: "center",
    padding: "0 14px", gap: 14,
    background: "var(--panel-2)", borderBottom: "1px solid var(--stroke)",
    position: "relative",
  }}>
    {/* Brand + project */}
    <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
      <button onClick={onShowSite} title="Show site & layers"
        style={{
          fontFamily: "var(--font-mono)", fontSize: 11, fontWeight: 700,
          letterSpacing: 3, color: "var(--hi)",
          padding: "4px 6px", borderRadius: 4,
          background: "transparent", border: "1px solid transparent",
          cursor: "pointer", transition: "all .12s ease",
        }}
        onMouseEnter={(e) => { e.currentTarget.style.background = "var(--warm-soft)"; e.currentTarget.style.borderColor = "var(--warm-edge)"; e.currentTarget.style.color = "var(--warm)"; }}
        onMouseLeave={(e) => { e.currentTarget.style.background = "transparent"; e.currentTarget.style.borderColor = "transparent"; e.currentTarget.style.color = "var(--hi)"; }}>
        MAQUETT
      </button>
      <div style={{ width: 1, height: 16, background: "var(--stroke)" }}/>
      <button style={{
        display: "flex", alignItems: "center", gap: 8,
        padding: "4px 10px", borderRadius: 4,
        background: "transparent", color: "var(--accent)",
        fontFamily: "var(--font-sans)", fontSize: 12, cursor: "pointer",
      }}
        onMouseEnter={(e) => e.currentTarget.style.background = "rgba(255,255,255,0.04)"}
        onMouseLeave={(e) => e.currentTarget.style.background = "transparent"}>
        <I.Folder size={13}/>
        <span>{projectName}</span>
        <I.ChevDown size={10}/>
      </button>
    </div>

    {/* Center — workspace tabs */}
    <div style={{
      position: "absolute", left: "50%", top: "50%",
      transform: "translate(-50%, -50%)",
      display: "flex", padding: 3, gap: 2,
      background: "rgba(0,0,0,0.25)", border: "1px solid var(--stroke)",
      borderRadius: 7,
    }}>
      {TABS.map(t => (
        <button key={t.id} onClick={() => setTab(t.id)}
          style={{
            display: "flex", alignItems: "center", gap: 8,
            padding: "6px 16px", borderRadius: 4, cursor: "pointer",
            background: tab === t.id ? "var(--warm-soft)" : "transparent",
            color: tab === t.id ? "var(--hi)" : "var(--dim)",
            border: `1px solid ${tab === t.id ? "var(--warm-edge)" : "transparent"}`,
            fontFamily: "var(--font-mono)", fontSize: 11, letterSpacing: 1.5,
            transition: "all .12s ease",
          }}>
          <span style={{ color: tab === t.id ? "var(--warm)" : "var(--dim)" }}>{t.icon}</span>
          <span>{t.label.toUpperCase()}</span>
        </button>
      ))}
    </div>

    <div style={{ flex: 1 }}/>

    {/* Right — undo/redo, import, history */}
    <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
      <IconBtn icon={<I.Undo size={14}/>} onClick={onUndo} title="Undo (⌘Z)"/>
      <IconBtn icon={<I.Redo size={14}/>} onClick={onRedo} title="Redo (⌘⇧Z)"/>
      <div style={{ width: 1, height: 16, background: "var(--stroke)", margin: "0 6px" }}/>
      <button onClick={onImport}
        style={{
          display: "flex", alignItems: "center", gap: 6,
          padding: "6px 12px", borderRadius: 5, cursor: "pointer",
          border: "1px solid var(--stroke)", background: "rgba(0,0,0,0.2)",
          color: "var(--accent)",
          fontFamily: "var(--font-mono)", fontSize: 11, letterSpacing: 0.8,
        }}>
        <I.Map size={13}/>
        <span>IMPORT</span>
      </button>
      <div style={{ width: 1, height: 16, background: "var(--stroke)", margin: "0 6px" }}/>
      <span style={{
        fontFamily: "var(--font-mono)", fontSize: 9, color: "var(--dim)",
        letterSpacing: 1, padding: "0 4px",
      }}>SAVED 2m ago</span>
    </div>
  </header>
);

// Status bar at bottom — global readouts & metadata
const StatusBar = ({ tab }) => (
  <footer style={{
    height: 26, minHeight: 26, display: "flex", alignItems: "center",
    padding: "0 14px", gap: 16,
    background: "var(--panel-2)", borderTop: "1px solid var(--stroke)",
    fontFamily: "var(--font-mono)", fontSize: 10, color: "var(--dim)",
    letterSpacing: 0.8,
  }}>
    <span><span style={{ color: "var(--warm)" }}>●</span> ISTANBUL · 41.0082°N 28.9784°E</span>
    <Divider vertical/>
    <span>100m × 100m site</span>
    <Divider vertical/>
    <span>9 buildings · 3 roads · 16 trees · 1m contours</span>
    <div style={{ flex: 1 }}/>
    <span>{tab === "3d" ? "WebGL · 60 fps" : tab === "2d" ? "VECTOR · 1:200" : "READY"}</span>
    <Divider vertical/>
    <span>v0.4.2-prototype</span>
  </footer>
);

const App = () => {
  const [tab, setTab] = useSA("3d");
  const [vis, setVis] = useSA({
    buildings: true, roads: true, terrain: true, contours: true, trees: true, annotations: true, sections: true,
  });
  const [locked, setLocked] = useSA({ terrain: true });
  const [sun, setSun] = useSA({ az: 45, el: 55 });
  const [siteRequest, setSiteRequest] = useSA(0);
  const showSite = () => setSiteRequest((n) => n + 1);

  return (
    <div style={{
      display: "flex", flexDirection: "column",
      width: "100vw", height: "100vh", overflow: "hidden",
      background: "var(--bg)",
    }}>
      <TopChrome tab={tab} setTab={setTab}
        projectName="Istanbul / Sultanahmet"
        onUndo={() => {}} onRedo={() => {}} onImport={() => {}}
        onShowSite={showSite}/>

      <div style={{ flex: 1, display: "flex", overflow: "hidden", minHeight: 0 }}
        data-screen-label={
          tab === "3d" ? "3D Workspace" : tab === "2d" ? "2D Plan Workspace" : "Export Workspace"
        }>
        {tab === "3d" && <Workspace3D vis={vis} setVis={setVis} locked={locked} setLocked={setLocked} sun={sun} setSun={setSun} siteRequest={siteRequest}/>}
        {tab === "2d" && <Workspace2D vis={vis} setVis={setVis} locked={locked} setLocked={setLocked} sun={sun} setSun={setSun} siteRequest={siteRequest}/>}
        {tab === "export" && <WorkspaceExport/>}
      </div>

      <StatusBar tab={tab}/>
    </div>
  );
};

const root = ReactDOM.createRoot(document.getElementById("root"));
root.render(<App/>);
