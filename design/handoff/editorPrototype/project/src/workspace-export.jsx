// Export workspace — full canvas takeover with format picker, options, preview.

const { useState: useSE } = React;

const FORMAT_GROUPS = [
  {
    label: "3D Mesh",
    icon: <I.Cube size={13}/>,
    formats: [
      { id: "obj", name: "OBJ", desc: "Wavefront · widely compatible", size: "~14 MB" },
      { id: "fbx", name: "FBX", desc: "Autodesk · with materials", size: "~22 MB" },
      { id: "gltf", name: "glTF / GLB", desc: "Web-ready · PBR materials", size: "~9 MB" },
      { id: "stl", name: "STL", desc: "3D printing · solid mesh", size: "~11 MB" },
    ],
  },
  {
    label: "BIM",
    icon: <I.Building size={13}/>,
    formats: [
      { id: "ifc", name: "IFC", desc: "BIM · semantic building data", size: "~6 MB" },
      { id: "skp", name: "SKP", desc: "SketchUp · editable groups", size: "~12 MB" },
    ],
  },
  {
    label: "2D / CAD",
    icon: <I.Plan size={13}/>,
    formats: [
      { id: "dxf", name: "DXF", desc: "AutoCAD interchange", size: "~2 MB" },
      { id: "dwg", name: "DWG", desc: "Native AutoCAD", size: "~2 MB" },
      { id: "svg", name: "SVG", desc: "Vector · web & print", size: "~280 KB" },
    ],
  },
  {
    label: "Image / Print",
    icon: <I.Camera size={13}/>,
    formats: [
      { id: "pdf", name: "PDF", desc: "Printable plan sheet", size: "~1.4 MB" },
      { id: "png", name: "PNG", desc: "Raster render · transparent", size: "~3 MB" },
    ],
  },
];

const FormatCard = ({ fmt, group, active, onClick }) => (
  <button onClick={onClick}
    style={{
      width: "100%", padding: "14px 16px", borderRadius: 6,
      display: "flex", alignItems: "center", gap: 14,
      border: `1px solid ${active ? "var(--warm-edge)" : "var(--stroke)"}`,
      background: active ? "var(--warm-soft)" : "rgba(0,0,0,0.15)",
      color: active ? "var(--hi)" : "var(--accent)",
      cursor: "pointer", textAlign: "left", transition: "all .12s ease",
    }}>
    <div style={{
      width: 44, height: 44, borderRadius: 6,
      background: active ? "rgba(212,165,116,0.18)" : "rgba(0,0,0,0.3)",
      display: "flex", alignItems: "center", justifyContent: "center",
      color: active ? "var(--warm)" : "var(--accent)",
      border: `1px solid ${active ? "var(--warm-edge)" : "var(--stroke)"}`,
    }}>
      <span style={{ fontFamily: "var(--font-mono)", fontSize: 11, letterSpacing: 0.5, fontWeight: 600 }}>
        .{fmt.id}
      </span>
    </div>
    <div style={{ flex: 1 }}>
      <div style={{ fontFamily: "var(--font-sans)", fontSize: 13, color: active ? "var(--hi)" : "var(--accent)" }}>
        {fmt.name}
      </div>
      <div style={{ fontFamily: "var(--font-mono)", fontSize: 10, color: "var(--dim)", letterSpacing: 0.5, marginTop: 2 }}>
        {fmt.desc}
      </div>
    </div>
    <span style={{
      fontFamily: "var(--font-mono)", fontSize: 9, color: "var(--dim)",
      letterSpacing: 1, padding: "2px 6px", border: "1px solid var(--stroke)",
      borderRadius: 3, background: "rgba(0,0,0,0.2)",
    }}>{fmt.size}</span>
    {active && <I.Check size={14}/>}
  </button>
);

const OptionRow = ({ children }) => (
  <div style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: 18 }}>
    {children}
  </div>
);

