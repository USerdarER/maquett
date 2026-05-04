// Hand-written Collada 1.4.1 XML emitter. The OBJ slice (objMtlWriter.ts)
// established a hand-roll precedent; Collada output for our four scene
// families is structurally repetitive and a few template strings cover most
// of it. No runtime dependency.
//
// Why 1.4.1 (not 1.5): SketchUp's importer was authored against 1.4.1 and is
// the most reliable target. Blender / 3ds Max / Cinema 4D all read 1.4.1
// without issue.
//
// What we emit per mesh: positions + normals only. No UVs, no textures
// (Maquett's scene has none today). Materials are flat-color Phong with
// <diffuse>; matches `objMtlWriter.ts`'s "carry colour faithfully" strategy
// and is what SketchUp reads.

// Per-mesh record. Positions/normals are world-space and axis-flipped before
// they reach the writer (the orchestrator handles that via prepareExportRoot).
export type ColladaMesh = {
  // Unique geometry id, e.g., "geom_0". Becomes <geometry id> /
  // <float_array id> prefix.
  id: string;
  // Human-readable label, e.g., "building_3". Becomes <node name>.
  name: string;
  // Flat triples [x0, y0, z0, x1, y1, z1, …]. Length must be a multiple of 3.
  positions: number[];
  // Flat triples [nx0, ny0, nz0, …]. Same length as positions.
  normals: number[];
  // Vertex index list. null → non-indexed (positions are per-triangle).
  // Length must be a multiple of 3 (one entry per triangle vertex).
  indices: number[] | null;
  // Canonical material name. Resolves against the document's materials list.
  materialName: string;
};

// Top-level scene group. One per scene family (buildings / terrain / roads /
// landscape). Each becomes a <node> directly under the root export node, and
// SketchUp's importer turns each into one selectable group / component.
export type ColladaGroupNode = {
  id: string;                  // e.g., "grp_buildings"
  name: string;                // e.g., "buildings"
  meshes: ColladaMesh[];
};

export type ColladaMaterial = {
  // Canonical name, e.g., "maquett_building". Used as both <material id>
  // and <effect id>'s prefix. Must be unique per document.
  name: string;
  // RGB 0-1.
  color: [number, number, number];
  // 0-1. 1 means fully opaque (typical for our scene).
  opacity: number;
};

export type ColladaDocument = {
  // Top-level groups in order. Empty groups (no meshes) are still emitted
  // as <node>s — harmless and keeps the SketchUp tree predictable.
  groups: ColladaGroupNode[];
  // Unique materials referenced by mesh.materialName. Materials referenced
  // but not present here are emitted with a fallback default in the writer.
  materials: ColladaMaterial[];
  // When false, materials / effects libraries are emitted empty and meshes
  // bind to a single fallback "default" material. Mirrors OBJ's behaviour
  // when `includeMaterials: false` (no MTL file written).
  emitMaterials: boolean;
};

const FALLBACK_MATERIAL_NAME = "default";
const FALLBACK_COLOR: [number, number, number] = [0.85, 0.85, 0.85];

export function writeCollada(doc: ColladaDocument): string {
  const created = new Date().toISOString();

  const lines: string[] = [];
  lines.push(`<?xml version="1.0" encoding="utf-8"?>`);
  lines.push(
    `<COLLADA xmlns="http://www.collada.org/2005/11/COLLADASchema" version="1.4.1">`,
  );
  lines.push(`  <asset>`);
  lines.push(`    <contributor>`);
  lines.push(`      <authoring_tool>Maquett</authoring_tool>`);
  lines.push(`    </contributor>`);
  lines.push(`    <created>${created}</created>`);
  lines.push(`    <modified>${created}</modified>`);
  lines.push(`    <unit name="meter" meter="1"/>`);
  lines.push(`    <up_axis>Z_UP</up_axis>`);
  lines.push(`  </asset>`);

  // Decide what materials to emit. When emitMaterials is false the writer
  // still needs a single fallback effect/material so meshes have something
  // to bind against (omitting <bind_material> entirely renders untextured
  // geometry in some importers, including SketchUp's).
  const materialsToEmit: ColladaMaterial[] = doc.emitMaterials
    ? [...doc.materials]
    : [];
  if (
    !materialsToEmit.some((m) => m.name === FALLBACK_MATERIAL_NAME) &&
    !doc.emitMaterials
  ) {
    materialsToEmit.push({
      name: FALLBACK_MATERIAL_NAME,
      color: FALLBACK_COLOR,
      opacity: 1,
    });
  }

  appendEffectsLibrary(lines, materialsToEmit);
  appendMaterialsLibrary(lines, materialsToEmit);
  appendGeometriesLibrary(lines, doc.groups);
  appendVisualSceneLibrary(lines, doc, materialsToEmit);

  lines.push(`  <scene>`);
  lines.push(`    <instance_visual_scene url="#DefaultScene"/>`);
  lines.push(`  </scene>`);
  lines.push(`</COLLADA>`);
  lines.push(``);

  return lines.join("\n");
}

