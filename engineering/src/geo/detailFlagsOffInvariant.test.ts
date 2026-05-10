import { describe, it, expect } from "vitest";
import {
  osmFeaturesToBuildings,
  osmFeaturesToLandscape,
  osmFeaturesToWalls,
  osmFeaturesToMonumentMarkers,
} from "./osmImport";
import { bboxToProjection } from "./coordinateConvert";
import { DEFAULT_DETAIL_FLAGS, type DetailFlags } from "./types";
import type { Building, RoofShape } from "../scene/buildings";

/**
 * ADR-036 invariant guard: "OFF imports behave identically to today."
 *
 * The most recent violation, [PR #168], leaked Phase-C `roof:shape=flat` onto
 * `building:part` extrusions even with `detail.roofShapes=false` because the
 * resolver map was widened in place and the part path called it
 * unconditionally. The fix patched that one symptom; this file pins the
 * invariant for ALL six flags (ADR-039 promoted `courtyards` out of the
 * registry — multipolygon inner rings now always cut holes, no flag) so
 * the next #168-shaped regression fails CI before merge.
 *
 * Approach: one synthetic Overpass response that exercises every flag, run
 * through the orchestrator's converter sequence (sans network fetches) with
 * the flag under test flipped OFF. Each per-flag test asserts the gated
 * content disappears; one all-ON sanity test confirms the fixture actually
 * exercises every gate.
 */

const proj = bboxToProjection({
  north: 0.001,
  south: 0,
  west: 0,
  east: 0.001,
});