const ExportOptions = ({ formatId }) => {
  // Different option sets per format family
  if (["obj", "fbx", "gltf", "stl"].includes(formatId)) {
    return (
      <>
        <SectionLabel>Geometry</SectionLabel>
        <OptionRow>
          <RowToggle icon={<I.Building size={13}/>} label="Buildings" active={true} onClick={() => {}}/>
          <RowToggle icon={<I.Terrain size={13}/>} label="Terrain mesh" active={true} onClick={() => {}}/>
          <RowToggle icon={<I.Road size={13}/>} label="Roads" active={true} onClick={() => {}}/>
          <RowToggle icon={<I.Tree size={13}/>} label="Trees & greenery" active={false} onClick={() => {}}/>
        </OptionRow>
        <SectionLabel>Mesh</SectionLabel>
        <Slider label="Detail" value={2} min={0} max={3} unit="" onChange={() => {}}/>
        <NumberField label="Triangle limit" value={250000} onChange={() => {}} suffix="tri" width={88}/>
        <div style={{ height: 14 }}/>
        <OptionRow>
          <RowToggle icon={<I.Plus size={13}/>} label="Triangulate" active={true} onClick={() => {}}/>
          <RowToggle icon={<I.Plus size={13}/>} label="Weld vertices" active={true} onClick={() => {}}/>
          <RowToggle icon={<I.Plus size={13}/>} label="Merge by material" active={false} onClick={() => {}}/>
        </OptionRow>
        <SectionLabel>Materials</SectionLabel>
        <OptionRow>
          <RowToggle icon={<I.Paint size={13}/>} label="Include materials" active={formatId !== "stl"} onClick={() => {}}/>
          <RowToggle icon={<I.Camera size={13}/>} label="Bake textures" active={false} onClick={() => {}}/>
        </OptionRow>
        <SectionLabel>Coordinates</SectionLabel>
        <select style={{ width: "100%", marginBottom: 12 }}>
          <option>Y-up · meters (Three.js, Blender)</option>
          <option>Z-up · meters (Rhino, AutoCAD)</option>
          <option>Y-up · centimeters (Unity)</option>
        </select>
      </>
    );
  }
  if (formatId === "ifc") {
    return (
      <>
        <SectionLabel>BIM Schema</SectionLabel>
        <select style={{ width: "100%", marginBottom: 16 }}>
          <option>IFC 4 · Reference View</option>
          <option>IFC 4 · Design Transfer View</option>
          <option>IFC 2x3 · Coordination View</option>
        </select>
        <SectionLabel>Entities</SectionLabel>
        <OptionRow>
          <RowToggle icon={<I.Building size={13}/>} label="IfcBuilding" active={true} onClick={() => {}}/>
          <RowToggle icon={<I.Terrain size={13}/>} label="IfcSite (terrain)" active={true} onClick={() => {}}/>
          <RowToggle icon={<I.Layers size={13}/>} label="IfcSlab per floor" active={true} onClick={() => {}}/>
          <RowToggle icon={<I.Road size={13}/>} label="IfcRoad" active={false} onClick={() => {}}/>
        </OptionRow>
      </>
    );
  }
  if (["dxf", "dwg", "svg"].includes(formatId)) {
    return (
      <>
        <SectionLabel>Source</SectionLabel>
        <OptionRow>
          <RowToggle icon={<I.Plan size={13}/>} label="2D plan view" active={true} onClick={() => {}}/>
          <RowToggle icon={<I.Section size={13}/>} label="Active section cut" active={false} onClick={() => {}}/>
        </OptionRow>
        <SectionLabel>Layers</SectionLabel>
        <OptionRow>
          <RowToggle icon={<I.Building size={13}/>} label="Buildings" active={true} onClick={() => {}}/>
          <RowToggle icon={<I.Road size={13}/>} label="Roads" active={true} onClick={() => {}}/>
          <RowToggle icon={<I.Layers size={13}/>} label="Contour lines" active={true} onClick={() => {}}/>
          <RowToggle icon={<I.Measure size={13}/>} label="Dimensions" active={true} onClick={() => {}}/>
          <RowToggle icon={<I.Annotate size={13}/>} label="Annotations" active={true} onClick={() => {}}/>
        </OptionRow>
        <SectionLabel>Page</SectionLabel>
        <select style={{ width: "100%", marginBottom: 12 }}>
          <option>A1 landscape · 594 × 841 mm</option>
          <option>A2 landscape · 420 × 594 mm</option>
          <option>A3 landscape · 297 × 420 mm</option>
          <option>Letter · 8.5 × 11 in</option>
        </select>
        <NumberField label="Scale" value={200} onChange={() => {}} suffix="1:" width={88}/>
      </>
    );
  }
  if (formatId === "pdf") {
    return (
      <>
        <SectionLabel>Sheet</SectionLabel>
        <select style={{ width: "100%", marginBottom: 12 }}>
          <option>A1 landscape · 594 × 841 mm</option>
          <option>A2 landscape · 420 × 594 mm</option>
          <option>A3 landscape · 297 × 420 mm</option>
        </select>
        <NumberField label="Scale" value={200} onChange={() => {}} suffix="1:" width={88}/>
        <div style={{ height: 14 }}/>
        <SectionLabel>Sheet content</SectionLabel>
        <OptionRow>
          <RowToggle icon={<I.Plan size={13}/>} label="Plan view" active={true} onClick={() => {}}/>
          <RowToggle icon={<I.North size={13}/>} label="North arrow" active={true} onClick={() => {}}/>
          <RowToggle icon={<I.Measure size={13}/>} label="Scale bar" active={true} onClick={() => {}}/>
          <RowToggle icon={<I.Annotate size={13}/>} label="Title block" active={true} onClick={() => {}}/>
        </OptionRow>
      </>
    );
  }
  if (formatId === "png") {
    return (
      <>
        <SectionLabel>View</SectionLabel>
        <OptionRow>
          <RowToggle icon={<I.Cube size={13}/>} label="Current 3D view" active={true} onClick={() => {}}/>
          <RowToggle icon={<I.Plan size={13}/>} label="2D plan" active={false} onClick={() => {}}/>
        </OptionRow>
        <SectionLabel>Resolution</SectionLabel>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginBottom: 14 }}>
          <NumberField label="W" value={3840} onChange={() => {}} suffix="px" width="100%"/>
          <NumberField label="H" value={2160} onChange={() => {}} suffix="px" width="100%"/>
        </div>
        <SectionLabel>Render</SectionLabel>
        <OptionRow>
          <RowToggle icon={<I.Sun size={13}/>} label="Shadows" active={true} onClick={() => {}}/>
          <RowToggle icon={<I.Eye size={13}/>} label="Transparent BG" active={true} onClick={() => {}}/>
          <RowToggle icon={<I.Layers size={13}/>} label="Edge lines" active={true} onClick={() => {}}/>
        </OptionRow>
      </>
    );
  }
  return null;
};

