// Stylized 3D scene placeholder. Isometric SVG showing a building cluster
// on a contoured site — matches the visual language (warm-grey terrain,
// white volumes, contour lines) of the real Three.js scene.

const Canvas3D = ({ selectedId, onSelect, sunAzimuth = 45, sunElevation = 55,
                   showBuildings = true, showRoads = true, showContours = true,
                   showTrees = true }) => {
  // Pre-baked building cluster — id, footprint corners (iso projected px), height, label
  const W = 1200, H = 760;

  // Sun shadow direction derived from azimuth
  const sunRad = (sunAzimuth - 90) * Math.PI / 180;
  const elev = Math.max(0.15, Math.sin(sunElevation * Math.PI / 180));
  const shadowDx = Math.cos(sunRad) * (1 / elev) * 22;
  const shadowDy = Math.sin(sunRad) * (1 / elev) * 14;

  // Iso projection helper: world (x, y, z) → screen (sx, sy)
  // x → right, y → up, z → into page
  const cx = W / 2, cy = H / 2 + 80;
  const scale = 1;
  const iso = (x, y, z) => {
    const sx = cx + (x - z) * 0.866 * scale;
    const sy = cy + ((x + z) * 0.5 - y) * scale;
    return [sx, sy];
  };

  // Buildings — defined as footprint (xz polygon) + height
  const buildings = [
    { id: "b1", poly: [[-180, -100], [-100, -120], [-90, -50], [-170, -30]], h: 90, name: "Tower A" },
    { id: "b2", poly: [[-60, -110], [10, -110], [10, -60], [-60, -60]], h: 50, name: "Block 02" },
    { id: "b3", poly: [[40, -130], [120, -130], [120, -70], [40, -70]], h: 130, name: "Spire" },
    { id: "b4", poly: [[-200, 20], [-130, 20], [-130, 80], [-200, 80]], h: 40, name: "House 04" },
    { id: "b5", poly: [[-100, 30], [-30, 30], [-30, 90], [-100, 90]], h: 60, name: "Block 05" },
    { id: "b6", poly: [[20, 20], [90, 20], [90, 100], [20, 100]], h: 75, name: "Office" },
    { id: "b7", poly: [[120, 0], [180, 0], [180, 70], [120, 70]], h: 55, name: "Hall" },
    { id: "b8", poly: [[150, -40], [200, -40], [200, 0], [150, 0]], h: 35, name: "Annex" },
    { id: "b9", poly: [[-20, 130], [50, 130], [50, 190], [-20, 190]], h: 45, name: "Wing 09" },
  ];

  // Roads — center polylines through the site
  const roads = [
    { pts: [[-260, 0], [260, 0]], width: 24 },
    { pts: [[0, -200], [0, 220]], width: 18 },
    { pts: [[-260, 110], [-50, 110], [0, 140]], width: 14 },
  ];

  // Trees
  const trees = [
    [-220, -60], [-210, -90], [-220, 0], [-150, 110], [-110, 130],
    [110, -160], [150, 110], [200, 110], [-50, 200], [80, 200], [120, 180],
    [-260, 60], [220, -100], [220, 60], [-90, -150], [40, -180],
  ];

  // Site outline
  const sitePoly = [[-280, -220], [280, -220], [280, 240], [-280, 240]];

  const projectPoly = (poly, y = 0) => poly.map(([x, z]) => iso(x, y, z));
  const ptsAttr = (pts) => pts.map(p => p.join(",")).join(" ");

  // Building face colors based on sun
  const azNorm = ((sunAzimuth % 360) + 360) % 360;
  const lit = (faceAz) => {
    const diff = Math.abs(((azNorm - faceAz + 540) % 360) - 180);
    const t = 1 - diff / 180; // 0 = away, 1 = toward
    const base = 0.78 + t * 0.22;
    const e = elev;
    const v = base * (0.7 + e * 0.3);
    return v;
  };

  const buildingColor = (v, selected) => {
    if (selected) return `oklch(${0.68 + (v - 0.85) * 0.4} 0.07 65)`;
    return `oklch(${0.92 * v + 0.02} 0.005 80)`;
  };

  return (
    <div style={{
      position: "absolute", inset: 0, overflow: "hidden",
      background: "linear-gradient(180deg, #d8d8d8 0%, #cfcdc8 100%)",
    }}>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid slice"
        style={{ width: "100%", height: "100%", display: "block" }}>
        <defs>
          <radialGradient id="sky" cx="50%" cy="20%" r="80%">
            <stop offset="0%" stopColor="#e6e2da"/>
            <stop offset="100%" stopColor="#cfcbc4"/>
          </radialGradient>
          <pattern id="contourGrid" x="0" y="0" width="40" height="20" patternUnits="userSpaceOnUse" patternTransform="skewX(-30)">
            <path d="M 0 10 L 40 10" stroke="#bbb5aa" strokeWidth="0.4" opacity="0.5"/>
          </pattern>
        </defs>

        <rect width={W} height={H} fill="url(#sky)"/>

        {/* Site terrain (skewed plane) */}
        <polygon points={ptsAttr(projectPoly(sitePoly))}
          fill="#f5f2ed" stroke="#d0ccc6" strokeWidth="1"/>

        {/* Contour lines (subtle, on terrain) */}
        {showContours && [-180, -120, -60, 0, 60, 120, 180].map((z, i) => (
          <polyline key={i} fill="none" stroke="#bbb5aa" strokeWidth="0.6"
            opacity="0.55"
            points={ptsAttr([[-280, z], [-180, z + 8], [-80, z - 4], [40, z + 6], [140, z - 2], [280, z + 4]].map(([x, zz]) => iso(x, 0, zz)))}/>
        ))}
        {showContours && [-200, -100, 0, 100, 200].map((x, i) => (
          <polyline key={"v" + i} fill="none" stroke="#bbb5aa" strokeWidth="0.6"
            opacity="0.4"
            points={ptsAttr([[x, -220], [x + 5, -100], [x - 3, 0], [x + 4, 100], [x, 240]].map(([xx, z]) => iso(xx, 0, z)))}/>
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
            if (j === 0) {
              verts.push([x1 + nx, z1 + nz]);
              verts.push([x1 - nx, z1 - nz]);
            }
            verts.push([x2 + nx, z2 + nz]);
            verts.unshift([x2 - nx, z2 - nz]);
          }
          return (
            <polygon key={i} points={ptsAttr(projectPoly(verts))}
              fill="#e8e4de" stroke="#d6d2cb" strokeWidth="0.6"/>
          );
        })}

        {/* Trees (simple cylinder + sphere) */}
        {showTrees && trees.map(([x, z], i) => {
          const [bx, by] = iso(x, 0, z);
          const [tx, ty] = iso(x, 14, z);
          return (
            <g key={i}>
              <line x1={bx} y1={by} x2={tx} y2={ty} stroke="#8a6b4a" strokeWidth="1.5"/>
              <circle cx={tx} cy={ty - 6} r="7" fill="#a9d18e" stroke="#92ba79" strokeWidth="0.4"/>
            </g>
          );
        })}

        {/* Buildings (sorted back-to-front by avg z) */}
        {showBuildings && [...buildings].sort((a, b) => {
          const az = a.poly.reduce((s, [, z]) => s + z, 0) / a.poly.length;
          const bz = b.poly.reduce((s, [, z]) => s + z, 0) / b.poly.length;
          return az - bz;
        }).map((b) => {
          const sel = b.id === selectedId;
          const ground = projectPoly(b.poly);
          const top = projectPoly(b.poly, b.h);
          // Shadow
          const shadowPoly = b.poly.map(([x, z]) => {
            const [sx, sy] = iso(x, 0, z);
            return [sx + shadowDx * (b.h / 60), sy + shadowDy * (b.h / 60)];
          });
          // Side faces — only those visible (with normal away from camera)
          const faces = [];
          for (let i = 0; i < b.poly.length; i++) {
            const j = (i + 1) % b.poly.length;
            const [x1, z1] = b.poly[i];
            const [x2, z2] = b.poly[j];
            // Iso camera looks roughly from (+1, +1, +1). Face is visible if
            // (x1+x2)/2*nx + (z1+z2)/2*nz >= 0 where (nx,nz) = outward normal
            const dx = x2 - x1, dz = z2 - z1;
            const len = Math.hypot(dx, dz);
            const nx = dz / len, nz = -dx / len;
            // Iso "camera" direction in world XZ ≈ (1, 1) normalized
            const visible = nx + nz > -0.05;
            if (!visible) continue;
            const faceAz = (Math.atan2(nx, nz) * 180 / Math.PI + 360) % 360;
            const v = lit(faceAz);
            const [sx1, sy1] = iso(x1, 0, z1);
            const [sx2, sy2] = iso(x2, 0, z2);
            const [tx1, ty1] = iso(x1, b.h, z1);
            const [tx2, ty2] = iso(x2, b.h, z2);
            faces.push({
              pts: [[sx1, sy1], [sx2, sy2], [tx2, ty2], [tx1, ty1]],
              v,
            });
          }
          return (
            <g key={b.id} style={{ cursor: "pointer" }}
              onClick={(e) => { e.stopPropagation(); onSelect(b.id); }}>
              {/* Shadow */}
              <polygon points={ptsAttr(shadowPoly)} fill="rgba(0,0,0,0.18)"/>
              {/* Side faces */}
              {faces.map((f, i) => (
                <polygon key={i} points={ptsAttr(f.pts)}
                  fill={buildingColor(f.v, sel)}
                  stroke={sel ? "#b88a5e" : "#d0ccc6"} strokeWidth="0.7"/>
              ))}
              {/* Roof */}
              <polygon points={ptsAttr(top)}
                fill={buildingColor(1.0, sel)}
                stroke={sel ? "#b88a5e" : "#c8c4be"} strokeWidth={sel ? 1.4 : 0.8}/>
              {sel && (
                <polygon points={ptsAttr(top)} fill="none"
                  stroke="#d4a574" strokeWidth="1.6" strokeDasharray="3 2"/>
              )}
            </g>
          );
        })}
      </svg>

      {/* Click-to-deselect background */}
      <div onClick={() => onSelect(null)}
        style={{ position: "absolute", inset: 0, zIndex: -1 }}/>
    </div>
  );
};

window.Canvas3D = Canvas3D;
