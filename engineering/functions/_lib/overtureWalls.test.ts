import { describe, it, expect } from "vitest";
import { extractOvertureBarriers, lineIntersectsBbox } from "./overtureWalls";

const line = [
  [0, 0],
  [1, 0],
  [1, 1],
];

describe("extractOvertureBarriers", () => {
  it("maps a supported barrier class LineString", () => {
    const out = extractOvertureBarriers(
      { type: "LineString", coordinates: line },
      { subtype: "barrier", class: "city_wall" },
    );
    expect(out).toEqual([
      {
        path: [
          [0, 0],
          [1, 0],
          [1, 1],
        ],
        class: "city_wall",
      },
    ]);
  });

  it("emits one feature per line of a MultiLineString", () => {
    const out = extractOvertureBarriers(
      { type: "MultiLineString", coordinates: [line, line] },
      { subtype: "barrier", class: "fence" },
    );
    expect(out.length).toBe(2);
    expect(out[0].class).toBe("fence");
  });

  it("drops unsupported classes and non-barrier subtypes", () => {
    expect(
      extractOvertureBarriers(
        { type: "LineString", coordinates: line },
        { subtype: "barrier", class: "hedge" },
      ),
    ).toEqual([]);
    expect(
      extractOvertureBarriers(
        { type: "LineString", coordinates: line },
        { subtype: "pier", class: "wall" },
      ),
    ).toEqual([]);
  });

  it("drops degenerate lines (< 2 vertices)", () => {
    expect(
      extractOvertureBarriers(
        { type: "LineString", coordinates: [[0, 0]] },
        { subtype: "barrier", class: "wall" },
      ),
    ).toEqual([]);
  });
});

describe("lineIntersectsBbox", () => {
  const bbox = { south: 0, north: 1, west: 0, east: 1 };

  it("keeps a straddling line", () => {
    expect(
      lineIntersectsBbox(
        [
          [0.9, 0.9],
          [1.5, 1.5],
        ],
        bbox,
      ),
    ).toBe(true);
  });

  it("drops a fully disjoint line", () => {
    expect(
      lineIntersectsBbox(
        [
          [-5, -5],
          [-6, -6],
        ],
        bbox,
      ),
    ).toBe(false);
  });
});