// Mini preview of what's getting exported
const ExportPreview = ({ formatId }) => {
  const is2D = ["dxf", "dwg", "svg", "pdf"].includes(formatId);
  return (
    <div style={{
      flex: 1, position: "relative", borderRadius: 8, overflow: "hidden",
      border: "1px solid var(--stroke)",
      background: is2D ? "#1f1f29" : "linear-gradient(180deg,#d8d8d8,#cfcdc8)",
    }}>
      {is2D
        ? <Canvas2D selectedId={null} onSelect={() => {}} showGrid={false}
            showDims={false} showRoads={true} showContours={true}/>
        : <Canvas3D selectedId={null} onSelect={() => {}}
            sunAzimuth={45} sunElevation={55}
            showBuildings={true} showRoads={true} showContours={true} showTrees={true}/>
      }
      {/* Crop / page frame overlay for paper formats */}
      {(formatId === "pdf" || formatId === "dxf" || formatId === "dwg") && (
        <div style={{
          position: "absolute", inset: "8% 6%", pointerEvents: "none",
          border: "1.5px dashed var(--warm)", borderRadius: 2,
        }}>
          <span style={{
            position: "absolute", top: -10, left: 0,
            background: is2D ? "#1f1f29" : "#d8d8d8", padding: "0 8px",
            fontFamily: "var(--font-mono)", fontSize: 9, letterSpacing: 1.5,
            color: "var(--warm)",
          }}>SHEET A1 · 1:200</span>
        </div>
      )}
      <div style={{
        position: "absolute", bottom: 12, left: 12,
        padding: "5px 9px", background: "rgba(35,35,48,0.9)",
        border: "1px solid var(--stroke)", borderRadius: 4,
        fontFamily: "var(--font-mono)", fontSize: 9, letterSpacing: 1.5,
        color: "var(--dim)",
      }}>PREVIEW · {is2D ? "2D" : "3D"}</div>
    </div>
  );
};

