import { describe, it, expect } from "vitest";
import { bboxToProjection } from "./coordinateConvert";
import { overtureFeaturesToBuildings } from "./overtureImport";

const proj = bboxToProjection({
  north: 0.01,
  south: 0,
  west: 0,
  east: 0.01,
});

// ~222 m square, well above MIN_FOOTPRINT — projects to a real building.
const ring: [number, number][] = [
  [0.001, 0.001],
  [0.003, 0.001],
  [0.003, 0.003],
  [0.001, 0.003],
];

describe("overtureFeaturesToBuildings", () => {
  it("maps an explicit height (metres) onto Building.height + derives floors", () => {
    const [b] = overtureFeaturesToBuildings(
      [{ ring, height: 32, name: "Tower" }],
      proj,
    );
    expect(b.height).toBe(32);
    expect(b.name).toBe("Tower");
    expect(b.floors).toBe(Math.round(32 / 3.2)); // 10
  });

  it("uses num_floors when no height is given (no explicit Building.height)", () => {
    const [b] = overtureFeaturesToBuildings([{ ring, numFloors: 4 }], proj);
    expect(b.height).toBeUndefined();
    expect(b.floors).toBe(4);
  });

  it("falls back to the default floor count when neither is present", () => {
    const [b] = overtureFeaturesToBuildings([{ ring }], proj);
    expect(b.height).toBeUndefined();
    expect(b.floors).toBe(3);
  });

  it("skips degenerate rings (< 3 vertices)", () => {
    const out = overtureFeaturesToBuildings(
      [
        { ring: [[0, 0], [1, 1]] as [number, number][] },
        { ring, name: "Keep" },
      ],
      proj,
    );
    expect(out.length).toBe(1);
    expect(out[0].name).toBe("Keep");
  });
});
