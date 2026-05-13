import { describe, it, expect } from "vitest";
import {
  osmFeaturesToBuildings,
  osmFeaturesToRoadPaths,
  osmFeaturesToLandscape,
  osmFeaturesToTrees,
  synthesiseSeaPolygons,
} from "./osmImport";
import { bboxToProjection } from "./coordinateConvert";
import { DEFAULT_DETAIL_FLAGS } from "./types";
import sample from "./__fixtures__/overpass-sample.json" with { type: "json" };

// JSON imports widen the discriminator field (`type: "node"` etc.) to `string`,
// which prevents structural narrowing onto the converters' OsmResponse union.
// Cast through the function's parameter type so the cast tracks the source if
// the converter signature ever changes.
const data = sample as unknown as Parameters<typeof osmFeaturesToBuildings>[0];
type OsmResp = Parameters<typeof synthesiseSeaPolygons>[0];

const proj = bboxToProjection({
  north: 0.001,
  south: 0,
  west: 0,
  east: 0.001,
});

// ADR-039 / ADR-040 / ADR-041 retired several flags — the converters always
// include their tag-derived features. The remaining defaults (walls /
// plazas / terrainHugging) are all OFF, matching the user-facing defaults.
const detail = DEFAULT_DETAIL_FLAGS;

describe("osmFeaturesToBuildings", () => {
  it("converts a closed `building=yes` way into one Building", () => {
    const buildings = osmFeaturesToBuildings(data, proj, detail);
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
    // Fixture way has no `name` tag → field stays undefined so the Selection
    // panel falls back to its index-based `Building #N` label.
    expect(b.name).toBeUndefined();
  });

  // OSM `name` tag is captured at import so the Selection panel can show the
  // real building name (e.g. "Dolmabahçe Sarayı") instead of the index-based
  // `Building #N` fallback. Unicode included to assert tags pass through
  // unchanged (Turkish ş / ç / ğ / Arabic / CJK all use the same code path).
  it("captures `tags.name` onto `Building.name` when present", () => {
    const fixture = {
      elements: [
        { type: "node", id: 1, lat: 0.0001, lon: 0.0001 },
        { type: "node", id: 2, lat: 0.0001, lon: 0.0009 },
        { type: "node", id: 3, lat: 0.0009, lon: 0.0009 },
        { type: "node", id: 4, lat: 0.0009, lon: 0.0001 },
        {
          type: "way",
          id: 100,
          nodes: [1, 2, 3, 4, 1],
          tags: { building: "yes", name: "Dolmabahçe Sarayı" },
        },
      ],
    } as unknown as Parameters<typeof osmFeaturesToBuildings>[0];

    const buildings = osmFeaturesToBuildings(fixture, proj, detail);
    expect(buildings).toHaveLength(1);
    expect(buildings[0].name).toBe("Dolmabahçe Sarayı");
  });

  // Regression: `!!tags["building:part"]` was truthy for the literal string
  // "no", so a Simple-3D-Buildings parent envelope tagged `building:part=no`
  // (the OSM convention for "this is the outer building, not a part") was
  // misclassified as a part. The part branch reads height/min_height
  // directly and bypasses the cover test, so the envelope emitted alongside
  // its real `building:part=yes` features instead of being dropped. Visible
  // on the Eiffel Tower (way 5013364, `min_height=0`, `height=330`,
  // `tourism=attraction`): rendered as a 330 m landmark-tinted extrusion
  // overlapping the actual étage parts in the Buildings layer.
  it("treats `building:part=no` as a parent (cover test drops it when parts cover it)", () => {
    const fixture = {
      elements: [
        // Outer envelope — a 4-corner square spanning most of the bbox.
        { type: "node", id: 1, lat: 0.0001, lon: 0.0001 },
        { type: "node", id: 2, lat: 0.0001, lon: 0.0009 },
        { type: "node", id: 3, lat: 0.0009, lon: 0.0009 },
        { type: "node", id: 4, lat: 0.0009, lon: 0.0001 },
        // Inner part — a smaller square fully inside the envelope. Its
        // centroid lands inside the envelope's footprint so the cover test
        // would drop the envelope when it's correctly classified as a parent.
        { type: "node", id: 11, lat: 0.0003, lon: 0.0003 },
        { type: "node", id: 12, lat: 0.0003, lon: 0.0007 },
        { type: "node", id: 13, lat: 0.0007, lon: 0.0007 },
        { type: "node", id: 14, lat: 0.0007, lon: 0.0003 },
        {
          type: "way",
          id: 100,
          nodes: [1, 2, 3, 4, 1],
          // Mirrors way 5013364 (Tour Eiffel) — parent envelope explicitly
          // marked NOT a part. `tourism=attraction` is what makes the
          // pre-fix bug visually distinct: the misrouted part lands in the
          // Landmarks layer with a giant pyramidal cap.
          tags: {
            building: "yes",
            "building:part": "no",
            tourism: "attraction",
            min_height: "0",
            height: "300",
          },
        },
        {
          type: "way",
          id: 200,
          nodes: [11, 12, 13, 14, 11],
          tags: { "building:part": "yes", height: "5" },
        },
      ],
    } as unknown as Parameters<typeof osmFeaturesToBuildings>[0];

    const buildings = osmFeaturesToBuildings(fixture, proj, detail);

    // Only the actual part survives: envelope routed to `parents`, cover
    // test drops it because the part centroid is inside its footprint.
    expect(buildings).toHaveLength(1);
    expect(buildings[0].height).toBe(5);
  });

  // Companion: when a `building:part=no` envelope has no parts, it must
  // still emit (it's a normal building outline, just one with the optional
  // disambiguation tag set). Pre-fix the envelope emitted as a part with
  // baseY=min_height/height=height; post-fix it emits as a parent that
  // derives height from `building:levels` (or DEFAULT_FLOORS) and obeys the
  // detail-flag-gated parent options. We assert the parent path by checking
  // the emitted building isn't a part (i.e. `b.height` is unset — only the
  // part path stamps that field).
  it("emits a `building:part=no` envelope as a parent when it has no parts", () => {
    const fixture = {
      elements: [
        { type: "node", id: 1, lat: 0.0001, lon: 0.0001 },
        { type: "node", id: 2, lat: 0.0001, lon: 0.0009 },
        { type: "node", id: 3, lat: 0.0009, lon: 0.0009 },
        { type: "node", id: 4, lat: 0.0009, lon: 0.0001 },
        {
          type: "way",
          id: 100,
          nodes: [1, 2, 3, 4, 1],
          tags: { building: "yes", "building:part": "no" },
        },
      ],
    } as unknown as Parameters<typeof osmFeaturesToBuildings>[0];

    const buildings = osmFeaturesToBuildings(fixture, proj, detail);
    expect(buildings).toHaveLength(1);
    // Parent path leaves `height` unset (height comes from floors at render
    // time); the part path would have stamped it from the height tag. No
    // height tag here, so this also asserts the part fallback didn't fire.
    expect(buildings[0].height).toBeUndefined();
    expect(buildings[0].floors).toBe(3);
  });

  // OSM Simple-3D-Buildings landmarks (Eiffel Tower, Blue Mosque) carry the
  // `name` tag once on the parent envelope; individual `building:part`
  // features (legs, minarets, domes) are unnamed. The cover test drops the
  // parent so the parts don't z-fight under it — without name propagation,
  // every selectable part falls back to `Building #N`. This test pins that
  // covering parts inherit the dropped parent's name.
  it("propagates parent name down to covering parts when the parent is dropped", () => {
    const fixture = {
      elements: [
        { type: "node", id: 1, lat: 0.0001, lon: 0.0001 },
        { type: "node", id: 2, lat: 0.0001, lon: 0.0009 },
        { type: "node", id: 3, lat: 0.0009, lon: 0.0009 },
        { type: "node", id: 4, lat: 0.0009, lon: 0.0001 },
        { type: "node", id: 11, lat: 0.0003, lon: 0.0003 },
        { type: "node", id: 12, lat: 0.0003, lon: 0.0007 },
        { type: "node", id: 13, lat: 0.0007, lon: 0.0007 },
        { type: "node", id: 14, lat: 0.0007, lon: 0.0003 },
        {
          type: "way",
          id: 100,
          nodes: [1, 2, 3, 4, 1],
          tags: {
            building: "yes",
            "building:part": "no",
            name: "Tour Eiffel",
            height: "300",
          },
        },
        {
          type: "way",
          id: 200,
          nodes: [11, 12, 13, 14, 11],
          tags: { "building:part": "yes", height: "57" },
        },
      ],
    } as unknown as Parameters<typeof osmFeaturesToBuildings>[0];

    const buildings = osmFeaturesToBuildings(fixture, proj, detail);
    expect(buildings).toHaveLength(1);
    // Parent dropped by cover test; surviving part inherits its name.
    expect(buildings[0].height).toBe(57);
    expect(buildings[0].name).toBe("Tour Eiffel");
  });

  // Rare but real: a part can carry its own `name` (e.g. a named wing of a
  // palace with an envelope `name="Palace"`). The part's name takes
  // precedence over the parent's — the parent's name only fills in when
  // the part has none of its own.
  it("does not overwrite a part's own name with the parent's name", () => {
    const fixture = {
      elements: [
        { type: "node", id: 1, lat: 0.0001, lon: 0.0001 },
        { type: "node", id: 2, lat: 0.0001, lon: 0.0009 },
        { type: "node", id: 3, lat: 0.0009, lon: 0.0009 },
        { type: "node", id: 4, lat: 0.0009, lon: 0.0001 },
        { type: "node", id: 11, lat: 0.0003, lon: 0.0003 },
        { type: "node", id: 12, lat: 0.0003, lon: 0.0007 },
        { type: "node", id: 13, lat: 0.0007, lon: 0.0007 },
        { type: "node", id: 14, lat: 0.0007, lon: 0.0003 },
        {
          type: "way",
          id: 100,
          nodes: [1, 2, 3, 4, 1],
          tags: {
            building: "yes",
            "building:part": "no",
            name: "Palace",
            height: "30",
          },
        },
        {
          type: "way",
          id: 200,
          nodes: [11, 12, 13, 14, 11],
          tags: { "building:part": "yes", name: "East Wing", height: "15" },
        },
      ],
    } as unknown as Parameters<typeof osmFeaturesToBuildings>[0];

    const buildings = osmFeaturesToBuildings(fixture, proj, detail);
    expect(buildings).toHaveLength(1);
    expect(buildings[0].name).toBe("East Wing");
  });

  // Eiffel Tower regression: way 5013364 ("Tour Eiffel") is a 129-vertex
  // polygon that hugs the 4 legs and leaves the central span between them
  // outside the polygon. The lower-body skirts (`building:part=roof`,
  // mh=4 h=57.63, ways 308689164-167) have centroids in that central
  // cavity — inside the parent's bbox but OUTSIDE its polygon. A strict
  // pointInRing-only test misses them and they fall back to `Building #N`
  // even though they're clearly part of the tower.
  //
  // Fixture: a "[" shaped parent with a notch on the right side. The
  // cover-triggering part sits in the polygon's bottom strip; the
  // cavity-faller sits in the notch (in bbox, outside polygon). Both must
  // inherit the parent's name.
  it("propagates parent name to parts inside its bbox even when they fall outside its polygon", () => {
    const fixture = {
      elements: [
        // Parent "[" outline, CCW from bottom-left. Bbox is lon/lat
        // 0.0001–0.0010 on both axes; the notch is at lon 0.0005–0.0010,
        // lat 0.0004–0.0007 (right side, middle band).
        { type: "node", id: 1, lat: 0.0001, lon: 0.0001 },
        { type: "node", id: 2, lat: 0.0001, lon: 0.0010 },
        { type: "node", id: 3, lat: 0.0004, lon: 0.0010 },
        { type: "node", id: 4, lat: 0.0004, lon: 0.0005 },
        { type: "node", id: 5, lat: 0.0007, lon: 0.0005 },
        { type: "node", id: 6, lat: 0.0007, lon: 0.0010 },
        { type: "node", id: 7, lat: 0.0010, lon: 0.0010 },
        { type: "node", id: 8, lat: 0.0010, lon: 0.0001 },
        // Cover-triggering part: small square in the polygon's bottom
        // strip (lat 0.00015–0.00035, lon 0.0002–0.0009). Centroid
        // (0.00055, 0.00025) is inside the polygon.
        { type: "node", id: 11, lat: 0.00015, lon: 0.0002 },
        { type: "node", id: 12, lat: 0.00015, lon: 0.0009 },
        { type: "node", id: 13, lat: 0.00035, lon: 0.0009 },
        { type: "node", id: 14, lat: 0.00035, lon: 0.0002 },
        // Cavity part: small square inside the notch (lat 0.00045–0.00065,
        // lon 0.00065–0.00085). Centroid (0.00075, 0.00055) is in the
        // parent's bbox but outside its polygon — the Eiffel-skirt case.
        { type: "node", id: 21, lat: 0.00045, lon: 0.00065 },
        { type: "node", id: 22, lat: 0.00045, lon: 0.00085 },
        { type: "node", id: 23, lat: 0.00065, lon: 0.00085 },
        { type: "node", id: 24, lat: 0.00065, lon: 0.00065 },
        {
          type: "way",
          id: 100,
          nodes: [1, 2, 3, 4, 5, 6, 7, 8, 1],
          tags: {
            building: "yes",
            "building:part": "no",
            name: "Test Tower",
          },
        },
        {
          type: "way",
          id: 200,
          nodes: [11, 12, 13, 14, 11],
          tags: { "building:part": "yes", height: "10" },
        },
        {
          type: "way",
          id: 201,
          nodes: [21, 22, 23, 24, 21],
          tags: { "building:part": "yes", height: "10" },
        },
      ],
    } as unknown as Parameters<typeof osmFeaturesToBuildings>[0];

    const buildings = osmFeaturesToBuildings(fixture, proj, detail);
    // Parent dropped by cover test (part 200 is inside the polygon).
    // Both parts inherit the parent's name even though only one is
    // strictly inside the polygon.
    expect(buildings).toHaveLength(2);
    for (const b of buildings) {
      expect(b.name).toBe("Test Tower");
    }
  });

  // Regression: tightening the part gate to `=== "yes"` correctly excluded
  // the `=no` envelope but also excluded `building:part=roof`, which OSM
  // mappers use for sloped (skillion) sections of complex parts. Those
  // features carry no `building` tag, so the `!isPart && !isBuilding` check
  // at the top of the loop dropped them entirely. On the Tour Eiffel that
  // removed all 8 skirt features (4 leg-skirts 4–57.6 m, 4 lower-body
  // skirts 57.6–115.7 m), leaving the upper hourglass + spire visibly
  // floating in the air. The fix admits any non-`no` non-empty value as a
  // part — this test pins that contract using `=roof` specifically.
  it("treats `building:part=roof` as a part (admits non-`yes` non-`no` part values)", () => {
    const fixture = {
      elements: [
        // Outer envelope — large square, mirrors the Tour Eiffel parent
        // (`building:part=no`, 0–300 m). With the inner `=roof` admitted as
        // a part the cover test must drop this envelope.
        { type: "node", id: 1, lat: 0.0001, lon: 0.0001 },
        { type: "node", id: 2, lat: 0.0001, lon: 0.0009 },
        { type: "node", id: 3, lat: 0.0009, lon: 0.0009 },
        { type: "node", id: 4, lat: 0.0009, lon: 0.0001 },
        // Inner skirt — smaller square fully inside the envelope, mirrors a
        // Tour Eiffel leg-skirt (`building:part=roof`, min_height=4,
        // height=57). Its centroid lands inside the envelope's footprint
        // so the cover test fires once it's correctly classified as a part.
        { type: "node", id: 11, lat: 0.0003, lon: 0.0003 },
        { type: "node", id: 12, lat: 0.0003, lon: 0.0007 },
        { type: "node", id: 13, lat: 0.0007, lon: 0.0007 },
        { type: "node", id: 14, lat: 0.0007, lon: 0.0003 },
        {
          type: "way",
          id: 100,
          nodes: [1, 2, 3, 4, 1],
          tags: {
            building: "yes",
            "building:part": "no",
            min_height: "0",
            height: "300",
          },
        },
        {
          type: "way",
          id: 200,
          nodes: [11, 12, 13, 14, 11],
          tags: {
            "building:part": "roof",
            min_height: "4",
            height: "57",
          },
        },
      ],
    } as unknown as Parameters<typeof osmFeaturesToBuildings>[0];

    const buildings = osmFeaturesToBuildings(fixture, proj, detail);

    // Only the inner part survives: cover test drops the envelope because
    // the part's centroid lands inside its footprint. The part path stamps
    // baseY from `min_height` and height as the extrusion (top -
    // min_height = 57 - 4 = 53), so checking those discriminates the
    // part-branch outcome from the parent-branch outcome (where height
    // stays undefined).
    expect(buildings).toHaveLength(1);
    expect(buildings[0].baseY).toBe(4);
    expect(buildings[0].height).toBe(53);
  });

  // ADR-040: every imported building is generic — there is no `kind` to
  // assert against. The test still pins the part-admission path: a
  // `building:part=yes` feature with `tourism=attraction` should emit one
  // building, just like any other part. Pre-ADR-040 this test asserted on
  // `kind === undefined` to prove parts inherited `generic`; the assertion
  // simplifies to the existence check now that the field is gone.
  it("admits a building:part feature even when it carries landmark-style tags", () => {
    const fixture = {
      elements: [
        { type: "node", id: 1, lat: 0.0001, lon: 0.0001 },
        { type: "node", id: 2, lat: 0.0001, lon: 0.0009 },
        { type: "node", id: 3, lat: 0.0009, lon: 0.0009 },
        { type: "node", id: 4, lat: 0.0009, lon: 0.0001 },
        {
          type: "way",
          id: 100,
          nodes: [1, 2, 3, 4, 1],
          // Mirrors Pavillon Eiffel (way 308145258): a part on the 1st-floor
          // platform tagged `tourism=attraction`.
          tags: {
            "building:part": "yes",
            tourism: "attraction",
            min_height: "57.63",
            height: "64",
          },
        },
      ],
    } as unknown as Parameters<typeof osmFeaturesToBuildings>[0];

    const buildings = osmFeaturesToBuildings(fixture, proj, detail);
    expect(buildings).toHaveLength(1);
    // Part path stamps `height` from the OSM tag — this is the discriminator
    // that proves the part branch ran rather than the parent branch.
    expect(buildings[0].height).toBeDefined();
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
    const landscape = osmFeaturesToLandscape(data, proj, detail);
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

describe("Courtyards (multipolygon inner rings)", () => {
  it("stashes inners as `Building.holes` when a multipolygon has inner members (ADR-039: unconditional)", () => {
    const fixture = {
      elements: [
        // Outer ring (square, 100 m side).
        { type: "node", id: 1, lat: 0.0001, lon: 0.0001 },
        { type: "node", id: 2, lat: 0.0001, lon: 0.0009 },
        { type: "node", id: 3, lat: 0.0009, lon: 0.0009 },
        { type: "node", id: 4, lat: 0.0009, lon: 0.0001 },
        // Inner ring (small courtyard, ~20 m side, centred).
        { type: "node", id: 5, lat: 0.0004, lon: 0.0004 },
        { type: "node", id: 6, lat: 0.0004, lon: 0.0006 },
        { type: "node", id: 7, lat: 0.0006, lon: 0.0006 },
        { type: "node", id: 8, lat: 0.0006, lon: 0.0004 },
        { type: "way", id: 100, nodes: [1, 2, 3, 4, 1], tags: {} },
        { type: "way", id: 101, nodes: [5, 6, 7, 8, 5], tags: {} },
        {
          type: "relation",
          id: 200,
          members: [
            { type: "way", ref: 100, role: "outer" },
            { type: "way", ref: 101, role: "inner" },
          ],
          tags: { type: "multipolygon", building: "yes" },
        },
      ],
    } as unknown as Parameters<typeof osmFeaturesToBuildings>[0];

    const buildings = osmFeaturesToBuildings(fixture, proj, detail);
    expect(buildings).toHaveLength(1);
    expect(buildings[0].holes).toBeDefined();
    expect(buildings[0].holes!).toHaveLength(1);
    // Closing duplicate stripped → 4 unique vertices for the courtyard.
    expect(buildings[0].holes![0]).toHaveLength(4);
  });
});

describe("Phase C — terrain hugging", () => {
  it("sets `b.terrainHug = true` on parent buildings when `detail.terrainHugging` is on", () => {
    const onBuildings = osmFeaturesToBuildings(data, proj, { ...detail, terrainHugging: true });
    expect(onBuildings).toHaveLength(1);
    expect(onBuildings[0].terrainHug).toBe(true);

    // OFF: leave the field unset so the legacy centroid-based path runs.
    const offBuildings = osmFeaturesToBuildings(data, proj, { ...detail, terrainHugging: false });
    expect(offBuildings).toHaveLength(1);
    expect(offBuildings[0].terrainHug).toBeUndefined();
  });
});

describe("synthesiseSeaPolygons", () => {
  it("emits one ring for a coastline that crosses the bbox once", () => {
    // West-to-east coastline running through the bbox interior. Single arc,
    // self-pairs back to its own sStart — produces one ring.
    const fixture = {
      elements: [
        { type: "node", id: 1, lat: 0.0005, lon: -0.0001 },
        { type: "node", id: 2, lat: 0.0005, lon: 0.0011 },
        {
          type: "way",
          id: 100,
          nodes: [1, 2],
          tags: { natural: "coastline" },
        },
      ],
    } as unknown as OsmResp;
    expect(synthesiseSeaPolygons(fixture, proj)).toHaveLength(1);
  });

  it("emits two rings when one coastline crosses the bbox 4 times", () => {
    // Way enters via the east edge, zigzags out and back across the north
    // edge twice, exits to the NW. After clipping, two arcs remain — each
    // with its own sStart as the closest CW match (no chain pairing).
    // Pre-fix the seed loop forced cross-pairing and produced a single
    // self-intersecting ring (Three.Shape silently failed to triangulate it,
    // and PNPoly misclassified terrain → "raised carvings" symptom).
    const fixture = {
      elements: [
        { type: "node", id: 1, lat: 0.0006, lon: 0.0011 },
        { type: "node", id: 2, lat: 0.0006, lon: 0.0008 },
        { type: "node", id: 3, lat: 0.0009, lon: 0.0006 },
        { type: "node", id: 4, lat: 0.0011, lon: 0.0006 },
        { type: "node", id: 5, lat: 0.0009, lon: 0.0004 },
        { type: "node", id: 6, lat: 0.0011, lon: 0.0003 },
        { type: "node", id: 7, lat: 0.0011, lon: -0.0001 },
        {
          type: "way",
          id: 200,
          nodes: [1, 2, 3, 4, 5, 6, 7],
          tags: { natural: "coastline" },
        },
      ],
    } as unknown as OsmResp;
    const polygons = synthesiseSeaPolygons(fixture, proj);
    expect(polygons).toHaveLength(2);
    // Sanity: no ring may revisit the same bbox corner — that's the
    // signature of the self-intersecting ring this fix prevents.
    for (const poly of polygons) {
      expect(maxCornerVisits(poly.ring, proj.worldWidth, proj.worldHeight))
        .toBeLessThanOrEqual(1);
    }
  });
});

function maxCornerVisits(
  ring: ReadonlyArray<readonly [number, number]>,
  W: number,
  H: number,
): number {
  const eps = 1e-3;
  const counts = [0, 0, 0, 0]; // NW, NE, SW, SE
  for (const [x, z] of ring) {
    if (Math.abs(x) < eps && Math.abs(z) < eps) counts[0]++;
    else if (Math.abs(x - W) < eps && Math.abs(z) < eps) counts[1]++;
    else if (Math.abs(x) < eps && Math.abs(z - H) < eps) counts[2]++;
    else if (Math.abs(x - W) < eps && Math.abs(z - H) < eps) counts[3]++;
  }
  return Math.max(...counts);
}
