import { describe, it, expect } from "vitest";
import { pointInRingXZ, polygonAreaXZ } from "./geometry";

const SQUARE: Array<[number, number]> = [
  [0, 0],
  [10, 0],
  [10, 10],
  [0, 10],
];

// U-shape with a notch occupying x∈(3,7), z∈(3,10).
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

describe("pointInRingXZ", () => {
  it("returns true for a point strictly inside a convex square", () => {
    expect(pointInRingXZ(5, 5, SQUARE)).toBe(true);
  });

  it("returns false for a point outside a convex square", () => {
    expect(pointInRingXZ(15, 15, SQUARE)).toBe(false);
  });

  it("returns true for a point inside the left arm of a concave U-shape", () => {
    expect(pointInRingXZ(1, 5, U_SHAPE)).toBe(true);
  });

  it("returns false for a point in the U-shape's notch (concave miss)", () => {
    expect(pointInRingXZ(5, 5, U_SHAPE)).toBe(false);
  });

  it("returns false for an empty ring without throwing", () => {
    expect(pointInRingXZ(0, 0, [])).toBe(false);
  });
});

describe("polygonAreaXZ", () => {
  it("returns 100 for a 10×10 square", () => {
    expect(polygonAreaXZ(SQUARE)).toBe(100);
  });
});
