import { describe, it, expect } from "vitest";
import { extractOvertureRoads, lineIntersectsBbox } from "./overtureRoads";

const line = [
  [0, 0],
  [1, 1],
  [2, 0],
];

describe("extractOvertureRoads", () => {
  it("maps a LineString with class", () => {
    const out = extractOvertureRoads(
      { type: "LineString", coordinates: line },
      { class: "primary", subtype: "road" },
    );
    expect(out).toEqual([
      {
        coords: [
          [0, 0],
          [1, 1],
          [2, 0],
        ],
        class: "primary",
      },
    ]);
  });

  it("emits one feature per line of a MultiLineString", () => {
    const out = extractOvertureRoads(
      { type: "MultiLineString", coordinates: [line, line] },
      { class: "residential" },
    );
    expect(out.length).toBe(2);
    expect(out[1].class).toBe("residential");
  });

  it("drops non-road subtypes (rail / water) and falls back to subclass", () => {
    expect(
      extractOvertureRoads(
        { type: "LineString", coordinates: line },
        { subtype: "rail" },
      ),
    ).toEqual([]);
    const out = extractOvertureRoads(
      { type: "LineString", coordinates: line },
      { subtype: "road", subclass: "parking_aisle" },
    );
    expect(out[0].class).toBe("parking_aisle");
  });

  it("drops degenerate lines (< 2 vertices)", () => {
    expect(
      extractOvertureRoads(
        { type: "LineString", coordinates: [[0, 0]] },
        { subtype: "road" },
      ),
    ).toEqual([]);
  });
});

describe("lineIntersectsBbox", () => {
  const bbox = { south: 0, north: 1, west: 0, east: 1 };

  it("keeps a line crossing the bbox", () => {
    expect(
      lineIntersectsBbox(
        [
          [-0.5, 0.5],
          [1.5, 0.5],
        ],
        bbox,
      ),
    ).toBe(true);
  });

  it("drops a fully disjoint line", () => {
    expect(
      lineIntersectsBbox(
        [
          [5, 5],
          [6, 6],
        ],
        bbox,
      ),
    ).toBe(false);
  });
});
