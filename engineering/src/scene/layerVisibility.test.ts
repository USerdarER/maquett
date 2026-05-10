// ADR-038 — pin the layer-routing contract that the visibility split
// depends on. Two consumers read these predicates:
//   1. DefaultPanel.tsx, to compute per-row counts.
//   2. TopoModel.tsx, to partition `state.buildings` into the three sibling
//      parent groups (buildings / landmarks / towerBuildings) at rebuild time.
// A regression in either predicate would silently miscategorise a building —
// e.g. Hagia Sophia would render under the Buildings layer toggle instead of
// Landmarks, defeating the whole point of the split.

import { describe, it, expect } from "vitest";
import {
  buildingKindLayer,
  isLandmarkKind,
  isTowerKind,
  type BuildingKind,
  type BuildingLayer,
} from "./buildings";

describe("isLandmarkKind / isTowerKind — layer routing predicates", () => {
  // Exhaustive over BuildingKind: every literal must route to exactly one of
  // {generic, landmark, tower}. If a future kind lands without an explicit
  // bucket it would silently route to generic (the fallback in the partition
  // loop), which is the same kind of silent regression ADR-037 §3 was added
  // to guard against.
  const ALL_KINDS: readonly BuildingKind[] = [
    "generic",
    "historic",
    "religious",
    "landmark",
    "tower",
  ];

  it("routes generic and undefined to neither bucket", () => {
    expect(isLandmarkKind("generic")).toBe(false);
    expect(isTowerKind("generic")).toBe(false);
    expect(isLandmarkKind(undefined)).toBe(false);
    expect(isTowerKind(undefined)).toBe(false);
  });

  it("routes historic / religious / landmark to the Landmarks layer", () => {
    expect(isLandmarkKind("historic")).toBe(true);
    expect(isLandmarkKind("religious")).toBe(true);
    expect(isLandmarkKind("landmark")).toBe(true);
    expect(isTowerKind("historic")).toBe(false);
    expect(isTowerKind("religious")).toBe(false);
    expect(isTowerKind("landmark")).toBe(false);
  });

  it("routes tower to the Monuments layer (matches the import-toggle that brought it in)", () => {
    expect(isTowerKind("tower")).toBe(true);
    expect(isLandmarkKind("tower")).toBe(false);
  });

  it("each kind belongs to at most one layer bucket", () => {
    for (const k of ALL_KINDS) {
      const inLandmarks = isLandmarkKind(k);
      const inTowers = isTowerKind(k);
      expect(inLandmarks && inTowers).toBe(false);
    }
  });

  it("partition coverage — every kind ends up somewhere predictable", () => {
    // Reconstruct the routing table the way the buildings rebuild does it:
    //   landmark bucket → isLandmarkKind
    //   tower    bucket → isTowerKind
    //   generic  bucket → otherwise
    const buckets: Record<BuildingKind, "landmark" | "tower" | "generic"> = {
      generic: "generic",
      historic: "generic",
      religious: "generic",
      landmark: "generic",
      tower: "generic",
    };
    for (const k of ALL_KINDS) {
      if (isLandmarkKind(k)) buckets[k] = "landmark";
      else if (isTowerKind(k)) buckets[k] = "tower";
    }
    expect(buckets).toEqual({
      generic: "generic",
      historic: "landmark",
      religious: "landmark",
      landmark: "landmark",
      tower: "tower",
    });
  });
});

// `buildingKindLayer` is the compile-time-checked source of truth that
// `isLandmarkKind` / `isTowerKind` delegate to. The runtime tests below
// pin the kind → layer mapping; the compile-time guarantee comes from
// the `_exhaustive: never` line in the switch — adding a new BuildingKind
// without extending the switch fails type-check, so future kinds cannot
// silently route to "buildings" the way a hand-edited test array might.
describe("buildingKindLayer — exhaustive routing", () => {
  it("maps every BuildingKind (and undefined) to the expected layer", () => {
    const cases: Array<[BuildingKind | undefined, BuildingLayer]> = [
      [undefined, "buildings"],
      ["generic", "buildings"],
      ["historic", "landmarks"],
      ["religious", "landmarks"],
      ["landmark", "landmarks"],
      ["tower", "monuments"],
    ];
    for (const [kind, expected] of cases) {
      expect(buildingKindLayer(kind), `kind=${String(kind)}`).toBe(expected);
    }
  });

  it("agrees with isLandmarkKind / isTowerKind for every kind", () => {
    const ALL: Array<BuildingKind | undefined> = [
      undefined,
      "generic",
      "historic",
      "religious",
      "landmark",
      "tower",
    ];
    for (const k of ALL) {
      expect(isLandmarkKind(k)).toBe(buildingKindLayer(k) === "landmarks");
      expect(isTowerKind(k)).toBe(buildingKindLayer(k) === "monuments");
    }
  });
});
