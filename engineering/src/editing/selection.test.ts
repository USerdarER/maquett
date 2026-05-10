import { describe, it, expect, vi } from "vitest";
import * as THREE from "three";
import { applySelectionHighlight } from "./selection";
import { acquireMaterial } from "../scene/materialCache";

// ---------------------------------------------------------------------------
// Test factories — synthesize the scene shape that buildBuildingGroup produces:
//   parent THREE.Group
//   └─ child THREE.Group (one per building, userData.buildingId)
//      ├─ mainBox THREE.Mesh (userData.role = "mainBox")
//      └─ N THREE.Line floor lines (userData.role = "floorLine", visible: false)
// ---------------------------------------------------------------------------

// `restRole` is set on every group to mirror buildBuildingGroup's contract
// (ADR-037 §3). Tests that exercise the missing-restRole regression path
// build groups directly via `fakeBuildingGroupNoRestRole` below.
function fakeBuildingGroup(id: string, lineCount = 2): THREE.Group {
  const group = new THREE.Group();
  group.userData.buildingId = id;
  group.userData.materialRole = "default";
  group.userData.restRole = "default";

  const mainBox = new THREE.Mesh(
    new THREE.BoxGeometry(1, 1, 1),
    acquireMaterial("default"),
  );
  mainBox.userData.buildingId = id;
  mainBox.userData.role = "mainBox";
  group.add(mainBox);

  const edgeMat = acquireMaterial("edge");
  for (let i = 0; i < lineCount; i++) {
    const geo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, i, 0),
      new THREE.Vector3(1, i, 0),
    ]);
    const line = new THREE.Line(geo, edgeMat);
    line.userData.role = "floorLine";
    line.visible = false;
    group.add(line);
  }
  return group;
}

function fakeScene(...ids: string[]): THREE.Group {
  const parent = new THREE.Group();
  for (const id of ids) parent.add(fakeBuildingGroup(id));
  return parent;
}

function buildingChild(parent: THREE.Group, id: string): THREE.Group {
  return parent.children.find(
    (c): c is THREE.Group =>
      c instanceof THREE.Group && c.userData.buildingId === id,
  )!;
}