const WorkspaceExport = () => {
  const [format, setFormat] = useSE("gltf");
  const [filename, setFilename] = useSE("istanbul_site_001");
  const allFormats = FORMAT_GROUPS.flatMap(g => g.formats);
  const fmt = allFormats.find(f => f.id === format);

  return (
    <div style={{ flex: 1, display: "flex", overflow: "hidden", background: "var(--bg)" }}>
      {/* Format picker — left column */}
      <aside style={{
        width: 360, minWidth: 360, height: "100%", overflow: "auto",
        padding: "20px 20px 24px",
        borderRight: "1px solid var(--stroke)", background: "var(--panel)",
      }}>
        <div style={{
          fontFamily: "var(--font-mono)", fontSize: 11, letterSpacing: 2,
          textTransform: "uppercase", color: "var(--hi)", fontWeight: 600,
          marginBottom: 4,
        }}>Export</div>
        <div style={{
          fontFamily: "var(--font-mono)", fontSize: 9, letterSpacing: 1,
          color: "var(--dim)", marginBottom: 22,
        }}>PICK A FORMAT · CONFIGURE · DOWNLOAD</div>

        {FORMAT_GROUPS.map((g) => (
          <div key={g.label} style={{ marginBottom: 22 }}>
            <div style={{
              display: "flex", alignItems: "center", gap: 8, marginBottom: 10,
              color: "var(--dim)",
            }}>
              {g.icon}
              <span style={{
                fontFamily: "var(--font-mono)", fontSize: 9, letterSpacing: 2,
                textTransform: "uppercase",
              }}>{g.label}</span>
              <div style={{ flex: 1, height: 1, background: "var(--stroke)" }}/>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              {g.formats.map(f => (
                <FormatCard key={f.id} fmt={f} group={g.label}
                  active={format === f.id} onClick={() => setFormat(f.id)}/>
              ))}
            </div>
          </div>
        ))}
      </aside>

      {/* Center — preview + bottom CTA */}
      <main style={{
        flex: 1, display: "flex", flexDirection: "column",
        padding: 20, gap: 16, minWidth: 0,
      }}>
        <ExportPreview formatId={format}/>

        <div style={{
          display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap",
          padding: "12px 14px", background: "var(--panel)",
          border: "1px solid var(--stroke)", borderRadius: 8,
        }}>
          <div style={{ flex: "1 1 200px", minWidth: 0 }}>
            <div style={{
              fontFamily: "var(--font-mono)", fontSize: 9, letterSpacing: 1.5,
              color: "var(--dim)", marginBottom: 4,
            }}>FILENAME</div>
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <input type="text" value={filename}
                onChange={(e) => setFilename(e.target.value)}
                style={{ flex: 1, minWidth: 0, width: "100%" }}/>
              <span style={{
                fontFamily: "var(--font-mono)", fontSize: 12,
                color: "var(--warm)", flexShrink: 0,
              }}>.{fmt.id}</span>
            </div>
          </div>
          <div style={{
            padding: "6px 10px", flexShrink: 0,
            background: "rgba(0,0,0,0.2)", border: "1px solid var(--stroke)",
            borderRadius: 4,
            fontFamily: "var(--font-mono)", fontSize: 10, color: "var(--dim)",
            letterSpacing: 0.5, lineHeight: 1.5,
          }}>
            <div>Size · <span style={{ color: "var(--accent)" }}>{fmt.size}</span></div>
            <div>9 buildings · 3 roads</div>
          </div>
          <button style={{
            display: "flex", alignItems: "center", gap: 8, flexShrink: 0,
            padding: "10px 16px", borderRadius: 6,
            background: "var(--warm)", color: "#1b1b22",
            fontFamily: "var(--font-mono)", fontSize: 11, fontWeight: 600,
            letterSpacing: 1, cursor: "pointer", whiteSpace: "nowrap",
            border: "1px solid var(--warm)",
          }}>
            <I.Download size={14}/> EXPORT
          </button>
        </div>
      </main>

      {/* Right — options for selected format */}
      <aside style={{
        width: 296, minWidth: 296, height: "100%", overflow: "auto",
        padding: "16px",
        borderLeft: "1px solid var(--stroke)", background: "var(--panel)",
      }}>
        <div style={{
          fontFamily: "var(--font-mono)", fontSize: 10, letterSpacing: 2,
          textTransform: "uppercase", color: "var(--hi)", fontWeight: 600,
          marginBottom: 4,
        }}>{fmt.name} options</div>
        <div style={{
          fontFamily: "var(--font-mono)", fontSize: 9, letterSpacing: 1,
          color: "var(--dim)", marginBottom: 18,
        }}>{fmt.desc.toUpperCase()}</div>
        <ExportOptions formatId={format}/>
      </aside>
    </div>
  );
};

window.WorkspaceExport = WorkspaceExport;