// Synthetic Overpass response. Features are laid out on a small grid so node
// coordinates don't overlap inside the 0.001-deg bbox above. Each block is
// commented with the flag(s) it exercises.
const FIXTURE = {
  elements: [
    // ----- plain residential way (control: unaffected by every flag) -----
    { type: "node", id: 1, lat: 0.0001, lon: 0.0001 },
    { type: "node", id: 2, lat: 0.0001, lon: 0.0002 },
    { type: "node", id: 3, lat: 0.0002, lon: 0.0002 },
    { type: "node", id: 4, lat: 0.0002, lon: 0.0001 },
    {
      type: "way",
      id: 100,
      nodes: [1, 2, 3, 4, 1],
      tags: { building: "yes" },
    },

    // ----- historic ruins (landmarks → kind="historic") -----
    { type: "node", id: 5, lat: 0.0001, lon: 0.0003 },
    { type: "node", id: 6, lat: 0.0001, lon: 0.0004 },
    { type: "node", id: 7, lat: 0.0002, lon: 0.0004 },
    { type: "node", id: 8, lat: 0.0002, lon: 0.0003 },
    {
      type: "way",
      id: 101,
      nodes: [5, 6, 7, 8, 5],
      tags: { building: "yes", historic: "ruins" },
    },

    // ----- way-tagged tower (monuments → admitted as kind="tower") -----
    { type: "node", id: 9, lat: 0.0001, lon: 0.0005 },
    { type: "node", id: 10, lat: 0.0001, lon: 0.000515 },
    { type: "node", id: 11, lat: 0.000115, lon: 0.000515 },
    { type: "node", id: 12, lat: 0.000115, lon: 0.0005 },
    {
      type: "way",
      id: 102,
      nodes: [9, 10, 11, 12, 9],
      tags: { man_made: "tower" },
    },

    // ----- parent building with gabled roof (roof shapes — parent path) -----
    { type: "node", id: 13, lat: 0.0003, lon: 0.0001 },
    { type: "node", id: 14, lat: 0.0003, lon: 0.0002 },
    { type: "node", id: 15, lat: 0.0004, lon: 0.0002 },
    { type: "node", id: 16, lat: 0.0004, lon: 0.0001 },
    {
      type: "way",
      id: 103,
      nodes: [13, 14, 15, 16, 13],
      tags: {
        building: "yes",
        "roof:shape": "gabled",
        "roof:height": "3",
      },
    },

    // ----- building:part with FLAT roof (roof shapes — part path, #168) -----
    // Pre-Phase-C, `roof:shape=flat` resolved to undefined on parts because
    // ROOF_SHAPE_MAP only had cone-family entries. Phase C widened the map
    // and the part path called the resolver unconditionally — leaking flat
    // caps onto every Sultanahmet mosque part. PR #168 fixed this by
    // splitting the map; this fixture pins the part-path behaviour.
    { type: "node", id: 17, lat: 0.0003, lon: 0.0003 },
    { type: "node", id: 18, lat: 0.0003, lon: 0.0004 },
    { type: "node", id: 19, lat: 0.0004, lon: 0.0004 },
    { type: "node", id: 20, lat: 0.0004, lon: 0.0003 },
    {
      type: "way",
      id: 104,
      nodes: [17, 18, 19, 20, 17],
      tags: {
        "building:part": "yes",
        "roof:shape": "flat",
        height: "10",
      },
    },

    // ----- building:part with DOME roof (cone-family — always recognised) -----
    // Confirms the legacy invariant: cone-family shapes on parts resolve
    // independently of `detail.roofShapes`. `roofShape="dome"` survives an
    // OFF import — that's the same pre-Phase-C surface area the fix
    // preserved.
    { type: "node", id: 21, lat: 0.0003, lon: 0.0005 },
    { type: "node", id: 22, lat: 0.0003, lon: 0.0006 },
    { type: "node", id: 23, lat: 0.0004, lon: 0.0006 },
    { type: "node", id: 24, lat: 0.0004, lon: 0.0005 },
    {
      type: "way",
      id: 105,
      nodes: [21, 22, 23, 24, 21],
      tags: {
        "building:part": "yes",
        "roof:shape": "dome",
        height: "12",
      },
    },

    // ----- wall (walls) -----
    { type: "node", id: 25, lat: 0.0005, lon: 0.0001 },
    { type: "node", id: 26, lat: 0.0005, lon: 0.0002 },
    { type: "node", id: 27, lat: 0.0005, lon: 0.0003 },
    {
      type: "way",
      id: 106,
      nodes: [25, 26, 27],
      tags: { barrier: "wall" },
    },

    // ----- plaza (plazas) -----
    { type: "node", id: 28, lat: 0.00055, lon: 0.0005 },
    { type: "node", id: 29, lat: 0.00055, lon: 0.0006 },
    { type: "node", id: 30, lat: 0.00065, lon: 0.0006 },
    { type: "node", id: 31, lat: 0.00065, lon: 0.0005 },
    {
      type: "way",
      id: 107,
      nodes: [28, 29, 30, 31, 28],
      tags: { place: "square" },
    },

    // ----- memorial node (monuments — point marker) -----
    {
      type: "node",
      id: 32,
      lat: 0.0007,
      lon: 0.0001,
      tags: { historic: "memorial", name: "Test Memorial" },
    },

    // ----- multipolygon building with inner ring (courtyards) -----
    { type: "node", id: 33, lat: 0.0007, lon: 0.0003 },
    { type: "node", id: 34, lat: 0.0007, lon: 0.0008 },
    { type: "node", id: 35, lat: 0.00085, lon: 0.0008 },
    { type: "node", id: 36, lat: 0.00085, lon: 0.0003 },
    { type: "node", id: 37, lat: 0.00075, lon: 0.0004 },
    { type: "node", id: 38, lat: 0.00075, lon: 0.0007 },
    { type: "node", id: 39, lat: 0.0008, lon: 0.0007 },
    { type: "node", id: 40, lat: 0.0008, lon: 0.0004 },
    { type: "way", id: 200, nodes: [33, 34, 35, 36, 33] },
    { type: "way", id: 201, nodes: [37, 38, 39, 40, 37] },
    {
      type: "relation",
      id: 1000,
      members: [
        { type: "way", ref: 200, role: "outer" },
        { type: "way", ref: 201, role: "inner" },
      ],
      tags: { type: "multipolygon", building: "yes" },
    },

    // ----- park (control: unaffected by plazas flag) -----
    { type: "node", id: 41, lat: 0.0006, lon: 0.0001 },
    { type: "node", id: 42, lat: 0.0006, lon: 0.0002 },
    { type: "node", id: 43, lat: 0.0007, lon: 0.0002 },
    { type: "node", id: 44, lat: 0.0007, lon: 0.0001 },
    {
      type: "way",
      id: 108,
      nodes: [41, 42, 43, 44, 41],
      tags: { leisure: "park" },
    },
  ],
} as unknown as Parameters<typeof osmFeaturesToBuildings>[0];

