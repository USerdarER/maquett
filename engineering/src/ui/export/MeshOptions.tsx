// 3D-mesh option block — used by OBJ / FBX / glTF / STL / SKP. Mirrors the
// design at workspace-export.jsx lines 89–120.
//
// Functional in this phase: Geometry toggles + Materials.IncludeMaterials.
// Decorative-only (visual no-op until later phases): Mesh sliders, the three
// Mesh row toggles (Triangulate / Weld / Merge by material), Bake textures,
// the Coordinates dropdown.

import type { GeometryFlags } from "../../export/types";
import { Icons } from "../icons";
import { RowToggle } from "../widgets/RowToggle";
import { Slider } from "../widgets/Slider";
import { NumberField } from "../widgets/NumberField";
import { SectionLabel } from "../widgets/SectionLabel";
import type { MeshDecorativeState } from "./meshOptionsState";

type Props = {
  geometry: GeometryFlags;
  setGeometry: (next: GeometryFlags) => void;
  includeMaterials: boolean;
  setIncludeMaterials: (next: boolean) => void;
  decorative: MeshDecorativeState;
  setDecorative: (next: MeshDecorativeState) => void;
};

export function MeshOptions({
  geometry,
  setGeometry,
  includeMaterials,
  setIncludeMaterials,
  decorative,
  setDecorative,
}: Props) {
  // Helpers to update one key at a time — keeps the JSX terse below.
  const toggleGeometry = (key: keyof GeometryFlags) =>
    setGeometry({ ...geometry, [key]: !geometry[key] });
  const setDeco = <K extends keyof MeshDecorativeState>(
    key: K,
    value: MeshDecorativeState[K],
  ) => setDecorative({ ...decorative, [key]: value });

  return (
    <>
      <SectionLabel>Geometry</SectionLabel>
      <div className="mb-[18px] flex flex-col gap-2">
        <RowToggle
          icon={<Icons.Building size={13} />}
          label="Buildings"
          active={geometry.buildings}
          onClick={() => toggleGeometry("buildings")}
        />
        {/* ADR-038: detail-flag features now reach the export pipeline.
            Landmarks/Monuments/Walls default ON (typical city exports want
            them); Plazas defaults OFF mirroring Trees. */}
        <RowToggle
          icon={<Icons.Roof size={13} />}
          label="Landmarks"
          active={geometry.landmarks}
          onClick={() => toggleGeometry("landmarks")}
        />
        <RowToggle
          icon={<Icons.Annotate size={13} />}
          label="Monuments"
          active={geometry.monuments}
          onClick={() => toggleGeometry("monuments")}
        />
        <RowToggle
          icon={<Icons.Section size={13} />}
          label="Walls"
          active={geometry.walls}
          onClick={() => toggleGeometry("walls")}
        />
        <RowToggle
          icon={<Icons.Terrain size={13} />}
          label="Terrain mesh"
          active={geometry.terrain}
          onClick={() => toggleGeometry("terrain")}
        />
        <RowToggle
          icon={<Icons.Road size={13} />}
          label="Roads"
          active={geometry.roads}
          onClick={() => toggleGeometry("roads")}
        />
        <RowToggle
          icon={<Icons.Plan size={13} />}
          label="Plazas"
          active={geometry.plazas}
          onClick={() => toggleGeometry("plazas")}
        />
        <RowToggle
          icon={<Icons.Tree size={13} />}
          label="Trees & greenery"
          active={geometry.trees}
          onClick={() => toggleGeometry("trees")}
        />
      </div>

      <SectionLabel>Mesh</SectionLabel>
      <Slider
        label="Detail"
        value={decorative.detail}
        min={0}
        max={3}
        onChange={(n) => setDeco("detail", n)}
      />
      <NumberField
        label="Triangle limit"
        value={decorative.triangleLimit}
        onChange={(n) => setDeco("triangleLimit", n)}
        suffix="tri"
      />
      <div className="h-3.5" />
      <div className="mb-[18px] flex flex-col gap-2">
        <RowToggle
          icon={<Icons.Plus size={13} />}
          label="Triangulate"
          active={decorative.triangulate}
          onClick={() => setDeco("triangulate", !decorative.triangulate)}
        />
        <RowToggle
          icon={<Icons.Plus size={13} />}
          label="Weld vertices"
          active={decorative.weldVertices}
          onClick={() => setDeco("weldVertices", !decorative.weldVertices)}
        />
        <RowToggle
          icon={<Icons.Plus size={13} />}
          label="Merge by material"
          active={decorative.mergeByMaterial}
          onClick={() => setDeco("mergeByMaterial", !decorative.mergeByMaterial)}
        />
      </div>

      <SectionLabel>Materials</SectionLabel>
      <div className="mb-[18px] flex flex-col gap-2">
        <RowToggle
          icon={<Icons.Paint size={13} />}
          label="Include materials"
          active={includeMaterials}
          onClick={() => setIncludeMaterials(!includeMaterials)}
        />
        <RowToggle
          icon={<Icons.Camera size={13} />}
          label="Bake textures"
          active={decorative.bakeTextures}
          onClick={() => setDeco("bakeTextures", !decorative.bakeTextures)}
        />
      </div>

      <SectionLabel>Coordinates</SectionLabel>
      <select
        value={decorative.coordinateSystem}
        onChange={(e) =>
          setDeco("coordinateSystem", e.target.value as MeshDecorativeState["coordinateSystem"])
        }
        className="mb-3 w-full rounded border border-stroke bg-black/20 px-2 py-1.5 font-mono text-[11px] text-hi outline-none"
      >
        <option value="y-up-m">Y-up · meters (Three.js, Blender)</option>
        <option value="z-up-m">Z-up · meters (Rhino, AutoCAD, SketchUp)</option>
        <option value="y-up-cm">Y-up · centimeters (Unity)</option>
      </select>
    </>
  );
}
