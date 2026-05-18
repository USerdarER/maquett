import { describe, it, expect } from "vitest";
import {
  extractOvertureWater,
  extractOvertureLandUse,
  ringIntersectsBbox,
} from "./overtureLandscape";

const square = [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 0],
];

describe("extractOvertureWater", () => {
  it("maps any water polygon to kind=water (outer ring only)", () => {
    const out = extractOvertureWater({
      type: "Polygon",
      coordinates: [square, square], // 2nd = hole, dropped
    });
    expect(out).toEqual([
      {
        ring: [
          [0, 0],
          [1, 0],
          [1, 1],
          [0, 0],
        ],
        kind: "water",
      },
    ]);
  });

  it("emits one feature per polygon of a MultiPolygon", () => {
    const out = extractOvertureWater({
      type: "MultiPolygon",
      coordinates: [[square], [square]],
    });
    expect(out.length).toBe(2);
    expect(out[0].kind).toBe("water");
  });
});

describe("extractOvertureLandUse", () => {
  it("maps a green subtype to kind=park", () => {
    const out = extractOvertureLandUse(
      { type: "Polygon", coordinates: [square] },
      { subtype: "park" },
    );
    expect(out[0].kind).toBe("park");
  });

  it("maps a pedestrian subtype to kind=plaza", () => {
    const out = extractOvertureLandUse(
      { type: "Polygon", coordinates: [square] },
      { subtype: "pedestrian" },
    );
    expect(out[0].kind).toBe("plaza");
  });

  it("drops unknown / non-massing subtypes (residential, land_cover, …)", () => {
    expect(
      extractOvertureLandUse(
        { type: "Polygon", coordinates: [square] },
        { subtype: "residential" },
      ),
    ).toEqual([]);
    expect(
      extractOvertureLandUse(
        { type: "Polygon", coordinates: [square] },
        {},
      ),
    ).toEqual([]);
  });

  it("drops rings with fewer than 3 vertices", () => {
    expect(
      extractOvertureLandUse(
        { type: "Polygon", coordinates: [[[0, 0], [1, 1]]] },
        { subtype: "park" },
      ),
    ).toEqual([]);
  });
});

describe("ringIntersectsBbox", () => {
  const bbox = { south: 0, north: 1, west: 0, east: 1 };

  it("keeps an overlapping ring", () => {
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
