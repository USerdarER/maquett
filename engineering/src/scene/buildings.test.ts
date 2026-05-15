import * as THREE from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildBuildingGroup,
  disposeBuildingGroup,
  rebuildBuildingsGroup,
  type Building,
} from "./buildings";
import { acquireMaterial, disposeAllMaterials, releaseMaterial } from "./materialCache";
import { resetHeightFn, setHeightFn } from "./terrain";

const FLOOR_HEIGHT = 3.2;

beforeEach(() => {
  // Flat terrain by default — every test that needs a slope overrides this.
  setHeightFn(() => 0);
});

afterEach(() => {
  resetHeightFn();
  // Clear the material cache between tests so leftover ref counts can't bleed
  // into the next case. The cache is module-level state.
  disposeAllMaterials();
});

function building(overrides: Partial<Building>): Building {
  return {
    id: "b1",
    x: 0,
    z: 0,
    w: 10,
    d: 8,
    floors: 3,
    ...overrides,
  };
}

function meshes(group: THREE.Group): THREE.Mesh[] {
  return group.children.filter((c): c is THREE.Mesh => c instanceof THREE.Mesh);
}

function lines(group: THREE.Group): THREE.Line[] {
  return group.children.filter((c): c is THREE.Line => c instanceof THREE.Line);
}

describe("buildBuildingGroup — group userData and identity", () => {
  it("stamps buildingId, materialRole, and restRole on the group", () => {
    const g = buildBuildingGroup(building({ id: "abc" }));

    expect(g).toBeInstanceOf(THREE.Group);
    expect(g.userData.buildingId).toBe("abc");
    expect(g.userData.materialRole).toBe("default");
    expect(g.userData.restRole).toBe("default");
  });
});

describe("buildBuildingGroup — axis-aligned box path (no footprint)", () => {
  it("floors=3 → main box + roof + 2 floor lines (f=1, 2)", () => {
    const g = buildBuildingGroup(building({ floors: 3 }));

    const ms = meshes(g);
    const ls = lines(g);
    expect(ms).toHaveLength(2);
    expect(ls).toHaveLength(2);

    // Main box first, then roof.
    expect(ms[0].userData.role).toBe("mainBox");
    expect(ms[0].userData.buildingId).toBe("b1");
    expect(ms[1].userData.role).toBe("roof");
    expect(ms[1].userData.buildingId).toBe("b1");

    // Both are box geometries.
    expect(ms[0].geometry).toBeInstanceOf(THREE.BoxGeometry);
    expect(ms[1].geometry).toBeInstanceOf(THREE.BoxGeometry);

    // Floor lines start hidden — applySelectionHighlight reveals them.
    for (const l of ls) {
      expect(l.userData.role).toBe("floorLine");
      expect(l.visible).toBe(false);
    }
  });

  it("floors=1 → no floor lines (loop body skipped, only box + roof)", () => {
    const g = buildBuildingGroup(building({ floors: 1 }));
    expect(meshes(g)).toHaveLength(2);
    expect(lines(g)).toHaveLength(0);
  });

  it("isPart (explicit height set) → floor lines skipped even when floors > 1", () => {
    const g = buildBuildingGroup(building({ floors: 5, height: 20 }));
    expect(meshes(g)).toHaveLength(2);
    expect(lines(g)).toHaveLength(0);
  });

  it("places the box at (x, wallBaseY + wallH/2, z) and roof slightly above wallTopY", () => {
    const g = buildBuildingGroup(building({ x: 4, z: -7, floors: 2 }));
    const ms = meshes(g);
    const totalH = 2 * FLOOR_HEIGHT;

    expect(ms[0].position.x).toBe(4);
    expect(ms[0].position.z).toBe(-7);
    expect(ms[0].position.y).toBeCloseTo(totalH / 2, 5);

    expect(ms[1].position.y).toBeCloseTo(totalH + 0.1, 5);
  });
});

describe("buildBuildingGroup — short footprint falls back to box path", () => {
  it("footprint with <3 vertices is ignored (treated as no footprint)", () => {
    const g = buildBuildingGroup(building({ footprint: [[0, 0], [1, 1]], floors: 1 }));
    // Box path: BoxGeometry on the main mesh.
    const ms = meshes(g);
    expect(ms).toHaveLength(2);
    expect(ms[0].geometry).toBeInstanceOf(THREE.BoxGeometry);
  });
});