const ALL_ON: DetailFlags = {
  landmarks: true,
  monuments: true,
  walls: true,
  plazas: true,
  roofShapes: true,
  terrainHugging: true,
};

// The five Phase-C bbox-based shapes that `detail.roofShapes` gates. Cone-
// family shapes (pyramidal / conical / dome / onion) are NOT in this set —
// they're the legacy surface area that resolves regardless of the toggle.
const PHASE_C_ROOF_SHAPES: ReadonlySet<RoofShape> = new Set<RoofShape>([
  "gabled",
  "hipped",
  "mansard",
  "flat",
  "skillion",
]);

/**
 * Mirrors `importFromBbox`'s converter sequence (sans `fetchOsmData` /
 * `fetchElevationGrid`). Both inside-converter gating (buildings, landscape)
 * and orchestrator-level gating (walls, monuments) are exercised the same
 * way the production import path does.
 */
function runPipeline(detail: DetailFlags) {
  const buildings = osmFeaturesToBuildings(FIXTURE, proj, detail);
  const landscape = osmFeaturesToLandscape(FIXTURE, proj, detail);
  const walls = detail.walls ? osmFeaturesToWalls(FIXTURE, proj) : [];
  const monuments = detail.monuments
    ? osmFeaturesToMonumentMarkers(FIXTURE, proj)
    : [];
  return { buildings, landscape, walls, monuments };
}

function hasLandmarkKind(b: Building): boolean {
  return (
    b.kind === "historic" || b.kind === "religious" || b.kind === "landmark"
  );
}

// Parts always carry an explicit metric `height`; parents derive height from
// `floors`. This is the discriminator the converter and renderer both use.
function isPart(b: Building): boolean {
  return b.height !== undefined;
}

// ---------------------------------------------------------------------------
// Sanity: every flag is exercised by the fixture
// ---------------------------------------------------------------------------