function appendEffectsLibrary(
  out: string[],
  materials: ColladaMaterial[],
): void {
  out.push(`  <library_effects>`);
  for (const m of materials) {
    const id = effectId(m.name);
    const [r, g, b] = m.color;
    out.push(`    <effect id="${escapeXml(id)}">`);
    out.push(`      <profile_COMMON>`);
    out.push(`        <technique sid="standard">`);
    out.push(`          <phong>`);
    out.push(`            <diffuse>`);
    out.push(
      `              <color sid="diffuse">${fmtColor(r)} ${fmtColor(g)} ${fmtColor(b)} ${fmtColor(m.opacity)}</color>`,
    );
    out.push(`            </diffuse>`);
    if (m.opacity < 1) {
      out.push(`            <transparency>`);
      out.push(`              <float>${fmtColor(1 - m.opacity)}</float>`);
      out.push(`            </transparency>`);
    }
    out.push(`          </phong>`);
    out.push(`        </technique>`);
    out.push(`      </profile_COMMON>`);
    out.push(`    </effect>`);
  }
  out.push(`  </library_effects>`);
}

function appendMaterialsLibrary(
  out: string[],
  materials: ColladaMaterial[],
): void {
  out.push(`  <library_materials>`);
  for (const m of materials) {
    out.push(
      `    <material id="${escapeXml(m.name)}" name="${escapeXml(m.name)}">`,
    );
    out.push(
      `      <instance_effect url="#${escapeXml(effectId(m.name))}"/>`,
    );
    out.push(`    </material>`);
  }
  out.push(`  </library_materials>`);
}

function appendGeometriesLibrary(
  out: string[],
  groups: ColladaGroupNode[],
): void {
  out.push(`  <library_geometries>`);
  for (const grp of groups) {
    for (const mesh of grp.meshes) {
      appendGeometry(out, mesh);
    }
  }
  out.push(`  </library_geometries>`);
}

function appendGeometry(out: string[], mesh: ColladaMesh): void {
  const vertexCount = mesh.positions.length / 3;
  const normalCount = mesh.normals.length / 3;
  const triangleIndices = mesh.indices ?? sequentialIndices(vertexCount);
  const triangleCount = triangleIndices.length / 3;

  if (vertexCount === 0 || triangleCount === 0) {
    // Empty mesh — emit a stub geometry rather than skip, so the visual
    // scene's instance_geometry url is still resolvable. SketchUp tolerates
    // empty meshes; skipping mid-export would leave dangling node references.
    out.push(`    <geometry id="${escapeXml(mesh.id)}" name="${escapeXml(mesh.name)}">`);
    out.push(`      <mesh/>`);
    out.push(`    </geometry>`);
    return;
  }

  const posId = `${mesh.id}-positions`;
  const norId = `${mesh.id}-normals`;
  const vertId = `${mesh.id}-vertices`;

  out.push(`    <geometry id="${escapeXml(mesh.id)}" name="${escapeXml(mesh.name)}">`);
  out.push(`      <mesh>`);

  // Positions
  out.push(`        <source id="${escapeXml(posId)}">`);
  out.push(
    `          <float_array id="${escapeXml(posId)}-array" count="${mesh.positions.length}">${fmtFloatArray(mesh.positions)}</float_array>`,
  );
  out.push(`          <technique_common>`);
  out.push(
    `            <accessor source="#${escapeXml(posId)}-array" count="${vertexCount}" stride="3">`,
  );
  out.push(`              <param name="X" type="float"/>`);
  out.push(`              <param name="Y" type="float"/>`);
  out.push(`              <param name="Z" type="float"/>`);
  out.push(`            </accessor>`);
  out.push(`          </technique_common>`);
  out.push(`        </source>`);

  // Normals
  out.push(`        <source id="${escapeXml(norId)}">`);
  out.push(
    `          <float_array id="${escapeXml(norId)}-array" count="${mesh.normals.length}">${fmtFloatArray(mesh.normals)}</float_array>`,
  );
  out.push(`          <technique_common>`);
  out.push(
    `            <accessor source="#${escapeXml(norId)}-array" count="${normalCount}" stride="3">`,
  );
  out.push(`              <param name="X" type="float"/>`);
  out.push(`              <param name="Y" type="float"/>`);
  out.push(`              <param name="Z" type="float"/>`);
  out.push(`            </accessor>`);
  out.push(`          </technique_common>`);
  out.push(`        </source>`);

  // Vertices declaration. Putting NORMAL alongside POSITION here lets the
  // <triangles> element use a single shared index per vertex (offset=0)
  // — the simplest valid Collada indexing scheme. Not all importers
  // support this, but SketchUp / Blender / Three's loader all do.
  out.push(`        <vertices id="${escapeXml(vertId)}">`);
  out.push(`          <input semantic="POSITION" source="#${escapeXml(posId)}"/>`);
  out.push(`          <input semantic="NORMAL" source="#${escapeXml(norId)}"/>`);
  out.push(`        </vertices>`);

  // Triangles. The "material" attribute is a SYMBOL — it maps to the
  // matching <instance_material symbol="..."> binding emitted in the
  // visual scene. Using the canonical material name for both keeps things
  // greppable.
  out.push(
    `        <triangles material="${escapeXml(mesh.materialName)}" count="${triangleCount}">`,
  );
  out.push(
    `          <input semantic="VERTEX" source="#${escapeXml(vertId)}" offset="0"/>`,
  );
  out.push(`          <p>${triangleIndices.join(" ")}</p>`);
  out.push(`        </triangles>`);

  out.push(`      </mesh>`);
  out.push(`    </geometry>`);
}