describe("buildBuildingGroup — polygon extrusion path", () => {
  const square: Array<[number, number]> = [
    [-5, -5],
    [5, -5],
    [5, 5],
    [-5, 5],
  ];

  it("4-vertex footprint, floors=3 → extruded mesh + 2 floor lines", () => {
    const g = buildBuildingGroup(building({ footprint: square, floors: 3 }));

    const ms = meshes(g);
    const ls = lines(g);
    expect(ms).toHaveLength(1);
    expect(ls).toHaveLength(2);

    expect(ms[0].geometry).toBeInstanceOf(THREE.ExtrudeGeometry);
    expect(ms[0].userData.role).toBe("mainBox");
    expect(ms[0].position.y).toBe(0); // wallBaseY for flat terrain at the centroid
  });

  it("courtyards: valid holes feed into Shape.holes; <3-vertex holes are skipped", () => {
    const validHole: Array<[number, number]> = [
      [-2, -2],
      [2, -2],
      [2, 2],
      [-2, 2],
    ];
    const tooSmallHole: Array<[number, number]> = [[0, 0], [1, 1]];
    const g = buildBuildingGroup(
      building({
        footprint: square,
        holes: [validHole, tooSmallHole],
        floors: 3,
      }),
    );

    // 1 main + floor lines for floors=3 (f=1,2). Each floor adds 1 outer line
    // + 1 line for each VALID hole. tooSmallHole is skipped both in shape.holes
    // and in the floor-line loop → 2 * (1 + 1) = 4 lines.
    expect(meshes(g)).toHaveLength(1);
    expect(lines(g)).toHaveLength(4);
  });

  it("isPart (explicit height) skips floor lines entirely", () => {
    const g = buildBuildingGroup(
      building({ footprint: square, floors: 5, height: 25 }),
    );
    expect(meshes(g)).toHaveLength(1);
    expect(lines(g)).toHaveLength(0);
  });
});

describe("buildBuildingGroup — roof caps", () => {
  const square: Array<[number, number]> = [
    [-5, -5],
    [5, -5],
    [5, 5],
    [-5, 5],
  ];

  it("pyramidal cap → ConeGeometry (4-sided pyramid)", () => {
    const g = buildBuildingGroup(
      building({ footprint: square, height: 20, roofShape: "pyramidal" }),
    );
    const ms = meshes(g);
    expect(ms).toHaveLength(2);
    expect(ms[1].userData.role).toBe("roof");
    expect(ms[1].geometry).toBeInstanceOf(THREE.ConeGeometry);
  });

  it("conical cap → ConeGeometry (smooth, 16-sided)", () => {
    const g = buildBuildingGroup(
      building({ footprint: square, height: 20, roofShape: "conical" }),
    );
    const ms = meshes(g);
    expect(ms[1].geometry).toBeInstanceOf(THREE.ConeGeometry);
  });

  it("dome cap → SphereGeometry", () => {
    const g = buildBuildingGroup(
      building({ footprint: square, height: 20, roofShape: "dome" }),
    );
    const ms = meshes(g);
    expect(ms[1].geometry).toBeInstanceOf(THREE.SphereGeometry);
  });

  it("onion cap → SphereGeometry (treated as dome for v1)", () => {
    const g = buildBuildingGroup(
      building({ footprint: square, height: 20, roofShape: "onion" }),
    );
    const ms = meshes(g);
    expect(ms[1].geometry).toBeInstanceOf(THREE.SphereGeometry);
  });

  it("explicit roofHeight overrides the cone-family default cap height", () => {
    // A 30 m total with roofHeight 4 should produce a cap that's exactly 4 m
    // (well within the totalH * 0.9 cap). With the default rule, a pyramidal
    // cap would be min(2*radius, totalH*0.25) = min(2*5, 7.5) = 7.5 m. So if
    // the explicit override is honoured, the cap mesh's ConeGeometry will be
    // scaled to 4 m, not 7.5.
    const g = buildBuildingGroup(
      building({
        footprint: square,
        height: 30,
        roofShape: "pyramidal",
        roofHeight: 4,
      }),
    );
    const cap = meshes(g)[1];
    // ConeGeometry parameters are stashed on `parameters` for diagnostic /
    // serialization purposes — convenient probe for the resolved cap height.
    const params = (cap.geometry as THREE.ConeGeometry).parameters;
    expect(params.height).toBe(4);
  });
});

