import { describe, it, expect } from "vitest";
import { buildTerrainCdt, type TerrainCdtCarving } from "./terrainMesh";
import { pointInRingXZ } from "./geometry";

// Verifies the CDT terrain builder. Tests run on the pure data layer, not the
// Three.js wrapper — see ADR-031.

function makeCarving(
  ring: Array<[number, number]>,
  surfaceY: number,
): TerrainCdtCarving {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const [x, z] of ring) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  return { ring, aabb: [minX, minZ, maxX, maxZ], surfaceY };
}

function triangleCentroid(
  cdt: ReturnType<typeof buildTerrainCdt>,
  tri: [number, number, number],
): [number, number] {
  const a = cdt.vertices[tri[0]];
  const b = cdt.vertices[tri[1]];
  const c = cdt.vertices[tri[2]];
  return [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3];
}

function ringHasVertex(
  ring: Array<[number, number]>,
  vertices: Array<[number, number]>,
  eps = 1e-6,
): boolean[] {
  return ring.map(([rx, rz]) =>
    vertices.some(([vx, vz]) => Math.abs(vx - rx) < eps && Math.abs(vz - rz) < eps),
  );
}

describe("buildTerrainCdt — empty carvings", () => {
  const cdt = buildTerrainCdt({
    width: 100,
    height: 100,
    cellSize: 25,
    carvings: [],
    heightFn: (x, z) => x * 0.01 + z * 0.02,
    basinDepth: 1.5,
  });

  it("returns a non-empty mesh", () => {
    expect(cdt.vertices.length).toBeGreaterThan(0);
    expect(cdt.triangles.length).toBeGreaterThan(0);
    expect(cdt.heights.length).toBe(cdt.vertices.length);
  });

  it("places all vertices inside or on the bbox", () => {
    for (const [x, z] of cdt.vertices) {
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThanOrEqual(100);
      expect(z).toBeGreaterThanOrEqual(0);
      expect(z).toBeLessThanOrEqual(100);
    }
  });

  it("samples heights from heightFn (no carving step)", () => {
    for (let i = 0; i < cdt.vertices.length; i++) {
      const [x, z] = cdt.vertices[i];
      const expected = x * 0.01 + z * 0.02;
      expect(cdt.heights[i]).toBeCloseTo(expected, 5);
    }
  });

  it("perimeter index arrays cover all four sides", () => {
    expect(cdt.perimeterIndices.north.length).toBeGreaterThanOrEqual(2);
    expect(cdt.perimeterIndices.east.length).toBeGreaterThanOrEqual(2);
    expect(cdt.perimeterIndices.south.length).toBeGreaterThanOrEqual(2);
    expect(cdt.perimeterIndices.west.length).toBeGreaterThanOrEqual(2);

    // North array sorted x ascending at z=0 (geographic north under +Z=south).
    const north = cdt.perimeterIndices.north.map((i) => cdt.vertices[i]);
    for (const [, z] of north) expect(z).toBeCloseTo(0, 6);
    for (let k = 1; k < north.length; k++) {
      expect(north[k][0]).toBeGreaterThan(north[k - 1][0]);
    }
  });
});

describe("buildTerrainCdt — single rectangular carving", () => {
  const ring: Array<[number, number]> = [
    [30, 30],
    [70, 30],
    [70, 70],
    [30, 70],
  ];
  const cdt = buildTerrainCdt({
    width: 100,
    height: 100,
    cellSize: 10,
    carvings: [makeCarving(ring, 5)],
    heightFn: () => 10,
    basinDepth: 1.5,
  });

  it("includes every ring vertex in the mesh", () => {
    const present = ringHasVertex(ring, cdt.vertices);
    expect(present.every(Boolean)).toBe(true);
  });

  it("has no triangle whose centroid is strictly inside the ring", () => {
    for (const tri of cdt.triangles) {
      const [cx, cz] = triangleCentroid(cdt, tri);
      expect(pointInRingXZ(cx, cz, ring)).toBe(false);
    }
  });

  it("never straddles the ring (no triangle has both inside and outside vertices)", () => {
    // A triangle straddles if at least one vertex is strictly inside and at
    // least one is strictly outside. Vertices on the ring boundary itself
    // count as neither (they're constraint vertices).
    const onRingEps = 1e-6;
    function classify(x: number, z: number): "in" | "out" | "on" {
      const onRing = ring.some(([rx, rz]) =>
        Math.abs(x - rx) < onRingEps && Math.abs(z - rz) < onRingEps,
      );
      if (onRing) return "on";
      return pointInRingXZ(x, z, ring) ? "in" : "out";
    }
    for (const tri of cdt.triangles) {
      const cls = tri.map((idx) => {
        const [x, z] = cdt.vertices[idx];
        return classify(x, z);
      });
      const hasIn = cls.includes("in");
      const hasOut = cls.includes("out");
      expect(hasIn && hasOut).toBe(false);
    }
  });

  it("samples basin-floor height for every ring vertex", () => {
    // All ring vertices must deterministically land at surfaceY - basinDepth.
    // Earlier the assertion accepted either basin-floor OR terrain height
    // because the PNPoly ray-cast tie-break flipped vertices arbitrarily —
    // that produced the visible sawtooth shoreline (intermittent cliff panels
    // with flat-grass wedges between them) on large-water carvings. The
    // boundary-segment fallback in buildTerrainCdt now classifies every ring
    // boundary point as in-carving, so the cliff is consistent.
    for (const [rx, rz] of ring) {
      const idx = cdt.vertices.findIndex(
        ([vx, vz]) => Math.abs(vx - rx) < 1e-6 && Math.abs(vz - rz) < 1e-6,
      );
      expect(idx).toBeGreaterThan(-1);
      expect(cdt.heights[idx]).toBeCloseTo(5 - 1.5, 5);
    }
  });
});

