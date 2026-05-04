import { describe, it, expect } from "vitest";
import {
  writeCollada,
  type ColladaDocument,
  type ColladaMesh,
} from "./colladaWriter";

// Minimal indexed quad: two triangles forming a 1x1 square in the XY plane.
function quad(id: string, materialName = "maquett_building"): ColladaMesh {
  return {
    id,
    name: id,
    positions: [
      0, 0, 0,
      1, 0, 0,
      1, 1, 0,
      0, 1, 0,
    ],
    normals: [
      0, 0, 1,
      0, 0, 1,
      0, 0, 1,
      0, 0, 1,
    ],
    indices: [0, 1, 2, 0, 2, 3],
    materialName,
  };
}

function singleQuadDoc(): ColladaDocument {
  return {
    groups: [
      {
        id: "grp_buildings",
        name: "buildings",
        meshes: [quad("geom_0")],
      },
    ],
    materials: [
      {
        name: "maquett_building",
        color: [0.706, 0.490, 0.314],
        opacity: 1,
      },
    ],
    emitMaterials: true,
  };
}

describe("writeCollada — required document shape", () => {
  it("emits an XML declaration and a Collada 1.4.1 root", () => {
    const xml = writeCollada(singleQuadDoc());
    expect(xml.startsWith(`<?xml version="1.0" encoding="utf-8"?>`)).toBe(
      true,
    );
    expect(xml).toContain(
      `<COLLADA xmlns="http://www.collada.org/2005/11/COLLADASchema" version="1.4.1">`,
    );
    expect(xml.trimEnd().endsWith(`</COLLADA>`)).toBe(true);
  });

  it("declares the Z-up axis and meter unit SketchUp expects", () => {
    const xml = writeCollada(singleQuadDoc());
    expect(xml).toMatch(/<unit name="meter" meter="1"\/>/);
    expect(xml).toMatch(/<up_axis>Z_UP<\/up_axis>/);
  });

  it("has all four libraries plus a <scene>", () => {
    const xml = writeCollada(singleQuadDoc());
    expect(xml).toContain(`<library_effects>`);
    expect(xml).toContain(`<library_materials>`);
    expect(xml).toContain(`<library_geometries>`);
    expect(xml).toContain(`<library_visual_scenes>`);
    expect(xml).toContain(`<instance_visual_scene url="#DefaultScene"/>`);
  });
});

describe("writeCollada — geometry encoding", () => {
  it("emits one <geometry> per mesh, with positions / normals / triangles", () => {
    const xml = writeCollada(singleQuadDoc());
    // Geometry id matches the mesh id.
    expect(xml).toContain(`<geometry id="geom_0" name="geom_0">`);
    // 12 floats for positions (4 verts × 3), 12 for normals.
    expect(xml).toContain(`<float_array id="geom_0-positions-array" count="12">`);
    expect(xml).toContain(`<float_array id="geom_0-normals-array" count="12">`);
    // 2 triangles → count="2".
    expect(xml).toMatch(/<triangles material="maquett_building" count="2">/);
  });

  it("formats positions with six decimal places", () => {
    const xml = writeCollada(singleQuadDoc());
    expect(xml).toContain(
      `<float_array id="geom_0-positions-array" count="12">0.000000 0.000000 0.000000 1.000000 0.000000 0.000000 1.000000 1.000000 0.000000 0.000000 1.000000 0.000000</float_array>`,
    );
  });

  it("emits explicit indices when provided and sequential indices otherwise", () => {
    const indexedXml = writeCollada(singleQuadDoc());
    expect(indexedXml).toContain(`<p>0 1 2 0 2 3</p>`);

    const nonIndexed = singleQuadDoc();
    nonIndexed.groups[0].meshes[0] = {
      ...nonIndexed.groups[0].meshes[0],
      indices: null,
      // Non-indexed quad needs 6 verts (2 triangles × 3 each).
      positions: [
        0, 0, 0, 1, 0, 0, 1, 1, 0,
        0, 0, 0, 1, 1, 0, 0, 1, 0,
      ],
      normals: [
        0, 0, 1, 0, 0, 1, 0, 0, 1,
        0, 0, 1, 0, 0, 1, 0, 0, 1,
      ],
    };
    const xml = writeCollada(nonIndexed);
    expect(xml).toContain(`<p>0 1 2 3 4 5</p>`);
    expect(xml).toMatch(/<triangles material="maquett_building" count="2">/);
  });
});

