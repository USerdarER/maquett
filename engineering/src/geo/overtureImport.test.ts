import { describe, it, expect } from "vitest";
import { bboxToProjection } from "./coordinateConvert";
import { overtureFeaturesToBuildings } from "./overtureImport";

const proj = bboxToProjection({
  north: 0.01,
  south: 0,
  west: 0,
  east: 0.01,
});

// ~222 m square, well above MIN_FOOTPRINT — projects to a real building.
const ring: [number, number][] = [
  [0.001, 0.001],
  [0.003, 0.001],
  [0.003, 0.003],
  [0.001, 0.003],
];

// ~111 m square fully inside `ring` — a part whose centroid lands inside the
// parent polygon (triggers the cover-test drop).
const innerPart: [number, number][] = [
  [0.0015, 0.0015],
  [0.0025, 0.0015],
  [0.0025, 0.0025],
  [0.0015, 0.0025],
];

// ~111 m square far from `ring` (outside its bbox) — a disjoint part.
const farPart: [number, number][] = [
  [0.006, 0.006],
  [0.007, 0.006],
  [0.007, 0.007],
  [0.006, 0.007],
];

describe("overtureFeaturesToBuildings — footprints only (Phase 4 behaviour)", () => {
  it("maps an explicit height (metres) onto Building.height + derives floors", () => {
    const [b] = overtureFeaturesToBuildings(
      [{ ring, height: 32, name: "Tower" }],
      [],
      proj,
    );
    expect(b.height).toBe(32);
    expect(b.name).toBe("Tower");
    expect(b.floors).toBe(Math.round(32 / 3.2)); // 10
  });

  it("uses num_floors when no height is given (no explicit Building.height)", () => {
    const [b] = overtureFeaturesToBuildings([{ ring, numFloors: 4 }], [], proj);
    expect(b.height).toBeUndefined();
    expect(b.floors).toBe(4);
  });

  it("falls back to the default floor count when neither is present", () => {
    const [b] = overtureFeaturesToBuildings([{ ring }], [], proj);
    expect(b.height).toBeUndefined();
    expect(b.floors).toBe(3);
  });

  it("skips degenerate rings (< 3 vertices)", () => {
    const out = overtureFeaturesToBuildings(
      [
        { ring: [[0, 0], [1, 1]] as [number, number][] },
        { ring, name: "Keep" },
      ],
      [],
      proj,
    );
    expect(out.length).toBe(1);
    expect(out[0].name).toBe("Keep");
  });
});

describe("overtureFeaturesToBuildings — building_part assembly (Phase 6)", () => {
  it("drops a covered parent, keeps the part with baseY/height/roofShape, propagates the parent name", () => {
    const out = overtureFeaturesToBuildings(
      [{ ring, height: 50, name: "Mosque" }],
      [
        {
          ring: innerPart,
          height: 40,
          minHeight: 10,
          roofShape: "dome",
        },
      ],
      proj,
    );
    expect(out).toHaveLength(1); // parent dropped (part centroid inside it)
    const [part] = out;
    expect(part.baseY).toBe(10);
    expect(part.height).toBe(30); // 40 top − 10 base
    expect(part.roofShape).toBe("dome");
    expect(part.name).toBe("Mosque"); // propagated from the dropped parent
  });

  it("keeps an uncovered parent AND its disjoint part separately", () => {
    const out = overtureFeaturesToBuildings(
      [{ ring, height: 50, name: "Hall" }],
      [{ ring: farPart, height: 20 }],
      proj,
    );
    expect(out).toHaveLength(2);
    const parent = out.find((b) => b.name === "Hall");
    const part = out.find((b) => b.name === undefined);
    expect(parent?.height).toBe(50);
    expect(part?.height).toBe(20);
    expect(part?.baseY).toBeUndefined(); // ground-level part → no offset
  });

  it("derives a part's height from num_floors when no explicit height", () => {
    const [b] = overtureFeaturesToBuildings(
      [],
      [{ ring: innerPart, numFloors: 5 }],
      proj,
    );
    expect(b.height).toBe(5 * 3.2); // 16
    expect(b.baseY).toBeUndefined();
  });

  it("clamps a malformed min_height ≥ height to a 0.1 m sliver", () => {
    const [b] = overtureFeaturesToBuildings(
      [],
      [{ ring: innerPart, height: 10, minHeight: 15 }],
      proj,
    );
    expect(b.height).toBeCloseTo(0.1);
    expect(b.baseY).toBe(15);
  });

  it("ignores a non-cone roof_shape (cap-less, like the OSM path)", () => {
    const [b] = overtureFeaturesToBuildings(
      [],
      [{ ring: innerPart, height: 12, roofShape: "gabled" }],
      proj,
    );
    expect(b.roofShape).toBeUndefined();
  });
});
