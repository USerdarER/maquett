import * as THREE from "three";

// Hand-written MTL — Three.js's OBJExporter does not write MTL itself
// (JSDoc on three/examples/jsm/exporters/OBJExporter.js: "OBJExporter is
// not able to export material data into MTL files"). We walk the unique
// materials gathered from the export root and emit one `newmtl` block each.
//
// We support MeshStandardMaterial (buildings / terrain / parks / water /
// trees) and LineBasicMaterial (edge outlines). PBR fields (roughness,
// metalness) don't have direct MTL equivalents, but Kd carries the colour
// faithfully — that's what SketchUp's importer reads.
export function writeMtl(materials: THREE.Material[]): string {
  const lines: string[] = ["# Exported from Maquett — material catalogue"];

  for (const m of materials) {
    if (!m.name) continue;
    const color = readColor(m);
    if (!color) continue;

    lines.push("");
    lines.push(`newmtl ${m.name}`);
    lines.push(`Kd ${fmt(color.r)} ${fmt(color.g)} ${fmt(color.b)}`);
    lines.push(`Ka 0.0000 0.0000 0.0000`);
    lines.push(`Ks 0.0000 0.0000 0.0000`);

    const opacity = readOpacity(m);
    if (opacity != null && opacity < 1) {
      lines.push(`d ${fmt(opacity)}`);
    }
    lines.push(`illum 1`);
  }

  lines.push("");
  return lines.join("\n");
}

function readColor(m: THREE.Material): THREE.Color | null {
  const candidate = m as THREE.Material & { color?: THREE.Color };
  return candidate.color instanceof THREE.Color ? candidate.color : null;
}

function readOpacity(m: THREE.Material): number | null {
  return typeof m.opacity === "number" ? m.opacity : null;
}

function fmt(n: number): string {
  return n.toFixed(4);
}
