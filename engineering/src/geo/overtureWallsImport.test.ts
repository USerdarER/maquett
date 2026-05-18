import { describe, it, expect } from "vitest";
import { bboxToProjection } from "./coordinateConvert";
import { overtureFeaturesToWalls } from "./overtureWallsImport";

const proj = bboxToProjection({
  north: 0.01,
  south: 0,
  west: 0,
  east: 0.01,
});

const path: [number, number][] = [
  [0.002, 0.002],
  [0.004, 0.003],
  [0.006, 0.002],
];

describe("overtureFeaturesToWalls", () => {
  it("applies the OSM per-kind default height/thickness for a wall", () => {
    const [w] = overtureFeaturesToWalls([{ path, class: "wall" }], proj);
    expect(w.kind).toBe("wall");
    expect(w.height).toBe(3.0);
    expect(w.thickness).toBe(0.4);
    expect(typeof w.id).toBe("string");
    expect(w.path.length).toBe(3);
  });

  it("uses the fence defaults (2.0 m / 0.15 m)", () => {
    const [w] = overtureFeaturesToWalls([{ path, class: "fence" }], proj);
    expect(w.height).toBe(2.0);
    expect(w.thickness).toBe(0.15);
  });

  it("strips a closing duplicate vertex", () => {
    const closed: [number, number][] = [...path, path[0]];
    const [w] = overtureFeaturesToWalls(
      [{ path: closed, class: "retaining_wall" }],
      proj,
    );
    expect(w.path.length).toBe(3);
    expect(w.thickness).toBe(0.4); // retaining_wall default
  });

  it("skips degenerate paths (< 2 vertices)", () => {
    expect(
      overtureFeaturesToWalls(
        [{ path: [[0.002, 0.002]], class: "wall" }],
        proj,
      ),
    ).toEqual([]);
  });
});
