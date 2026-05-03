import { describe, it, expect } from "vitest";
import polygonClipping from "polygon-clipping";
import {
  clipGridByPolygon,
  clipCellByPolygon,
  triangulateClippedPolygon,
  setPolygonClippingIntersection,
} from "./terrainClip";

setPolygonClippingIntersection(polygonClipping.intersection);

const SQUARE_GRID: Array<[number, number]> = [
  [0, 0],
  [10, 0],
  [10, 10],
  [0, 10],
];

const INSIDE_RECT: Array<[number, number]> = [
  [2, 2],
  [8, 2],
  [8, 8],
  [2, 8],
];

const POLYGON_FULLY_OUTSIDE: Array<[number, number]> = [
  [20, 20],
  [30, 20],
  [30, 30],
  [20, 30],
];

const POLYGON_FULLY_CONTAINING_GRID: Array<[number, number]> = [
  [-5, -5],
  [15, -5],
  [15, 15],
  [-5, 15],
];

// Same U_SHAPE used in osmImport.test.ts: a 10×10 square with a 4×7 notch
// cut from the top (x∈(3,7), z∈(3,10)). Net area = 100 - 28 = 72.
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

function ringArea(ring: Array<[number, number]>): number {
  let s = 0;
  for (let i = 0; i < ring.length; i++) {
    const [x0, z0] = ring[i];
    const [x1, z1] = ring[(i + 1) % ring.length];
    s += x0 * z1 - x1 * z0;
  }
  return Math.abs(s) * 0.5;
}

function triangulationArea(coords: number[], indices: number[]): number {
  let area = 0;
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i];
    const b = indices[i + 1];
    const c = indices[i + 2];
    const ax = coords[a * 2];
    const az = coords[a * 2 + 1];
    const bx = coords[b * 2];
    const bz = coords[b * 2 + 1];
    const cx = coords[c * 2];
    const cz = coords[c * 2 + 1];
    area += Math.abs((bx - ax) * (cz - az) - (cx - ax) * (bz - az)) * 0.5;
  }
  return area;
}

describe("clipGridByPolygon", () => {
  it("returns one polygon with the inner rect's area when grid contains an inner rect", () => {
    const out = clipGridByPolygon(SQUARE_GRID, INSIDE_RECT);
    expect(out).toHaveLength(1);
    expect(out[0].holes).toHaveLength(0);
    expect(ringArea(out[0].outer)).toBeCloseTo(36, 6);
  });

  it("returns one concave polygon (vertex count > 4, no holes) for a U-shape", () => {
    const out = clipGridByPolygon(SQUARE_GRID, U_SHAPE);
    expect(out).toHaveLength(1);
    expect(out[0].holes).toHaveLength(0);
    expect(out[0].outer.length).toBeGreaterThan(4);
    expect(ringArea(out[0].outer)).toBeCloseTo(72, 6);
  });

  it("returns an empty list when the polygon is entirely outside the grid", () => {
    const out = clipGridByPolygon(SQUARE_GRID, POLYGON_FULLY_OUTSIDE);
    expect(out).toHaveLength(0);
  });

  it("returns the grid as-is when the polygon contains the grid", () => {
    const out = clipGridByPolygon(SQUARE_GRID, POLYGON_FULLY_CONTAINING_GRID);
    expect(out).toHaveLength(1);
    expect(out[0].holes).toHaveLength(0);
    expect(ringArea(out[0].outer)).toBeCloseTo(100, 6);
  });
});

describe("clipCellByPolygon", () => {
  // Synthetic 1×1 cell sitting inside the SQUARE_GRID at (4,4)..(5,5).
  const CELL: Array<[number, number]> = [
    [4, 4],
    [5, 4],
    [5, 5],
    [4, 5],
  ];

  it("returns the cell when the cell is fully inside the polygon", () => {
    const out = clipCellByPolygon(CELL, INSIDE_RECT);
    expect(out).toHaveLength(1);
    expect(ringArea(out[0])).toBeCloseTo(1, 6);
  });

  it("returns an empty list when the cell is fully outside the polygon", () => {
    const out = clipCellByPolygon(CELL, POLYGON_FULLY_OUTSIDE);
    expect(out).toHaveLength(0);
  });

  it("returns one trimmed polygon when the cell straddles a polygon edge", () => {
    const halfRect: Array<[number, number]> = [
      [0, 0],
      [4.5, 0],
      [4.5, 10],
      [0, 10],
    ];
    const out = clipCellByPolygon(CELL, halfRect);
    expect(out).toHaveLength(1);
    expect(out[0].length).toBeGreaterThanOrEqual(3);
    expect(out[0].length).toBeLessThanOrEqual(5);
    expect(ringArea(out[0])).toBeCloseTo(0.5, 6);
  });

  it("returns two separate polygons when a U-shape's notch splits the cell", () => {
    // Wide cell at z∈[5,6], x∈[1,9] crosses the U-shape's notch (x∈(3,7))
    // — exactly the case the convex-only SH clipper can't handle.
    const wideCell: Array<[number, number]> = [
      [1, 5],
      [9, 5],
      [9, 6],
      [1, 6],
    ];
    const out = clipCellByPolygon(wideCell, U_SHAPE);
    expect(out).toHaveLength(2);
  });
});

describe("triangulateClippedPolygon", () => {
  it("returns 2 triangles for a square outer with no holes", () => {
    const square: Array<[number, number]> = [
      [0, 0],
      [10, 0],
      [10, 10],
      [0, 10],
    ];
    const { coords, indices } = triangulateClippedPolygon(square, []);
    expect(indices).toHaveLength(6);
    expect(triangulationArea(coords, indices)).toBeCloseTo(100, 6);
  });

  it("triangulates a concave U-shape with the right total area", () => {
    const { coords, indices } = triangulateClippedPolygon(U_SHAPE, []);
    expect(indices.length % 3).toBe(0);
    expect(triangulationArea(coords, indices)).toBeCloseTo(72, 6);
  });

  it("triangulates a square-with-square-hole; area = outer - hole", () => {
    const outer: Array<[number, number]> = [
      [0, 0],
      [10, 0],
      [10, 10],
      [0, 10],
    ];
    // CW for a hole (Earcut convention, also matches polygon-clipping output).
    const hole: Array<[number, number]> = [
      [3, 3],
      [3, 7],
      [7, 7],
      [7, 3],
    ];
    const { coords, indices } = triangulateClippedPolygon(outer, [hole]);
    expect(indices.length % 3).toBe(0);
    expect(indices.length).toBeGreaterThanOrEqual(8 * 3);
    expect(triangulationArea(coords, indices)).toBeCloseTo(84, 6);
  });
});