describe("ADR-036 fixture exercises every detail flag", () => {
  it("ALL_ON produces flagged content for every flag", () => {
    const out = runPipeline(ALL_ON);

    // landmarks
    expect(out.buildings.some(hasLandmarkKind)).toBe(true);

    // monuments (way-tagged tower → kind="tower"; node-tagged memorial → marker)
    expect(out.buildings.some((b) => b.kind === "tower")).toBe(true);
    expect(out.monuments.length).toBeGreaterThan(0);

    // walls
    expect(out.walls.length).toBeGreaterThan(0);

    // plazas (alongside the always-on park)
    expect(out.landscape.some((a) => a.kind === "plaza")).toBe(true);

    // roof shapes — both parent (gabled) and part (flat, the #168 case)
    expect(out.buildings.some((b) => b.roofShape === "gabled")).toBe(true);
    expect(
      out.buildings.some((b) => isPart(b) && b.roofShape === "flat"),
    ).toBe(true);

    // courtyards (always on, ADR-039) — multipolygon yields a parent with
    // a non-empty hole list regardless of detail-flag state.
    expect(out.buildings.some((b) => (b.holes?.length ?? 0) > 0)).toBe(true);

    // terrain hug — flag stamps `terrainHug=true` on parents (parts opt out)
    expect(out.buildings.some((b) => b.terrainHug === true)).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// OFF invariant — flipping each flag OFF removes its gated content
// ---------------------------------------------------------------------------

describe("ADR-036 OFF invariant", () => {
  it("landmarks=false: no Building carries a landmark-family kind", () => {
    const detail = { ...ALL_ON, landmarks: false };
    const { buildings } = runPipeline(detail);
    expect(buildings.some(hasLandmarkKind)).toBe(false);
  });

  it("monuments=false: no kind=tower buildings AND no MonumentMarkers", () => {
    const detail = { ...ALL_ON, monuments: false };
    const { buildings, monuments } = runPipeline(detail);
    expect(buildings.some((b) => b.kind === "tower")).toBe(false);
    expect(monuments).toEqual([]);
  });

  it("walls=false: walls array is empty", () => {
    const detail = { ...ALL_ON, walls: false };
    expect(runPipeline(detail).walls).toEqual([]);
  });

  it("plazas=false: no plaza in landscape (parks unchanged)", () => {
    const detail = { ...ALL_ON, plazas: false };
    const { landscape } = runPipeline(detail);
    expect(landscape.some((a) => a.kind === "plaza")).toBe(false);
    // Parks still appear — confirms the flag scopes to plazas only.
    expect(landscape.some((a) => a.kind === "park")).toBe(true);
  });

  it(
    "roofShapes=false: no Phase-C shape on parents OR parts (#168 regression)",
    () => {
      const detail = { ...ALL_ON, roofShapes: false };
      const { buildings } = runPipeline(detail);

      // No building carries any Phase-C bbox-based shape.
      for (const b of buildings) {
        if (b.roofShape) {
          expect(PHASE_C_ROOF_SHAPES.has(b.roofShape)).toBe(false);
        }
      }

      // Pin the #168 case: the part with `roof:shape=flat` (height=10) drops
      // its shape on OFF. Identifying by metric height keeps the assertion
      // independent of array order / id assignment.
      const flatPart = buildings.find((b) => isPart(b) && b.height === 10);
      expect(flatPart).toBeDefined();
      expect(flatPart?.roofShape).toBeUndefined();

      // Pin the legacy invariant: cone-family on a part still resolves.
      const domePart = buildings.find((b) => isPart(b) && b.height === 12);
      expect(domePart).toBeDefined();
      expect(domePart?.roofShape).toBe("dome");
    },
  );

  // ADR-039 retired the `courtyards` flag — multipolygon inner rings always
  // cut holes now. The matching ALL_ON sanity test above pins the always-on
  // behaviour; there is no OFF state left to invariant against.

  it("terrainHugging=false: no Building has terrainHug=true", () => {
    const detail = { ...ALL_ON, terrainHugging: false };
    const { buildings } = runPipeline(detail);
    expect(buildings.every((b) => b.terrainHug !== true)).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Defaults parity — the documented user-facing defaults respect the invariant
// ---------------------------------------------------------------------------

describe("ADR-036 DEFAULT_DETAIL_FLAGS parity", () => {
  it("produces no walls / plazas / terrainHug / Phase-C roof shapes (ADR-039: courtyards always on)", () => {
    const out = runPipeline(DEFAULT_DETAIL_FLAGS);
    expect(out.walls).toEqual([]);
    expect(out.landscape.some((a) => a.kind === "plaza")).toBe(false);
    expect(out.buildings.every((b) => b.terrainHug !== true)).toBe(true);
    for (const b of out.buildings) {
      if (b.roofShape) {
        expect(PHASE_C_ROOF_SHAPES.has(b.roofShape)).toBe(false);
      }
    }
    // Courtyards: defaults now produce holes (ADR-039 made it unconditional).
    expect(out.buildings.some((b) => (b.holes?.length ?? 0) > 0)).toBe(true);
  });
});