describe("buildTerrainCdt — non-axis-aligned ring (shoreline cliff coverage)", () => {
  // Slanted, irregular ring exercises the PNPoly tie-break worst case — the
  // original sawtooth-shoreline bug. Every ring vertex must end up at the
  // basin floor regardless of edge orientation.
  const ring: Array<[number, number]> = [
    [22, 18],
    [60, 12],
    [78, 35],
    [70, 60],
    [45, 72],
    [18, 55],
  ];
  const surfaceY = 5;
  const basinDepth = 1.5;
  const cdt = buildTerrainCdt({
    width: 100,
    height: 100,
    cellSize: 8,
    carvings: [makeCarving(ring, surfaceY)],
    heightFn: () => 10,
    basinDepth,
  });

  it("places every ring vertex at the basin floor (no tie-break sawtooth)", () => {
    for (const [rx, rz] of ring) {
      const idx = cdt.vertices.findIndex(
        ([vx, vz]) => Math.abs(vx - rx) < 1e-6 && Math.abs(vz - rz) < 1e-6,
      );
      expect(idx).toBeGreaterThan(-1);
      expect(cdt.heights[idx]).toBeCloseTo(surfaceY - basinDepth, 5);
    }
  });

  it("never leaves a ring-edge boundary point at terrain height", () => {
    // Walk every triangle; for any vertex that lies on a ring segment,
    // assert it sat at basin-floor height. Catches T-junction split points
    // cleanPSLG may have inserted along the ring.
    for (const tri of cdt.triangles) {
      for (const vi of tri) {
        const [x, z] = cdt.vertices[vi];
        const onRing = ring.some(([rx, rz], k) => {
          const [nx, nz] = ring[(k + 1) % ring.length];
          const dx = nx - rx;
          const dz = nz - rz;
          const lenSq = dx * dx + dz * dz;
          if (lenSq === 0) return false;
          let t = ((x - rx) * dx + (z - rz) * dz) / lenSq;
          if (t < 0) t = 0;
          else if (t > 1) t = 1;
          const cx = rx + t * dx;
          const cz = rz + t * dz;
          return (x - cx) ** 2 + (z - cz) ** 2 < 1e-4;
        });
        if (onRing) {
          expect(cdt.heights[vi]).toBeCloseTo(surfaceY - basinDepth, 4);
        }
      }
    }
  });
});

describe("buildTerrainCdt — two non-overlapping carvings", () => {
  const ringA: Array<[number, number]> = [
    [10, 10],
    [30, 10],
    [30, 30],
    [10, 30],
  ];
  const ringB: Array<[number, number]> = [
    [60, 60],
    [80, 60],
    [80, 80],
    [60, 80],
  ];
  const cdt = buildTerrainCdt({
    width: 100,
    height: 100,
    cellSize: 10,
    carvings: [makeCarving(ringA, 4), makeCarving(ringB, 6)],
    heightFn: () => 10,
    basinDepth: 1.5,
  });

  it("includes every ring's vertices", () => {
    expect(ringHasVertex(ringA, cdt.vertices).every(Boolean)).toBe(true);
    expect(ringHasVertex(ringB, cdt.vertices).every(Boolean)).toBe(true);
  });

  it("emits no triangle whose centroid sits inside either ring", () => {
    for (const tri of cdt.triangles) {
      const [cx, cz] = triangleCentroid(cdt, tri);
      expect(pointInRingXZ(cx, cz, ringA)).toBe(false);
      expect(pointInRingXZ(cx, cz, ringB)).toBe(false);
    }
  });
});

describe("buildTerrainCdt — perimeter index sorting", () => {
  // After cleanPSLG runs, perimeter index arrays must walk each side in CCW
  // order regardless of any T-junction splits or vertex renumbering.
  const cdt = buildTerrainCdt({
    width: 80,
    height: 60,
    cellSize: 20,
    carvings: [],
    heightFn: () => 0,
    basinDepth: 1.5,
  });

  it("north walks x ascending at z=0", () => {
    const xs = cdt.perimeterIndices.north.map((i) => cdt.vertices[i][0]);
    for (let k = 1; k < xs.length; k++) expect(xs[k]).toBeGreaterThan(xs[k - 1]);
  });

  it("east walks z ascending at x=W", () => {
    const zs = cdt.perimeterIndices.east.map((i) => cdt.vertices[i][1]);
    for (let k = 1; k < zs.length; k++) expect(zs[k]).toBeGreaterThan(zs[k - 1]);
  });

  it("south walks x descending at z=H", () => {
    const xs = cdt.perimeterIndices.south.map((i) => cdt.vertices[i][0]);
    for (let k = 1; k < xs.length; k++) expect(xs[k]).toBeLessThan(xs[k - 1]);
  });

  it("west walks z descending at x=0", () => {
    const zs = cdt.perimeterIndices.west.map((i) => cdt.vertices[i][1]);
    for (let k = 1; k < zs.length; k++) expect(zs[k]).toBeLessThan(zs[k - 1]);
  });
});
