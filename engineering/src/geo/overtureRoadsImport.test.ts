import { describe, it, expect } from "vitest";
import { bboxToProjection } from "./coordinateConvert";
import { overtureFeaturesToRoadPaths } from "./overtureRoadsImport";

const proj = bboxToProjection({
  north: 0.01,
  south: 0,
  west: 0,
  east: 0.01,
});

describe("overtureFeaturesToRoadPaths", () => {
  it("projects a fully-inside centreline and preserves class", () => {
    const out = overtureFeaturesToRoadPaths(
      [
        {
          coords: [
            [0.002, 0.002],
            [0.005, 0.005],
            [0.008, 0.003],
          ],
          class: "primary",
        },
      ],
      proj,
    );
    expect(out.length).toBe(1);
    expect(out[0].class).toBe("primary");
    expect(out[0].coords.length).toBe(3);
    // projected to world metres, all finite + non-negative inside the bbox
    for (const [x, z] of out[0].coords) {
      expect(Number.isFinite(x)).toBe(true);
      expect(Number.isFinite(z)).toBe(true);
    }
  });

  it("omits the class field entirely when Overture has no class", () => {
    const [p] = overtureFeaturesToRoadPaths(
      [
        {
          coords: [
            [0.002, 0.002],
            [0.004, 0.004],
          ],
        },
      ],
      proj,
    );
    expect("class" in p).toBe(false);
  });

  it("skips degenerate centrelines (< 2 vertices)", () => {
    expect(
      overtureFeaturesToRoadPaths(
        [{ coords: [[0.002, 0.002]], class: "service" }],
        proj,
      ),
    ).toEqual([]);
  });

  it("clips a centreline that runs outside the bbox", () => {
    const out = overtureFeaturesToRoadPaths(
      [
        {
          coords: [
            [0.004, 0.004],
            [0.5, 0.5], // far outside — clipped at the bbox edge
          ],
          class: "trunk",
        },
      ],
      proj,
    );
    // still yields a path, every vertex within the projected world bounds
    expect(out.length).toBeGreaterThanOrEqual(1);
    for (const sub of out) {
      for (const [x, z] of sub.coords) {
        expect(x).toBeGreaterThanOrEqual(-1e-6);
        expect(x).toBeLessThanOrEqual(proj.worldWidth + 1e-6);
        expect(z).toBeGreaterThanOrEqual(-1e-6);
        expect(z).toBeLessThanOrEqual(proj.worldHeight + 1e-6);
      }
    }
  });
});