function floorLines(group: THREE.Group): THREE.Line[] {
  return group.children.filter(
    (c): c is THREE.Line =>
      c instanceof THREE.Line && c.userData.role === "floorLine",
  );
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("applySelectionHighlight — floor line visibility", () => {
  it("keeps all floor lines hidden when no building is selected", () => {
    const scene = fakeScene("b1", "b2");
    applySelectionHighlight([scene],null);
    for (const id of ["b1", "b2"]) {
      for (const line of floorLines(buildingChild(scene, id))) {
        expect(line.visible).toBe(false);
      }
    }
  });

  it("shows floor lines on the selected building only", () => {
    const scene = fakeScene("b1", "b2");
    applySelectionHighlight([scene],"b1");
    for (const line of floorLines(buildingChild(scene, "b1"))) {
      expect(line.visible).toBe(true);
    }
    for (const line of floorLines(buildingChild(scene, "b2"))) {
      expect(line.visible).toBe(false);
    }
  });

  it("hides floor lines again when selection is cleared", () => {
    const scene = fakeScene("b1", "b2");
    applySelectionHighlight([scene],"b1");
    applySelectionHighlight([scene],null);
    for (const id of ["b1", "b2"]) {
      for (const line of floorLines(buildingChild(scene, id))) {
        expect(line.visible).toBe(false);
      }
    }
  });

  it("moves visibility when selection changes from one building to another", () => {
    const scene = fakeScene("b1", "b2");
    applySelectionHighlight([scene],"b1");
    applySelectionHighlight([scene],"b2");
    for (const line of floorLines(buildingChild(scene, "b1"))) {
      expect(line.visible).toBe(false);
    }
    for (const line of floorLines(buildingChild(scene, "b2"))) {
      expect(line.visible).toBe(true);
    }
  });

  it("re-asserts visibility on the same selection (rebuild-path safety)", () => {
    // Simulates: state.buildings changed (rebuild fired) but selectedId did
    // not. The materialRole-based early-return must NOT skip the visibility
    // update. We mutate visibility under the function's feet to verify the
    // next call corrects it.
    const scene = fakeScene("b1");
    applySelectionHighlight([scene],"b1");
    for (const line of floorLines(buildingChild(scene, "b1"))) {
      line.visible = false; // simulate fresh-after-rebuild state
    }
    applySelectionHighlight([scene],"b1");
    for (const line of floorLines(buildingChild(scene, "b1"))) {
      expect(line.visible).toBe(true);
    }
  });
});

describe("applySelectionHighlight — material role still flips", () => {
  // Smoke test that the pre-existing responsibility is unaffected.
  it("flips materialRole on selected building", () => {
    const scene = fakeScene("b1", "b2");
    applySelectionHighlight([scene],"b1");
    expect(buildingChild(scene, "b1").userData.materialRole).toBe("selected");
    expect(buildingChild(scene, "b2").userData.materialRole).toBe("default");
  });

  // Phase B (ADR-036) — kind-tagged buildings carry `userData.restRole` so
  // the deselect path returns to that role instead of hard-coding "default".
  // Without this, a Hagia Sophia would lose its sandstone tint as soon as
  // anything else got selected.
  it("restores landmark restRole on deselect", () => {
    const scene = fakeScene("b1");
    const child = buildingChild(scene, "b1");
    child.userData.restRole = "landmark";
    child.userData.materialRole = "landmark";

    applySelectionHighlight([scene],"b1");
    expect(child.userData.materialRole).toBe("selected");

    applySelectionHighlight([scene],null);
    expect(child.userData.materialRole).toBe("landmark");
  });
});

// ---------------------------------------------------------------------------
// ADR-037 §3 — fail-loudly when a building group is missing userData.restRole
// ---------------------------------------------------------------------------

// Regression-shape factory: omits `restRole` to simulate a future scene
// module that constructs a building group without going through
// `buildBuildingGroup`. `materialRole` is still set so the deselect swap
// path engages (oldRole=selected → newRole=default via fallback).
function fakeBuildingGroupNoRestRole(id: string): THREE.Group {
  const group = new THREE.Group();
  group.userData.buildingId = id;
  group.userData.materialRole = "default";
  const mainBox = new THREE.Mesh(
    new THREE.BoxGeometry(1, 1, 1),
    acquireMaterial("default"),
  );
  mainBox.userData.buildingId = id;
  mainBox.userData.role = "mainBox";
  group.add(mainBox);
  return group;
}

describe("applySelectionHighlight — restRole tightening (ADR-037 §3)", () => {
  it("warns once when restRole is missing on a deselect", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const parent = new THREE.Group();
      const child = fakeBuildingGroupNoRestRole("b1");
      parent.add(child);

      // Select first — does not warn (selection path doesn't read restRole).
      applySelectionHighlight([parent], "b1");
      expect(warn).not.toHaveBeenCalled();

      // Deselect — warn fires once because restRole is undefined.
      applySelectionHighlight([parent], null);
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn.mock.calls[0][0]).toContain("missing userData.restRole");
      expect(warn.mock.calls[0][0]).toContain("b1");

      // Re-select then deselect again — flag-stamped on the group, no
      // second warn (one warning is enough; we don't want to flood the
      // console for a single misbehaving module).
      applySelectionHighlight([parent], "b1");
      applySelectionHighlight([parent], null);
      expect(warn).toHaveBeenCalledTimes(1);
    } finally {
      warn.mockRestore();
    }
  });

  it("does not warn when restRole is set to default (happy path)", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const scene = fakeScene("b1");
      // Round-trip select → deselect; the factory now stamps restRole so
      // the warn condition is never met.
      applySelectionHighlight([scene],"b1");
      applySelectionHighlight([scene],null);
      expect(warn).not.toHaveBeenCalled();
    } finally {
      warn.mockRestore();
    }
  });

  it("does not warn when restRole is set to landmark (kind-tagged path)", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const scene = fakeScene("b1");
      const child = buildingChild(scene, "b1");
      child.userData.restRole = "landmark";
      child.userData.materialRole = "landmark";

      applySelectionHighlight([scene],"b1");
      applySelectionHighlight([scene],null);
      expect(warn).not.toHaveBeenCalled();
    } finally {
      warn.mockRestore();
    }
  });
});

// ---------------------------------------------------------------------------
// ADR-038 — multi-parent scenes. Buildings split across `buildingsGroup`,
// `landmarksGroup`, and `towerBuildingsGroup` so each layer can flip
// visibility independently. Selection must traverse all parents and the
// landmark-restRole round-trip must survive a parent that's not the first
// in the array.
// ---------------------------------------------------------------------------

describe("applySelectionHighlight — multi-parent (ADR-038)", () => {
  it("flips selection on a building that lives in the second parent", () => {
    const generic = fakeScene("g1");
    const landmarks = fakeScene("l1");
    const child = buildingChild(landmarks, "l1");
    child.userData.restRole = "landmark";
    child.userData.materialRole = "landmark";

    applySelectionHighlight([generic, landmarks], "l1");
    expect(child.userData.materialRole).toBe("selected");
    expect(buildingChild(generic, "g1").userData.materialRole).toBe("default");
  });

  it("restores landmark restRole on deselect when parent is non-first", () => {
    const generic = fakeScene("g1");
    const landmarks = fakeScene("l1");
    const child = buildingChild(landmarks, "l1");
    child.userData.restRole = "landmark";
    child.userData.materialRole = "landmark";

    applySelectionHighlight([generic, landmarks], "l1");
    applySelectionHighlight([generic, landmarks], null);
    expect(child.userData.materialRole).toBe("landmark");
  });

  it("toggles floor lines only on the selected building across parents", () => {
    const generic = fakeScene("g1", "g2");
    const landmarks = fakeScene("l1");
    applySelectionHighlight([generic, landmarks], "l1");
    for (const line of floorLines(buildingChild(landmarks, "l1"))) {
      expect(line.visible).toBe(true);
    }
    for (const id of ["g1", "g2"]) {
      for (const line of floorLines(buildingChild(generic, id))) {
        expect(line.visible).toBe(false);
      }
    }
  });

  it("handles an empty parents array as a no-op", () => {
    expect(() => applySelectionHighlight([], "anything")).not.toThrow();
    expect(() => applySelectionHighlight([], null)).not.toThrow();
  });
});
