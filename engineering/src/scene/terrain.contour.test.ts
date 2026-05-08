import { describe, it, expect, beforeEach, afterEach } from "vitest";
import * as THREE from "three";
import {
  buildContourGroup,
  buildTerrainMesh,
  setHeightFn,
  resetHeightFn,
  setTerrainBounds,
  resetTerrainBounds,
  setWaterCarvings,
  resetWaterCarvings,
} from "./terrain";
import { pointInRingXZ } from "./geometry";
import type { SerializableHeightSource } from "./terrainCdt.workerProtocol";
import type { ElevationGrid } from "../geo/types";

// Verifies marching-triangles contour generation on the cached CDT mesh
// (ADR-031). Since contours derive directly from the terrain triangulation,
// no segment can cross a constraint edge — and carving rings are constraint
// edges. Tests build the terrain first to populate the CDT cache, then
// generate contours and inspect endpoints.
//
// `buildTerrainMesh` is async (worker-bound, ADR-035). In the node test env
// the worker host detects a missing `Worker` global and runs the CDT
// synchronously in-process — so an `await` here just awaits an already-
// resolved promise.

// 2×2 elevation grid producing the slope `0.05*x + 0.05*z` over a 100×100
// world via bilinear interpolation (corner heights 0, 5, 5, 10 → linear
// gradient sampled exactly). Replaces the old `setHeightFn(...)` call site
// since `buildTerrainMesh` now takes the height source as captured data.
const SLOPE_GRID: ElevationGrid = {
  width: 2,
  height: 2,
  data: new Float32Array([0, 5, 5, 10]),
  bbox: { west: 0, east: 1, south: 0, north: 1 },
};
const SLOPE_HEIGHT_SOURCE: SerializableHeightSource = {
  kind: "grid",
  grid: SLOPE_GRID,
  worldWidth: 100,
  worldHeight: 100,
};

describe("buildContourGroup — water-carving skip", () => {
  beforeEach(() => {
    setTerrainBounds(100, 100);
    // Kept for any code that still calls getHeight() during the test (e.g.
    // landscape utilities) — terrain mesh itself now reads SLOPE_GRID via
    // heightSource, not this closure.
    setHeightFn((x, z) => 0.05 * x + 0.05 * z);
  });

  afterEach(() => {
    resetWaterCarvings();
    resetTerrainBounds();
    resetHeightFn();
  });

  function collectSegmentEndpoints(group: THREE.Group): Array<[number, number]> {
    const out: Array<[number, number]> = [];
    group.traverse((obj) => {
      if (!(obj instanceof THREE.LineSegments)) return;
      const pos = obj.geometry.getAttribute("position");
      for (let i = 0; i < pos.count; i++) {
        out.push([pos.getX(i), pos.getZ(i)]);
      }
    });
    return out;
  }

  function pointOnRingEdge(
    x: number,
    z: number,
    ring: Array<[number, number]>,
    eps = 1e-3,
  ): boolean {
    for (let i = 0; i < ring.length; i++) {
      const [ax, az] = ring[i];
      const [bx, bz] = ring[(i + 1) % ring.length];
      const dx = bx - ax;
      const dz = bz - az;
      const len2 = dx * dx + dz * dz;
      if (len2 === 0) continue;
      const t = ((x - ax) * dx + (z - az) * dz) / len2;
      if (t < -eps || t > 1 + eps) continue;
      const px = ax + t * dx;
      const pz = az + t * dz;
      const ddx = x - px;
      const ddz = z - pz;
      if (ddx * ddx + ddz * ddz < eps * eps) return true;
    }
    return false;
  }

  it("emits no contour endpoints strictly inside a registered carving", async () => {
    // Stronger than the prior ADR-030 cell-skip check: under marching squares
    // we asserted no endpoint was ever "inside" per pointInRingXZ. Under CDT
    // marching triangles, contour endpoints can land EXACTLY on a constraint
    // edge (the ring boundary), where pointInRingXZ's ray-cast tie-break
    // reports them as "inside". The real invariant is: every endpoint is
    // either on the ring boundary OR strictly outside — never floating in the
    // ring interior.
    const ring: Array<[number, number]> = [
      [30, 30],
      [70, 30],
      [70, 70],
      [30, 70],
    ];
    setWaterCarvings([{ ring, surfaceY: 5 }]);
    await buildTerrainMesh({ heightSource: SLOPE_HEIGHT_SOURCE }); // populates the cached CDT
    const group = buildContourGroup();
    const endpoints = collectSegmentEndpoints(group);
    expect(endpoints.length).toBeGreaterThan(0); // sanity — slope produces contours outside the ring
    for (const [x, z] of endpoints) {
      const onRing = pointOnRingEdge(x, z, ring);
      const insideRing = pointInRingXZ(x, z, ring);
      expect(onRing || !insideRing).toBe(true);
    }
  });

  it("emits contour segments outside the ring (sanity — wraps around)", async () => {
    const ring: Array<[number, number]> = [
      [30, 30],
      [70, 30],
      [70, 70],
      [30, 70],
    ];
    setWaterCarvings([{ ring, surfaceY: 5 }]);
    await buildTerrainMesh({ heightSource: SLOPE_HEIGHT_SOURCE });
    const group = buildContourGroup();
    const endpoints = collectSegmentEndpoints(group);
    // Count endpoints clearly outside the ring's AABB. Should be many, since
    // the slope spans 0..10 m across the bbox and the ring only occupies a
    // 30..70 square.
    let outside = 0;
    for (const [x, z] of endpoints) {
      if (x < 28 || x > 72 || z < 28 || z > 72) outside++;
    }
    expect(outside).toBeGreaterThan(0);
  });

  it("produces normal contours when no carving is registered", async () => {
    setWaterCarvings([]);
    await buildTerrainMesh({ heightSource: SLOPE_HEIGHT_SOURCE });
    const group = buildContourGroup();
    const endpoints = collectSegmentEndpoints(group);
    expect(endpoints.length).toBeGreaterThan(0);
  });
});
