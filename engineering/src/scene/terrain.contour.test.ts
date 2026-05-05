import { describe, it, expect, beforeEach, afterEach } from "vitest";
import * as THREE from "three";
import {
  buildContourGroup,
  setHeightFn,
  resetHeightFn,
  setTerrainBounds,
  resetTerrainBounds,
  setWaterCarvings,
  resetWaterCarvings,
} from "./terrain";
import { pointInRingXZ } from "./geometry";

// Verifies the cell-skip test added to generateContourSegmentsRect: when a
// water carving is registered, no contour line segments may fall inside the
// carving ring (basin floor) or straddle its boundary (cliff).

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

  it("emits no contour segments inside a registered carving ring", () => {
    const ring: Array<[number, number]> = [
      [30, 30],
      [70, 30],
      [70, 70],
      [30, 70],
    ];
    setWaterCarvings([{ ring, surfaceY: 5 }]);
    const group = buildContourGroup();
    const endpoints = collectSegmentEndpoints(group);
    expect(endpoints.length).toBeGreaterThan(0); // sanity — slope produces contours outside the ring
    for (const [x, z] of endpoints) {
      expect(pointInRingXZ(x, z, ring)).toBe(false);
    }
  });

  it("produces normal contours when no carving is registered", () => {
    setWaterCarvings([]);
    const group = buildContourGroup();
    const endpoints = collectSegmentEndpoints(group);
    expect(endpoints.length).toBeGreaterThan(0);
  });
});