describe("buildBuildingGroup — terrain hug", () => {
  it("polygon + terrainHug=true: bakes per-vertex Y from getHeight; no floor lines", () => {
    // Non-flat terrain so we can see the bake actually happen.
    setHeightFn((x) => x * 0.5);

    const footprint: Array<[number, number]> = [
      [-10, -10],
      [10, -10],
      [10, 10],
      [-10, 10],
    ];
    const g = buildBuildingGroup(
      building({ footprint, floors: 3, terrainHug: true }),
    );

    const ms = meshes(g);
    expect(ms).toHaveLength(1);
    expect(lines(g)).toHaveLength(0);
    // Terrain-hug bakes world Y into vertex positions — mesh origin stays 0.
    expect(ms[0].position.y).toBe(0);

    // Confirm at least two distinct Y values among the baked positions: the
    // top row sits at maxBottom + wallH, the bottom row sits at varying
    // per-vertex terrain heights. (Flat terrain would produce just two
    // distinct Ys; sloped terrain produces more.)
    const pos = (ms[0].geometry as THREE.BufferGeometry).attributes.position;
    const ys = new Set<number>();
    for (let i = 0; i < pos.count; i++) ys.add(Number(pos.getY(i).toFixed(4)));
    expect(ys.size).toBeGreaterThan(2);
  });

  it("terrainHug also walks holes when sampling maxBottom (no throw on holes)", () => {
    setHeightFn((x) => x * 0.5);

    const footprint: Array<[number, number]> = [
      [-10, -10],
      [10, -10],
      [10, 10],
      [-10, 10],
    ];
    const hole: Array<[number, number]> = [
      [-3, -3],
      [3, -3],
      [3, 3],
      [-3, 3],
    ];
    const g = buildBuildingGroup(
      building({ footprint, holes: [hole], floors: 3, terrainHug: true }),
    );

    expect(meshes(g)).toHaveLength(1);
    expect(lines(g)).toHaveLength(0);
  });
});

describe("rebuildBuildingsGroup", () => {
  it("clears prior children and adds one group per building", () => {
    const parent = new THREE.Group();
    rebuildBuildingsGroup(parent, [
      building({ id: "a" }),
      building({ id: "b", x: 20 }),
    ]);
    expect(parent.children).toHaveLength(2);
    expect((parent.children[0] as THREE.Group).userData.buildingId).toBe("a");
    expect((parent.children[1] as THREE.Group).userData.buildingId).toBe("b");

    // Replace with a different set.
    rebuildBuildingsGroup(parent, [building({ id: "c" })]);
    expect(parent.children).toHaveLength(1);
    expect((parent.children[0] as THREE.Group).userData.buildingId).toBe("c");
  });

  it("with an empty buildings array → parent is emptied", () => {
    const parent = new THREE.Group();
    rebuildBuildingsGroup(parent, [building({ id: "a" })]);
    expect(parent.children).toHaveLength(1);

    rebuildBuildingsGroup(parent, []);
    expect(parent.children).toHaveLength(0);
  });

  it("non-group children added by callers are not disposed (and are still removed)", () => {
    // Defensive smoke: rebuild loops over every child but only calls dispose
    // on THREE.Group children. A loose mesh should be removed without an
    // unhandled call on its dispose.
    const parent = new THREE.Group();
    const loose = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1));
    parent.add(loose);

    rebuildBuildingsGroup(parent, [building({ id: "x" })]);
    expect(parent.children).toHaveLength(1);
    expect(parent.children[0]).not.toBe(loose);
  });
});

describe("disposeBuildingGroup — ADR-008 ref-count invariant", () => {
  it("releases the default material so its ref count drops to zero on solo build", () => {
    // Acquire `default` separately so the cache is populated (refcount 1)
    // and we can spy on the shared instance's dispose.
    const sharedMat = acquireMaterial("default");
    const disposeSpy = vi.spyOn(sharedMat, "dispose");

    // Building the group acquires `default` again (refcount → 2) and `edge`
    // (its own entry; refcount 1).
    const g = buildBuildingGroup(building({}));

    disposeBuildingGroup(g);
    // Group released its `default` reference → refcount back to 1.
    expect(disposeSpy).not.toHaveBeenCalled();

    // Release the one we held → refcount 0 → dispose fires.
    releaseMaterial("default");
    expect(disposeSpy).toHaveBeenCalledTimes(1);
  });

  it("disposes every Mesh/Line geometry attached to the group", () => {
    const square: Array<[number, number]> = [
      [-5, -5],
      [5, -5],
      [5, 5],
      [-5, 5],
    ];
    const g = buildBuildingGroup(building({ footprint: square, floors: 3 }));
    const geometries = [
      ...meshes(g).map((m) => m.geometry),
      ...lines(g).map((l) => l.geometry),
    ];
    const spies = geometries.map((geo) => vi.spyOn(geo, "dispose"));

    disposeBuildingGroup(g);

    for (const spy of spies) expect(spy).toHaveBeenCalledTimes(1);
  });
});
