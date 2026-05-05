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

  // Y component of (b - a) × (c - a). Positive => face points up; negative
  // => face points down (renders dark on top, lit on bottom). Park slabs
  // are draped on terrain — every triangle must face up. Only x and z of
  // the cross product feed the Y component, so y-deltas are unused.
  function triangleFaceNormalY(
    a: [number, number, number],
    b: [number, number, number],
    c: [number, number, number],
  ): number {
    const ux = b[0] - a[0];
    const uz = b[2] - a[2];
    const vx = c[0] - a[0];
    const vz = c[2] - a[2];
    return uz * vx - ux * vz;
  }

  function collectParkTriangleNormalsY(parks: THREE.Group): number[] {
    const out: number[] = [];
    parks.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      const pos = obj.geometry.getAttribute("position");
      const idx = obj.geometry.getIndex();
      if (!idx) return;
      for (let i = 0; i < idx.count; i += 3) {
        const ia = idx.getX(i);
        const ib = idx.getX(i + 1);
        const ic = idx.getX(i + 2);
        const a: [number, number, number] = [pos.getX(ia), pos.getY(ia), pos.getZ(ia)];
        const b: [number, number, number] = [pos.getX(ib), pos.getY(ib), pos.getZ(ib)];
        const c: [number, number, number] = [pos.getX(ic), pos.getY(ic), pos.getZ(ic)];
        out.push(triangleFaceNormalY(a, b, c));
      }
    });
    return out;
  }

  // Regression: PR #137 introduced polygon-clipping difference for park ∩
  // water. polygon-clipping always emits outer rings CCW, but
  // Sutherland-Hodgman (used elsewhere in buildDrapedPolygon) preserves
  // input winding. The `reverseIndices` flip was calibrated once per ring,
  // so cells inside a water AABB had their park triangles wound backward —
  // producing the dark axis-aligned rectangles around lakes in greenery.
  // Every park triangle must face +Y regardless of input ring winding OR
  // whether its source cell ran polygon-clipping difference.
  it("park face normals point +Y with a CW park ring around water", () => {
    const park: LandscapeArea = {
      kind: "park",
      // CW ring (signed area negative) — the case the bug manifested in.
      ring: [
        [10, 10],
        [10, 90],
        [90, 90],
        [90, 10],
      ],
    };
    const water: LandscapeArea = {
      kind: "water",
      subKind: "small",
      ring: [
        [40, 40],
        [60, 40],
        [60, 60],
        [40, 60],
      ],
    };
    const groups = buildLandscapeGroup(
      [park, water],
      [],
      { width: 100, height: 100 },
    );
    const ys = collectParkTriangleNormalsY(groups.parks);
    expect(ys.length).toBeGreaterThan(0);
    for (const y of ys) {
      expect(y).toBeGreaterThan(0);
    }
  });

  it("park face normals point +Y with a CCW park ring around water", () => {
    const park: LandscapeArea = {
      kind: "park",
      // CCW ring (signed area positive) — the prior happy path.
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
        [40, 40],
        [60, 40],
        [60, 60],
        [40, 60],
      ],
    };
    const groups = buildLandscapeGroup(
      [park, water],
      [],
      { width: 100, height: 100 },
    );
    const ys = collectParkTriangleNormalsY(groups.parks);
    expect(ys.length).toBeGreaterThan(0);
    for (const y of ys) {
      expect(y).toBeGreaterThan(0);
    }
  });
});
