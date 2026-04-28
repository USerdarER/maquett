import { describe, it, expect } from "vitest";
import {
  osmFeaturesToBuildings,
  osmFeaturesToRoadPaths,
  osmFeaturesToLandscape,
  osmFeaturesToTrees,
} from "./osmImport";
import { bboxToProjection } from "./coordinateConvert";
import sample from "./__fixtures__/overpass-sample.json" with { type: "json" };

// JSON imports widen the discriminator field (`type: "node"` etc.) to `string`,
// which prevents structural narrowing onto the converters' OsmResponse union.
// Cast through the function's parameter type so the cast tracks the source if
// the converter signature ever changes.
const data = sample as unknown as Parameters<typeof osmFeaturesToBuildings>[0];

const proj = bboxToProjection({
  north: 0.001,
  south: 0,
  west: 0,
  east: 0.001,
});

describe("osmFeaturesToBuildings", () => {
  it("converts a closed `building=yes` way into one Building", () => {
    const buildings = osmFeaturesToBuildings(data, proj);
    expect(buildings).toHaveLength(1);
    const b = buildings[0];
    // Closing duplicate stripped by polygonToBuilding → 4 unique vertices.
    expect(b.footprint).toBeDefined();
    expect(b.footprint!.length).toBe(4);
    // No `building:levels` / `height` tag → falls back to DEFAULT_FLOORS = 3.
    expect(b.floors).toBe(3);
    // Both extents are non-zero (square footprint, ~88 × 89 m at the equator).
    expect(b.w).toBeGreaterThan(0);
    expect(b.d).toBeGreaterThan(0);
  });
});

describe("osmFeaturesToRoadPaths", () => {
  it("converts a `highway=residential` way into one RoadPath with class set", () => {
    const paths = osmFeaturesToRoadPaths(data, proj);
    expect(paths).toHaveLength(1);
    expect(paths[0].class).toBe("residential");
    expect(paths[0].coords).toHaveLength(2);
  });
});

describe("osmFeaturesToLandscape", () => {
  it("converts a `leisure=park` ring into one park LandscapeArea", () => {
    const landscape = osmFeaturesToLandscape(data, proj);
    expect(landscape).toHaveLength(1);
    expect(landscape[0].kind).toBe("park");
    // 4 unique vertices after closing-duplicate strip.
    expect(landscape[0].ring).toHaveLength(4);
  });
});

describe("osmFeaturesToTrees", () => {
  it("returns an empty array when no node carries `natural=tree`", () => {
    // Negative case: the fixture has zero tree nodes, so the converter must
    // return [] — confirms the `natural=tree` filter doesn't false-positive
    // on the building/road/park nodes.
    expect(osmFeaturesToTrees(data, proj)).toEqual([]);
  });
});
