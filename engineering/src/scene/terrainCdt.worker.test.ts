import { describe, it, expect } from "vitest";
import {
  buildTerrainCdt,
  type TerrainBuildPhase,
  type TerrainCdtCarving,
} from "./terrainMesh";
import { runTerrainCdtFromSerialized } from "./terrainCdt.workerProtocol";
import { makeGetHeightFromGrid } from "../geo/elevationImport";
import type { ElevationGrid } from "../geo/types";

// Verifies the worker boundary preserves the CDT output bit-for-bit (ADR-035).
//
// The worker can't accept a `heightFn` closure across `postMessage`, so the
// caller sends captured data (`{ kind: 'grid', grid, worldWidth, worldHeight
// }`) and the worker rebuilds the function via `makeGetHeightFromGrid`. This
// test asserts that the rebuilt path produces vertices/triangles/heights
// identical to the in-process closure path — same `cdt2d` input → same
// `cdt2d` output, no relaxation required.
//
// We don't actually spawn a worker here (vitest runs in node env without DOM
// `Worker`). `runTerrainCdtFromSerialized` is the *exact* function the
// worker entry calls, just invoked synchronously, so the equality check
// covers the same code path the worker executes at runtime.

function makeGrid(cols: number, rows: number, seed: number): ElevationGrid {
  const data = new Float32Array(cols * rows);
  for (let i = 0; i < data.length; i++) {
    data[i] = Math.sin(i * 0.123 + seed) * 5 + Math.cos(i * 0.456 + seed) * 3;
  }
  return {
    width: cols,
    height: rows,
    data,
    bbox: { west: 0, east: 1, south: 0, north: 1 },
  };
}

function ringRect(
  x0: number,
  z0: number,
  x1: number,
  z1: number,
  surfaceY: number,
): TerrainCdtCarving {
  const ring: Array<[number, number]> = [
    [x0, z0],
    [x1, z0],
    [x1, z1],
    [x0, z1],
  ];
  return {
    ring,
    aabb: [Math.min(x0, x1), Math.min(z0, z1), Math.max(x0, x1), Math.max(z0, z1)],
    surfaceY,
  };
}

describe("terrainCdt worker — serialized round-trip equals in-process", () => {
  // Three sizes per the spec: small / medium / large. The 900 m fixture uses
  // a coarser cellSize so cdt2d stays well under a second in CI — the
  // equality check is a structural property, not a perf benchmark.
  const fixtures = [
    { name: "100 m, no carvings", side: 100, cellSize: 8, withCarving: false },
    { name: "300 m, one carving", side: 300, cellSize: 8, withCarving: true },
    { name: "900 m, no carvings (coarse)", side: 900, cellSize: 30, withCarving: false },
  ] as const;

  for (const { name, side, cellSize, withCarving } of fixtures) {
    it(name, () => {
      const grid = makeGrid(10, 10, side);
      const carvings: TerrainCdtCarving[] = withCarving
        ? [ringRect(side * 0.3, side * 0.3, side * 0.6, side * 0.6, 5)]
        : [];

      const inProc = buildTerrainCdt({
        width: side,
        height: side,
        cellSize,
        carvings,
        basinDepth: 1.5,
        heightFn: makeGetHeightFromGrid(grid, side, side),
      });

      const fromSerialized = runTerrainCdtFromSerialized({
        width: side,
        height: side,
        cellSize,
        carvings,
        basinDepth: 1.5,
        heightSource: { kind: "grid", grid, worldWidth: side, worldHeight: side },
      });

      expect(fromSerialized.vertices).toEqual(inProc.vertices);
      expect(fromSerialized.triangles).toEqual(inProc.triangles);
      expect(Array.from(fromSerialized.heights)).toEqual(Array.from(inProc.heights));
      expect(fromSerialized.perimeterIndices).toEqual(inProc.perimeterIndices);
    });
  }

  it("flat mode: serialized matches in-process closure", () => {
    const inProc = buildTerrainCdt({
      width: 200,
      height: 200,
      cellSize: 10,
      carvings: [],
      basinDepth: 1.5,
      heightFn: () => 0,
    });
    const fromSerialized = runTerrainCdtFromSerialized({
      width: 200,
      height: 200,
      cellSize: 10,
      carvings: [],
      basinDepth: 1.5,
      heightSource: { kind: "flat" },
    });
    expect(fromSerialized.vertices).toEqual(inProc.vertices);
    expect(fromSerialized.triangles).toEqual(inProc.triangles);
    expect(Array.from(fromSerialized.heights)).toEqual(Array.from(inProc.heights));
  });
});

describe("terrainCdt worker — onProgress callback", () => {
  it("emits the four phases in order", () => {
    const phases: TerrainBuildPhase[] = [];
    runTerrainCdtFromSerialized(
      {
        width: 100,
        height: 100,
        cellSize: 25,
        carvings: [],
        basinDepth: 1.5,
        heightSource: { kind: "flat" },
      },
      (phase) => phases.push(phase),
    );
    expect(phases).toEqual(["pslg", "cleanPSLG", "cdt2d", "heights"]);
  });
});
