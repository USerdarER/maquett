import { describe, it, expect } from "vitest";
import {
  extractOvertureFeatures,
  ringIntersectsBbox,
} from "./overtureBuildings";

const square = [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 0],
];

describe("extractOvertureFeatures", () => {
  it("maps a Polygon with height/num_floors/name", () => {
    const out = extractOvertureFeatures(
      { type: "Polygon", coordinates: [square] },
      { height: 12.5, num_floors: 4, name: "Galata" },
    );
    expect(out).toEqual([
      {
        ring: [
          [0, 0],
          [1, 0],
          [1, 1],
          [0, 0],
        ],
        height: 12.5,
        numFloors: 4,
        name: "Galata",
      },
    ]);
  });

  it("emits one feature per polygon of a MultiPolygon", () => {
    const out = extractOvertureFeatures(
      { type: "MultiPolygon", coordinates: [[square], [square]] },
      {},
    );
    expect(out.length).toBe(2);
    expect(out[0].height).toBeUndefined();
  });

  it("ignores non-positive / non-numeric height + floors and falls back to @name", () => {
    const out = extractOvertureFeatures(
      { type: "Polygon", coordinates: [square] },
      { height: 0, num_floors: "x", "@name": "Fallback" },
    );
    expect(out[0].height).toBeUndefined();
    expect(out[0].numFloors).toBeUndefined();
    expect(out[0].name).toBe("Fallback");
  });

  it("drops rings with fewer than 3 vertices", () => {
    expect(
      extractOvertureFeatures(
        { type: "Polygon", coordinates: [[[0, 0], [1, 1]]] },
        {},
      ),
    ).toEqual([]);
  });
});

describe("ringIntersectsBbox", () => {
  const bbox = { south: 0, north: 1, west: 0, east: 1 };

  it("keeps a ring overlapping the bbox", () => {
    expect(
      ringIntersectsBbox(
        [
          [0.2, 0.2],
          [0.8, 0.2],
          [0.5, 0.9],
        ],
        bbox,
      ),
    ).toBe(true);
  });

  it("keeps a ring straddling the bbox edge", () => {
    expect(
      ringIntersectsBbox(
        [
          [0.9, 0.9],
          [1.5, 0.9],
          [1.2, 1.4],
        ],
        bbox,
      ),
    ).toBe(true);
  });

  it("drops a fully disjoint ring", () => {
    expect(
      ringIntersectsBbox(
        [
          [5, 5],
          [6, 5],
          [6, 6],
        ],
        bbox,
      ),
    ).toBe(false);
  });
});
