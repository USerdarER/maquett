import { describe, it, expect, beforeEach, afterEach } from "vitest";
import * as THREE from "three";
import { buildLandscapeGroup } from "./landscape";
import {
  setHeightFn,
  resetHeightFn,
  setTerrainBounds,
  resetTerrainBounds,
} from "./terrain";
import { pointInRingXZ } from "./geometry";
import type { LandscapeArea } from "../geo/types";

// Verifies the polygon-Boolean subtraction added to buildDrapedPolygon:
// after a water ring is provided, no park triangle vertex may sit inside
// the water ring. The previous all-three-vertices filter let any triangle
// with at least one corner outside the ring through, producing the visible
// green fringe overshooting shorelines (Central Park reservoir/lake).

describe("buildLandscapeGroup — park vs water clipping", () => {
  beforeEach(() => {
    setTerrainBounds(100, 100);
    setHeightFn(() => 0);
  });

  afterEach(() => {
    resetTerrainBounds();
    resetHeightFn();
  });

  function collectParkVertices(parks: THREE.Group): Array<[number, number]> {
    const out: Array<[number, number]> = [];
    parks.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      const pos = obj.geometry.getAttribute("position");
      for (let i = 0; i < pos.count; i++) {
        out.push([pos.getX(i), pos.getZ(i)]);
      }
    });
    return out;
  }

  it("emits no park vertices inside a water ring", () => {
    const park: LandscapeArea = {
      kind: "park",
      ring: [
        [10, 10],
        [90, 10],
        [90, 90],
        [10, 90],
      ],
    };
    const water: LandscapeArea = {
      kind: "water",
      subKind: "small",
      ring: [
        [30, 30],
        [70, 30],
        [70, 70],
        [30, 70],
      ],
    };
    const groups = buildLandscapeGroup([park, water], [], { width: 100, height: 100 });
    const verts = collectParkVertices(groups.parks);
    expect(verts.length).toBeGreaterThan(0); // sanity — park around the water still emits geometry
    for (const [x, z] of verts) {
      // Strict-inside test (small numerical slack) — points exactly on the
      // ring boundary are valid (that's where park ends and water starts).
      const eps = 1e-3;
      const strictlyInside =
        x > 30 + eps && x < 70 - eps && z > 30 + eps && z < 70 - eps;
      expect(strictlyInside).toBe(false);
      void pointInRingXZ; // imported for ring-correctness — eased to AABB above
    }
  });

  it("emits park vertices when no water is present", () => {
    const park: LandscapeArea = {
      kind: "park",
      ring: [
        [10, 10],
        [90, 10],
        [90, 90],
        [10, 90],
      ],
    };
    const groups = buildLandscapeGroup([park], [], { width: 100, height: 100 });
    const verts = collectParkVertices(groups.parks);
    expect(verts.length).toBeGreaterThan(0);
  });
});
