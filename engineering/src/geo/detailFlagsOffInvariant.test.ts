import { describe, it, expect } from "vitest";
import {
  osmFeaturesToBuildings,
  osmFeaturesToLandscape,
  osmFeaturesToWalls,
  osmFeaturesToMonumentMarkers,
} from "./osmImport";
import { bboxToProjection } from "./coordinateConvert";
import { DEFAULT_DETAIL_FLAGS, type DetailFlags } from "./types";

/**
 * ADR-036 invariant guard: "OFF imports behave identically to today."
 *
 * Pins per-flag invariants for the remaining toggles (`walls`, `plazas`,
 * `terrainHugging`) so a future regression of the #168 flavour (a Phase-C
 * branch leaking through OFF state) fails CI before merge. ADR-039 / ADR-040
 * / ADR-041 retired their respective flags — those features have no OFF
 * state to invariant against.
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

    // ----- historic ruins (ADR-040: just another building, unconditional) -----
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

    // ----- way-tagged tower (ADR-040: admitted unconditionally as a building) -----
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

    // ----- memorial node (ADR-040: marker is unconditional) -----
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
  walls: true,
  plazas: true,
  terrainHugging: true,
};

/**
 * Mirrors `importFromBbox`'s converter sequence (sans `fetchOsmData` /
 * `fetchElevationGrid`). Buildings + landscape gate inside the converter on
 * the remaining flags; walls keep their orchestrator-level gate; monument
 * markers run unconditionally per ADR-040.
 */
function runPipeline(detail: DetailFlags) {
  const buildings = osmFeaturesToBuildings(FIXTURE, proj, detail);
  const landscape = osmFeaturesToLandscape(FIXTURE, proj, detail);
  const walls = detail.walls ? osmFeaturesToWalls(FIXTURE, proj) : [];
  const monuments = osmFeaturesToMonumentMarkers(FIXTURE, proj);
  return { buildings, landscape, walls, monuments };
}

// ---------------------------------------------------------------------------
// Sanity: every flag is exercised by the fixture
// ---------------------------------------------------------------------------

describe("ADR-036 fixture exercises every detail flag", () => {
  it("ALL_ON produces flagged content for every flag (including the always-on landmarks/monuments after ADR-040)", () => {
    const out = runPipeline(ALL_ON);

    // walls (still gated by detail.walls)
    expect(out.walls.length).toBeGreaterThan(0);

    // plazas (alongside the always-on park)
    expect(out.landscape.some((a) => a.kind === "plaza")).toBe(true);

    // courtyards (always on, ADR-039) — multipolygon yields a parent with
    // a non-empty hole list regardless of detail-flag state.
    expect(out.buildings.some((b) => (b.holes?.length ?? 0) > 0)).toBe(true);

    // terrain hug — flag stamps `terrainHug=true` on parents (parts opt out)
    expect(out.buildings.some((b) => b.terrainHug === true)).toBe(true);

    // ADR-040 — landmarks + monuments are unconditional. The way-tagged
    // tower (id 102) admits as a building, and the node-tagged memorial
    // (id 32) emits a marker. Both pin "no toggle, always-on."
    expect(out.monuments.length).toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------------------
// OFF invariant — flipping each flag OFF removes its gated content
// ---------------------------------------------------------------------------

describe("ADR-036 OFF invariant", () => {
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

  // ADR-039 / ADR-041 retired the `courtyards` and roof-shape modifiers —
  // they have no OFF state to invariant against. The ALL_ON sanity test
  // above pins courtyards' always-on behaviour.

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
  it("produces no walls / plazas / terrainHug (ADR-039: courtyards always on)", () => {
    const out = runPipeline(DEFAULT_DETAIL_FLAGS);
    expect(out.walls).toEqual([]);
    expect(out.landscape.some((a) => a.kind === "plaza")).toBe(false);
    expect(out.buildings.every((b) => b.terrainHug !== true)).toBe(true);
    // Courtyards: defaults now produce holes (ADR-039 made it unconditional).
    expect(out.buildings.some((b) => (b.holes?.length ?? 0) > 0)).toBe(true);
  });
});