function appendVisualSceneLibrary(
  out: string[],
  doc: ColladaDocument,
  materials: ColladaMaterial[],
): void {
  const knownMaterialNames = new Set(materials.map((m) => m.name));
  const fallbackName = doc.emitMaterials ? null : FALLBACK_MATERIAL_NAME;

  out.push(`  <library_visual_scenes>`);
  out.push(`    <visual_scene id="DefaultScene" name="DefaultScene">`);
  out.push(`      <node id="maquett_export" name="maquett_export">`);

  for (const grp of doc.groups) {
    out.push(
      `        <node id="${escapeXml(grp.id)}" name="${escapeXml(grp.name)}">`,
    );
    for (const mesh of grp.meshes) {
      appendMeshNode(out, mesh, knownMaterialNames, fallbackName);
    }
    out.push(`        </node>`);
  }

  out.push(`      </node>`);
  out.push(`    </visual_scene>`);
  out.push(`  </library_visual_scenes>`);
}

function appendMeshNode(
  out: string[],
  mesh: ColladaMesh,
  knownMaterialNames: Set<string>,
  fallbackName: string | null,
): void {
  // Bind to the mesh's named material if known; otherwise to the document
  // fallback. Without a binding, the geometry would render with SketchUp's
  // generic placeholder (back-face white). This way every face gets the
  // same colour the user saw in Maquett.
  const target = fallbackName !== null
    ? fallbackName
    : knownMaterialNames.has(mesh.materialName)
      ? mesh.materialName
      : FALLBACK_MATERIAL_NAME;

  // Re-use the geometry id as the node id — geometry ids are already unique
  // and this avoids a parallel counter.
  const nodeId = `${mesh.id}-node`;

  out.push(
    `          <node id="${escapeXml(nodeId)}" name="${escapeXml(mesh.name)}">`,
  );
  out.push(
    `            <instance_geometry url="#${escapeXml(mesh.id)}">`,
  );
  out.push(`              <bind_material>`);
  out.push(`                <technique_common>`);
  out.push(
    `                  <instance_material symbol="${escapeXml(mesh.materialName)}" target="#${escapeXml(target)}"/>`,
  );
  out.push(`                </technique_common>`);
  out.push(`              </bind_material>`);
  out.push(`            </instance_geometry>`);
  out.push(`          </node>`);
}

function effectId(materialName: string): string {
  return `${materialName}-effect`;
}

function sequentialIndices(vertexCount: number): number[] {
  const out = new Array<number>(vertexCount);
  for (let i = 0; i < vertexCount; i++) out[i] = i;
  return out;
}

function fmtFloatArray(values: number[]): string {
  // Six decimal places at meter scale = micrometre precision; well below
  // SketchUp's ~1mm internal tolerance. Strips NaN / ±Infinity defensively
  // — a degenerate vertex would crash some importers.
  const out = new Array<string>(values.length);
  for (let i = 0; i < values.length; i++) {
    const n = values[i];
    out[i] = Number.isFinite(n) ? n.toFixed(6) : "0";
  }
  return out.join(" ");
}

function fmtColor(n: number): string {
  // Mirrors objMtlWriter:fmt — four decimals carry colour faithfully and
  // produce stable output across re-exports.
  return Number.isFinite(n) ? n.toFixed(4) : "0";
}

function escapeXml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}
