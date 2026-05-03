import { describe, it, expect } from "vitest";
import { buildingFullyInsidePolygon } from "./importOrchestrator";

const SQUARE: Array<[number, number]> = [
  [0, 0],
  [10, 0],
  [10, 10],
  [0, 10],
];
const SQUARE_AABB: [number, number, number, number] = [0, 0, 10, 10];

// U-shape with a notch occupying x∈(3,7), z∈(3,10). Footprints sitting in
// the notch live inside the AABB but outside the polygon ring — exercising
// the second guard (pointInRing) after the AABB short-circuit passes.
const U_SHAPE: Array<[number, number]> = [
  [0, 0],
  [10, 0],
  [10, 10],
  [7, 10],
  [7, 3],
  [3, 3],
  [3, 10],
  [0, 10],
];
const U_SHAPE_AABB: [number, number, number, number] = [0, 0, 10, 10];

describe("buildingFullyInsidePolygon", () => {
  it("returns true when every footprint vertex is inside the polygon", () => {
    const footprint: Array<[number, number]> = [
      [2, 2],
      [8, 2],
      [8, 8],
      [2, 8],
    ];
    expect(buildingFullyInsidePolygon(footprint, SQUARE, SQUARE_AABB)).toBe(true);
  });

  it("returns false on the AABB short-circuit when any vertex is outside the bbox", () => {
    const footprint: Array<[number, number]> = [
      [2, 2],
      [8, 2],
      [8, 8],
      [15, 8],
    ];
    expect(buildingFullyInsidePolygon(footprint, SQUARE, SQUARE_AABB)).toBe(false);
  });

  it("returns false when a vertex is inside the AABB but in a concave notch", () => {
    // (5, 5) sits in the U-shape's notch — passes the AABB check but fails
    // pointInRing. This guards the predicate's second-line correctness.
    const footprint: Array<[number, number]> = [
      [1, 5],
      [5, 5],
      [5, 7],
      [1, 7],
    ];
    expect(buildingFullyInsidePolygon(footprint, U_SHAPE, U_SHAPE_AABB)).toBe(false);
  });

  it("returns true vacuously for an empty footprint (locks in current behavior)", () => {
    expect(buildingFullyInsidePolygon([], SQUARE, SQUARE_AABB)).toBe(true);
  });
});