describe("writeCollada — materials and visual scene", () => {
  it("emits one <effect> + one <material> per material record, linked", () => {
    const xml = writeCollada(singleQuadDoc());
    expect(xml).toContain(`<effect id="maquett_building-effect">`);
    expect(xml).toContain(
      `<material id="maquett_building" name="maquett_building">`,
    );
    expect(xml).toContain(
      `<instance_effect url="#maquett_building-effect"/>`,
    );
    // Phong with the diffuse colour from the input.
    expect(xml).toContain(
      `<color sid="diffuse">0.7060 0.4900 0.3140 1.0000</color>`,
    );
  });

  it("nests one <node> per top-level group, each containing per-mesh nodes", () => {
    const xml = writeCollada(singleQuadDoc());
    expect(xml).toContain(`<node id="maquett_export" name="maquett_export">`);
    expect(xml).toContain(`<node id="grp_buildings" name="buildings">`);
    expect(xml).toContain(`<node id="geom_0-node" name="geom_0">`);
    expect(xml).toContain(`<instance_geometry url="#geom_0">`);
    // Material binding maps the triangle's symbol to the material target.
    expect(xml).toContain(
      `<instance_material symbol="maquett_building" target="#maquett_building"/>`,
    );
  });

  it("falls back to a default material when emitMaterials is false", () => {
    const doc = singleQuadDoc();
    doc.emitMaterials = false;
    const xml = writeCollada(doc);
    expect(xml).toContain(`<material id="default" name="default">`);
    // Every <instance_material> targets #default in the no-materials path.
    expect(xml).toContain(`target="#default"`);
    expect(xml).not.toContain(`target="#maquett_building"`);
  });
});

describe("writeCollada — robustness", () => {
  it("escapes XML-unsafe characters in names", () => {
    const doc: ColladaDocument = {
      groups: [
        {
          id: "grp_test",
          name: "te<st>",
          meshes: [
            {
              ...quad("geom_x", "weird&name"),
              name: 'a "quoted" name',
            },
          ],
        },
      ],
      materials: [
        {
          name: "weird&name",
          color: [1, 0, 0],
          opacity: 1,
        },
      ],
      emitMaterials: true,
    };
    const xml = writeCollada(doc);
    expect(xml).toContain(`name="te&lt;st&gt;"`);
    expect(xml).toContain(`name="a &quot;quoted&quot; name"`);
    expect(xml).toContain(`<material id="weird&amp;name"`);
    expect(xml).toContain(`symbol="weird&amp;name"`);
    expect(xml).not.toContain(`name="te<st>"`);
  });

  it("emits a stub geometry when a mesh has zero vertices", () => {
    const doc = singleQuadDoc();
    doc.groups[0].meshes[0] = {
      ...doc.groups[0].meshes[0],
      positions: [],
      normals: [],
      indices: null,
    };
    const xml = writeCollada(doc);
    // Stub <mesh/> rather than a malformed <triangles count="0">.
    expect(xml).toContain(`<geometry id="geom_0" name="geom_0">`);
    expect(xml).toContain(`<mesh/>`);
  });

  it("replaces NaN / Infinity in positions with 0", () => {
    const doc = singleQuadDoc();
    doc.groups[0].meshes[0] = {
      ...doc.groups[0].meshes[0],
      positions: [NaN, Infinity, -Infinity, 0, 0, 0, 1, 0, 0, 0, 1, 0],
      indices: [0, 1, 2, 0, 2, 3],
    };
    const xml = writeCollada(doc);
    // The first three values become "0", the rest are formatted normally.
    expect(xml).toContain(
      `<float_array id="geom_0-positions-array" count="12">0 0 0 0.000000 0.000000 0.000000 1.000000 0.000000 0.000000 0.000000 1.000000 0.000000</float_array>`,
    );
  });

  it("emits a transparency block only when opacity < 1", () => {
    const opaque = writeCollada(singleQuadDoc());
    expect(opaque).not.toContain(`<transparency>`);

    const doc = singleQuadDoc();
    doc.materials[0].opacity = 0.5;
    const translucent = writeCollada(doc);
    expect(translucent).toContain(`<transparency>`);
    expect(translucent).toContain(`<float>0.5000</float>`);
  });
});
