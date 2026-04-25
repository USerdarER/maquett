// 2D plan view — orthographic top-down, drafting style.
// Same buildings/roads as 3D but rendered as flat plan with dimension lines.

const Canvas2D = ({ selectedId, onSelect, showGrid = true, showDims = true,
                   showRoads = true, showContours = true, snapEnabled = true }) => {
  const W = 1200, H = 760;
  const cx = W / 2, cy = H / 2;

  const buildings = [
    { id: "b1", poly: [[-180, -100], [-100, -120], [-90, -50], [-170, -30]], name: "Tower A", floors: 28 },
    { id: "b2", poly: [[-60, -110], [10, -110], [10, -60], [-60, -60]], name: "Block 02", floors: 12 },
    { id: "b3", poly: [[40, -130], [120, -130], [120, -70], [40, -70]], name: "Spire", floors: 38 },
    { id: "b4", poly: [[-200, 20], [-130, 20], [-130, 80], [-200, 80]], name: "House 04", floors: 4 },
    { id: "b5", poly: [[-100, 30], [-30, 30], [-30, 90], [-100, 90]], name: "Block 05", floors: 8 },
    { id: "b6", poly: [[20, 20], [90, 20], [90, 100], [20, 100]], name: "Office", floors: 14 },
    { id: "b7", poly: [[120, 0], [180, 0], [180, 70], [120, 70]], name: "Hall", floors: 6 },
    { id: "b8", poly: [[150, -40], [200, -40], [200, 0], [150, 0]], name: "Annex", floors: 3 },
    { id: "b9", poly: [[-20, 130], [50, 130], [50, 190], [-20, 190]], name: "Wing 09", floors: 5 },
  ];

  const roads = [
    { pts: [[-280, 0], [280, 0]], width: 24 },
    { pts: [[0, -220], [0, 240]], width: 18 },
    { pts: [[-280, 110], [-50, 110], [0, 140]], width: 14 },
  ];

  const toScreen = ([x, z]) => [cx + x, cy + z];
  const ptsAttr = (pts) => pts.map(p => p.join(",")).join(" ");

  const selected = buildings.find(b => b.id === selectedId);

  return (
    <div style={{
      position: "absolute", inset: 0, overflow: "hidden",
      background: "#1f1f29",
    }}>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid slice"
        style={{ width: "100%", height: "100%", display: "block" }}>
        <defs>
          <pattern id="majorGrid" x={cx % 50} y={cy % 50} width="50" height="50" patternUnits="userSpaceOnUse">
            <path d="M 50 0 L 0 0 0 50" fill="none" stroke="#2e2e3e" strokeWidth="0.5"/>
          </pattern>
          <pattern id="minorGrid" x={cx % 10} y={cy % 10} width="10" height="10" patternUnits="userSpaceOnUse">
            <path d="M 10 0 L 0 0 0 10" fill="none" stroke="#262633" strokeWidth="0.3"/>
          </pattern>
        </defs>

        {showGrid && <rect width={W} height={H} fill="url(#minorGrid)"/>}
        {showGrid && <rect width={W} height={H} fill="url(#majorGrid)"/>}

        {/* Origin axes */}
        <line x1={0} y1={cy} x2={W} y2={cy} stroke="#3a3a4a" strokeWidth="0.6" strokeDasharray="4 3"/>
        <line x1={cx} y1={0} x2={cx} y2={H} stroke="#3a3a4a" strokeWidth="0.6" strokeDasharray="4 3"/>

        {/* Site outline */}
        <rect x={cx - 280} y={cy - 220} width="560" height="460"
          fill="none" stroke="#44444f" strokeWidth="0.8" strokeDasharray="6 4"/>

        {/* Contours (subtle topo lines as offset polylines) */}
        {showContours && [0, 1, 2, 3, 4].map((i) => (
          <ellipse key={i} cx={cx + 60 - i * 8} cy={cy - 60 - i * 4}
            rx={140 - i * 22} ry={90 - i * 16}
            fill="none" stroke="#3a3a48" strokeWidth="0.4" opacity="0.7"/>
        ))}

        {/* Roads */}
        {showRoads && roads.map((r, i) => {
          const verts = [];
          for (let j = 0; j < r.pts.length - 1; j++) {
            const [x1, z1] = r.pts[j];
            const [x2, z2] = r.pts[j + 1];
            const dx = x2 - x1, dz = z2 - z1;
            const len = Math.hypot(dx, dz);
            const nx = -dz / len * (r.width / 2);
            const nz = dx / len * (r.width / 2);
            if (j === 0) verts.push([x1 + nx, z1 + nz], [x1 - nx, z1 - nz]);
            verts.push([x2 + nx, z2 + nz]);
            verts.unshift([x2 - nx, z2 - nz]);
          }
          return (
            <g key={i}>
              <polygon points={ptsAttr(verts.map(toScreen))}
                fill="#2a2a36" stroke="#3a3a48" strokeWidth="0.6"/>
              <polyline points={ptsAttr(r.pts.map(toScreen))}
                fill="none" stroke="#44444f" strokeWidth="0.4" strokeDasharray="3 3"/>
            </g>
          );
        })}

        {/* Buildings */}
        {buildings.map((b) => {
          const sel = b.id === selectedId;
          const pts = b.poly.map(toScreen);
          return (
            <g key={b.id} style={{ cursor: "pointer" }}
              onClick={(e) => { e.stopPropagation(); onSelect(b.id); }}>
              <polygon points={ptsAttr(pts)}
                fill={sel ? "rgba(212,165,116,0.18)" : "rgba(255,255,255,0.04)"}
                stroke={sel ? "#d4a574" : "#7c7c8a"}
                strokeWidth={sel ? 1.4 : 0.9}/>
              {/* Crosshatch for selected, simple inner offset otherwise */}
              {!sel && b.poly.length === 4 && (() => {
                const inset = 4;
                const center = b.poly.reduce((s, [x, z]) => [s[0] + x, s[1] + z], [0, 0]).map(v => v / 4);
                const inner = b.poly.map(([x, z]) => {
                  const dx = center[0] - x, dz = center[1] - z;
                  const len = Math.hypot(dx, dz);
                  return toScreen([x + dx / len * inset, z + dz / len * inset]);
                });
                return <polygon points={ptsAttr(inner)} fill="none" stroke="#56566a" strokeWidth="0.5"/>;
              })()}
              {sel && (
                <>
                  {/* Vertex handles */}
                  {pts.map(([x, y], i) => (
                    <rect key={i} x={x - 3} y={y - 3} width="6" height="6"
                      fill="var(--bg)" stroke="#d4a574" strokeWidth="1.2"/>
                  ))}
                </>
              )}
              {/* Label */}
              {(() => {
                const center = b.poly.reduce((s, [x, z]) => [s[0] + x, s[1] + z], [0, 0]).map(v => v / b.poly.length);
                const [lx, ly] = toScreen(center);
                return (
                  <text x={lx} y={ly + 3} textAnchor="middle"
                    fontFamily="var(--font-mono)" fontSize="9"
                    fill={sel ? "#d4a574" : "#7c7c8a"} letterSpacing="1">
                    {b.name.toUpperCase()}
                  </text>
                );
              })()}
            </g>
          );
        })}

        {/* Dimension lines for selected */}
        {showDims && selected && (() => {
          const pts = selected.poly.map(toScreen);
          const xs = selected.poly.map(p => p[0]);
          const zs = selected.poly.map(p => p[1]);
          const minX = Math.min(...xs), maxX = Math.max(...xs);
          const minZ = Math.min(...zs), maxZ = Math.max(...zs);
          const w = maxX - minX, d = maxZ - minZ;
          const [tlx, tly] = toScreen([minX, minZ]);
          const [trx, try_] = toScreen([maxX, minZ]);
          const [blx, bly] = toScreen([minX, maxZ]);
          const off = 26;
          return (
            <g>
              {/* Top dimension */}
              <line x1={tlx} y1={tly - off} x2={trx} y2={try_ - off} stroke="#d4a574" strokeWidth="0.7"/>
              <line x1={tlx} y1={tly - off + 4} x2={tlx} y2={tly - off - 4} stroke="#d4a574" strokeWidth="0.7"/>
              <line x1={trx} y1={try_ - off + 4} x2={trx} y2={try_ - off - 4} stroke="#d4a574" strokeWidth="0.7"/>
              <line x1={tlx} y1={tly - 4} x2={tlx} y2={tly - off - 2} stroke="#d4a574" strokeWidth="0.4" opacity="0.6"/>
              <line x1={trx} y1={try_ - 4} x2={trx} y2={try_ - off - 2} stroke="#d4a574" strokeWidth="0.4" opacity="0.6"/>
              <text x={(tlx + trx) / 2} y={tly - off - 6} textAnchor="middle"
                fontFamily="var(--font-mono)" fontSize="10" fill="#d4a574">{w.toFixed(1)}m</text>
              {/* Left dimension */}
              <line x1={tlx - off} y1={tly} x2={blx - off} y2={bly} stroke="#d4a574" strokeWidth="0.7"/>
              <line x1={tlx - off + 4} y1={tly} x2={tlx - off - 4} y2={tly} stroke="#d4a574" strokeWidth="0.7"/>
              <line x1={blx - off + 4} y1={bly} x2={blx - off - 4} y2={bly} stroke="#d4a574" strokeWidth="0.7"/>
              <text x={tlx - off - 6} y={(tly + bly) / 2 + 3} textAnchor="end"
                fontFamily="var(--font-mono)" fontSize="10" fill="#d4a574">{d.toFixed(1)}m</text>
            </g>
          );
        })()}

        {/* Cursor crosshair (static, suggests live cursor) */}
        <g opacity="0.5">
          <line x1={cx + 200} y1={cy - 50 - 12} x2={cx + 200} y2={cy - 50 + 12} stroke="#d4a574" strokeWidth="0.6"/>
          <line x1={cx + 200 - 12} y1={cy - 50} x2={cx + 200 + 12} y2={cy - 50} stroke="#d4a574" strokeWidth="0.6"/>
          {snapEnabled && <circle cx={cx + 200} cy={cy - 50} r="4" fill="none" stroke="#d4a574" strokeWidth="0.8"/>}
        </g>
      </svg>

      {/* North arrow + scale bar */}
      <div style={{
        position: "absolute", bottom: 16, right: 16, display: "flex", flexDirection: "column",
        alignItems: "flex-end", gap: 10, pointerEvents: "none",
      }}>
        <div style={{
          width: 44, height: 44, borderRadius: "50%",
          border: "1px solid var(--stroke)", background: "rgba(35,35,48,0.85)",
          display: "flex", alignItems: "center", justifyContent: "center",
          backdropFilter: "blur(8px)",
        }}>
          <svg width="22" height="22" viewBox="0 0 22 22">
            <path d="M11 4 L11 18 M7 8 L11 4 L15 8" fill="none" stroke="#c8c8c8" strokeWidth="1"/>
            <path d="M7 8 L11 4 L11 11 Z" fill="#d4a574" opacity="0.8"/>
            <text x="11" y="22" textAnchor="middle" fontFamily="var(--font-mono)" fontSize="7" fill="#c8c8c8">N</text>
          </svg>
        </div>
        <div style={{
          padding: "6px 10px", background: "rgba(35,35,48,0.85)",
          border: "1px solid var(--stroke)", borderRadius: 4,
          fontFamily: "var(--font-mono)", fontSize: 9, color: "var(--accent)",
          letterSpacing: 1, display: "flex", alignItems: "center", gap: 8,
          backdropFilter: "blur(8px)",
        }}>
          <span>0</span>
          <div style={{ display: "flex" }}>
            <div style={{ width: 16, height: 4, background: "#c8c8c8" }}/>
            <div style={{ width: 16, height: 4, background: "transparent", border: "1px solid #c8c8c8" }}/>
            <div style={{ width: 16, height: 4, background: "#c8c8c8" }}/>
            <div style={{ width: 16, height: 4, background: "transparent", border: "1px solid #c8c8c8" }}/>
          </div>
          <span>40m</span>
        </div>
      </div>
    </div>
  );
};

window.Canvas2D = Canvas2D;
