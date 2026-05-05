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

// Verifies marching-triangles contour generation on the cached CDT mesh
// (ADR-031). Since contours derive directly from the terrain triangulation,
// no segment can cross a constraint edge — and carving rings are constraint
// edges. Tests build the terrain first to populate the CDT cache, then
// generate contours and inspect endpoints.

describe("buildContourGroup — water-carving skip", () => {
  beforeEach(() => {
    setTerrainBounds(100, 100);
    // Sloped ground so contours actually exist on the natural surface.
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

  it("emits no contour endpoints strictly inside a registered carving", () => {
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
    buildTerrainMesh(); // populates the cached CDT
    const group = buildContourGroup();
    const endpoints = collectSegmentEndpoints(group);
    expect(endpoints.length).toBeGreaterThan(0); // sanity — slope produces contours outside the ring
    for (const [x, z] of endpoints) {
      const onRing = pointOnRingEdge(x, z, ring);
      const insideRing = pointInRingXZ(x, z, ring);
      expect(onRing || !insideRing).toBe(true);
    }
  });

  it("emits contour segments outside the ring (sanity — wraps around)", () => {
    const ring: Array<[number, number]> = [
      [30, 30],
      [70, 30],
      [70, 70],
      [30, 70],
    ];
    setWaterCarvings([{ ring, surfaceY: 5 }]);
    buildTerrainMesh();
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

  it("produces normal contours when no carving is registered", () => {
    setWaterCarvings([]);
    buildTerrainMesh();
    const group = buildContourGroup();
    const endpoints = collectSegmentEndpoints(group);
    expect(endpoints.length).toBeGreaterThan(0);
  });
});
