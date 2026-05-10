// ADR-040 — pin the LayerId contract after the landmarks + monuments
// rollback. The Buildings row in DefaultPanel covers every imported and
// drawn building (any former historic / religious / landmark / tower kind
// included) plus the standalone monument-marker meshes; Walls and Plazas
// keep their own rows from ADR-038. A regression that re-promotes either
// of the rolled-back layers to first-class would resurface here as either
// a compile error (the literal omitted from VisState) or a runtime
// assertion failure on the key list.

import { describe, it, expect } from "vitest";
import type { VisState } from "../ui/panels/DefaultPanel";

describe("VisState — post-ADR-040 layer keys", () => {
  it("matches the nine post-rollback layers and excludes landmarks / monuments", () => {
    // Construct an exhaustive VisState — `Record<LayerId, boolean>` makes any
    // missing or extra key a compile error. The runtime assertion then pins
    // the order-independent set of keys.
    const allOn: VisState = {
      buildings: true,
      walls: true,
      roads: true,
      plazas: true,
      terrain: true,
      contours: true,
      trees: true,
      parks: true,
      water: true,
    };
    const keys = Object.keys(allOn).sort();
    expect(keys).toEqual(
      [
        "buildings",
        "walls",
        "roads",
        "plazas",
        "terrain",
        "contours",
        "trees",
        "parks",
        "water",
      ].sort(),
    );
    expect(keys).not.toContain("landmarks");
    expect(keys).not.toContain("monuments");
  });
});
