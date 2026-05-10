import { describe, it, expect, beforeEach, afterEach } from "vitest";
import * as THREE from "three";
import { prepareExportRoot, type ExportSceneRefs } from "./cloneForExport";
import type { GeometryFlags } from "./types";
import { buildLandscapeGroup } from "../scene/landscape";
import {
  setHeightFn,
  resetHeightFn,
  setTerrainBounds,
  resetTerrainBounds,
} from "../scene/terrain";
import type { LandscapeArea } from "../geo/types";

// ADR-038 — pin the trees-vs-plazas filter behaviour in cloneForExport.
// The filtered-clone helper drops plazas-kind direct children from the
// landscape clone so a Trees+Plazas export doesn't ship plazas twice (once
// as `grp_plazas`, once nested inside `grp_landscape`). The behaviour is
// load-bearing for the export pipeline but had no end-to-end coverage —
// landscape.test.ts only verifies the predicate input (that the plazasGroup
// carries `userData.kind === "plazas"`), not the consumer that reads it.

const PARK: LandscapeArea = {
  kind: "park",
  ring: [
    [10, 10],
    [40, 10],
    [40, 40],
    [10, 40],
  ],
};

const PLAZA: LandscapeArea = {
  kind: "plaza",
  ring: [
    [60, 60],
    [90, 60],
    [90, 90],
    [60, 90],
  ],
};

function emptyRefs(): ExportSceneRefs {
  return {
    buildingsGroup: null,
    landmarksGroup: null,
    towerBuildingsGroup: null,
    wallsGroup: null,
    monumentsGroup: null,
    terrainMesh: null,
    roadsGroup: null,
    landscapeGroup: null,
    plazasGroup: null,
  };
}

function offFlags(): GeometryFlags {
  return {
    buildings: false,
    landmarks: false,
    monuments: false,
    walls: false,
    terrain: false,
    roads: false,
    plazas: false,
    trees: false,
  };
}

function countPlazaKinded(root: THREE.Object3D): number {
  let n = 0;
  root.traverse((obj) => {
    const ud = obj.userData as { kind?: string } | undefined;
    if (ud?.kind === "plazas") n++;
  });
  return n;
}

describe("prepareExportRoot — Trees × Plazas filter (ADR-038)", () => {
  beforeEach(() => {
    setTerrainBounds(100, 100);
    setHeightFn(() => 0);
  });

  afterEach(() => {
    resetHeightFn();
    resetTerrainBounds();
  });

  it("Trees ON + Plazas ON: ships plazas exactly once (as grp_plazas, dropped from grp_landscape)", () => {
    const landscape = buildLandscapeGroup(
      [PARK, PLAZA],
      [],
      { width: 100, height: 100 },
    );
    const refs: ExportSceneRefs = {
      ...emptyRefs(),
      landscapeGroup: landscape.root,
      plazasGroup: landscape.plazas,
    };
    const flags: GeometryFlags = { ...offFlags(), trees: true, plazas: true };

    const { groups } = prepareExportRoot(refs, flags);

    const grpLandscape = groups.find((g) => g.id === "grp_landscape");
    const grpPlazas = groups.find((g) => g.id === "grp_plazas");
    expect(grpLandscape, "grp_landscape must be appended when trees=true").toBeDefined();
    expect(grpPlazas, "grp_plazas must be appended when plazas=true").toBeDefined();

    // The plazas subgroup must NOT appear under the landscape clone. The
    // top-level grp_plazas is itself plazas-kinded, so we count only inside
    // the landscape clone — anything > 0 here means double-export.
    expect(countPlazaKinded(grpLandscape!.object)).toBe(0);

    // Sanity: the standalone plazas clone is itself plazas-kinded. This
    // pins the assertion above as a non-tautology — `kind === "plazas"`
    // really does match real data, so a zero count under landscape is
    // meaningful.
    expect(countPlazaKinded(grpPlazas!.object)).toBeGreaterThan(0);
  });

  it("Trees ON + Plazas OFF: still drops plazas from the landscape clone (no smuggled plazas)", () => {
    const landscape = buildLandscapeGroup(
      [PARK, PLAZA],
      [],
      { width: 100, height: 100 },
    );
    const refs: ExportSceneRefs = {
      ...emptyRefs(),
      landscapeGroup: landscape.root,
      plazasGroup: landscape.plazas,
    };
    const flags: GeometryFlags = { ...offFlags(), trees: true, plazas: false };

    const { groups } = prepareExportRoot(refs, flags);

    const grpLandscape = groups.find((g) => g.id === "grp_landscape");
    const grpPlazas = groups.find((g) => g.id === "grp_plazas");
    expect(grpLandscape).toBeDefined();
    expect(grpPlazas, "grp_plazas must NOT appear when plazas=false").toBeUndefined();

    expect(countPlazaKinded(grpLandscape!.object)).toBe(0);
  });

  it("Trees OFF + Plazas ON: only grp_plazas appended (landscape clone skipped entirely)", () => {
    const landscape = buildLandscapeGroup(
      [PARK, PLAZA],
      [],
      { width: 100, height: 100 },
    );
    const refs: ExportSceneRefs = {
      ...emptyRefs(),
      landscapeGroup: landscape.root,
      plazasGroup: landscape.plazas,
    };
    const flags: GeometryFlags = { ...offFlags(), trees: false, plazas: true };

    const { groups } = prepareExportRoot(refs, flags);

    expect(groups.find((g) => g.id === "grp_landscape")).toBeUndefined();
    const grpPlazas = groups.find((g) => g.id === "grp_plazas");
    expect(grpPlazas).toBeDefined();
    expect(countPlazaKinded(grpPlazas!.object)).toBeGreaterThan(0);
  });
});
