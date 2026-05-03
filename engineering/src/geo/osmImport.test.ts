import { describe, it, expect } from "vitest";
import {
  osmFeaturesToBuildings,
  osmFeaturesToRoadPaths,
  osmFeaturesToLandscape,
  osmFeaturesToTrees,
  clipPolylineToPolygon,
  polyFilterArg,
  buildOverpassQuery,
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

// ---------------------------------------------------------------------------
// Polygon-import clip helpers (#113)
// ---------------------------------------------------------------------------

const SQUARE: Array<[number, number]> = [
  [0, 0],
  [10, 0],
  [10, 10],
  [0, 10],
];

// U-shape with a notch occupying x∈(3,7), z∈(3,10). A horizontal cut at z=5
// passes out → in (left arm) → out (notch) → in (right arm) → out, producing
// 2 sub-paths from a single straight polyline.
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

describe("clipPolylineToPolygon", () => {
  it("returns the polyline unchanged when both endpoints are inside", () => {
    const out = clipPolylineToPolygon(
      [
        [2, 2],
        [8, 8],
      ],
      SQUARE,
    );
    expect(out).toHaveLength(1);
    expect(out[0]).toEqual([
      [2, 2],
      [8, 8],
    ]);
  });

  it("returns an empty array when the polyline is entirely outside", () => {
    expect(
      clipPolylineToPolygon(
        [
          [-5, -5],
          [-1, -1],
        ],
        SQUARE,
      ),
    ).toEqual([]);
  });

  it("clips one endpoint to the polygon boundary", () => {
    const out = clipPolylineToPolygon(
      [
        [5, 5],
        [15, 5],
      ],
      SQUARE,
    );
    expect(out).toHaveLength(1);
    expect(out[0][0]).toEqual([5, 5]);
    // Last vertex is the intersection with the right edge x=10 at z=5.
    expect(out[0][out[0].length - 1]).toEqual([10, 5]);
  });

  it("clips a segment that enters and exits to a single inside span", () => {
    const out = clipPolylineToPolygon(
      [
        [-5, 5],
        [15, 5],
      ],
      SQUARE,
    );
    expect(out).toHaveLength(1);
    // Span is from the left-edge crossing (0, 5) to the right-edge crossing (10, 5).
    expect(out[0]).toEqual([
      [0, 5],
      [10, 5],
    ]);
  });

  it("emits two sub-paths through a concave U-shape's notch", () => {
    const out = clipPolylineToPolygon(
      [
        [-5, 5],
        [15, 5],
      ],
      U_SHAPE,
    );
    expect(out).toHaveLength(2);
    // Left arm: from x=0 to the notch wall x=3.
    expect(out[0]).toEqual([
      [0, 5],
      [3, 5],
    ]);
    // Right arm: from the notch wall x=7 to x=10.
    expect(out[1]).toEqual([
      [7, 5],
      [10, 5],
    ]);
  });

  it("returns [] when coords has fewer than 2 vertices", () => {
    expect(clipPolylineToPolygon([], SQUARE)).toEqual([]);
    expect(clipPolylineToPolygon([[5, 5]], SQUARE)).toEqual([]);
  });

  it("returns [] when polygon has fewer than 3 vertices", () => {
    expect(
      clipPolylineToPolygon(
        [
          [0, 0],
          [10, 10],
        ],
        [],
      ),
    ).toEqual([]);
    expect(
      clipPolylineToPolygon(
        [
          [0, 0],
          [10, 10],
        ],
        [[0, 0], [1, 1]],
      ),
    ).toEqual([]);
  });
});

describe("polyFilterArg", () => {
  it("formats a [lon, lat] ring as space-separated lat-lon pairs", () => {
    // Open ring: not closed (first !== last), so the helper appends the first
    // vertex to close it. Input is [lon, lat]; output is "lat lon …".
    expect(polyFilterArg([[0, 1], [1, 1], [1, 0]])).toBe("1 0 1 1 0 1 1 0");
  });

  it("does not duplicate the closing vertex when the ring is already closed", () => {
    // Closed ring (first === last) — must not append again.
    expect(polyFilterArg([[0, 1], [1, 1], [1, 0], [0, 1]])).toBe("1 0 1 1 0 1 1 0");
  });

  it("returns an empty string for an empty ring", () => {
    expect(polyFilterArg([])).toBe("");
  });

  it("locks in current behavior for a single-vertex ring (auto-closed to itself)", () => {
    // first === last (same array element) → no appending, single "lat lon" out.
    expect(polyFilterArg([[2, 5]])).toBe("5 2");
  });
});

describe("buildOverpassQuery", () => {
  const bbox = { south: 0, west: 0, north: 1, east: 1 };

  it("builds a [bbox:…]-only query when no polygon is supplied", () => {
    const q = buildOverpassQuery(bbox);
    expect(q).toContain("[out:json][bbox:0,0,1,1];");
    expect(q).not.toContain("(poly:");
    expect(q).toContain('way["building"];');
    expect(q.endsWith("out skel qt;")).toBe(true);
  });

  it("builds a per-statement (poly:…) query when a polygon is supplied", () => {
    const q = buildOverpassQuery(bbox, [[0, 0], [1, 0], [1, 1]]);
    // No global bbox — polygon mode replaces it.
    expect(q).toContain("[out:json];");
    expect(q).not.toContain("[bbox:");
    // Per-statement suffix — every OSM_STATEMENT line carries the same suffix.
    expect(q).toContain('way["building"](poly:"0 0 0 1 1 1 0 0");');
    expect(q).toContain('node["natural"="tree"](poly:"0 0 0 1 1 1 0 0");');
  });

  it("falls back to bbox mode when the polygon has fewer than 3 vertices", () => {
    // The `>= 3` guard at line 111 protects against degenerate polygon inputs.
    const q = buildOverpassQuery(bbox, [[0, 0], [1, 1]]);
    expect(q).toContain("[bbox:0,0,1,1];");
    expect(q).not.toContain("(poly:");
  });
});
