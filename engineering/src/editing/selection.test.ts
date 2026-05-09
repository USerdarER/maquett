import { describe, it, expect } from "vitest";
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

function fakeBuildingGroup(id: string, lineCount = 2): THREE.Group {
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
    applySelectionHighlight(scene, null);
    for (const id of ["b1", "b2"]) {
      for (const line of floorLines(buildingChild(scene, id))) {
        expect(line.visible).toBe(false);
      }
    }
  });

  it("shows floor lines on the selected building only", () => {
    const scene = fakeScene("b1", "b2");
    applySelectionHighlight(scene, "b1");
    for (const line of floorLines(buildingChild(scene, "b1"))) {
      expect(line.visible).toBe(true);
    }
    for (const line of floorLines(buildingChild(scene, "b2"))) {
      expect(line.visible).toBe(false);
    }
  });

  it("hides floor lines again when selection is cleared", () => {
    const scene = fakeScene("b1", "b2");
    applySelectionHighlight(scene, "b1");
    applySelectionHighlight(scene, null);
    for (const id of ["b1", "b2"]) {
      for (const line of floorLines(buildingChild(scene, id))) {
        expect(line.visible).toBe(false);
      }
    }
  });

  it("moves visibility when selection changes from one building to another", () => {
    const scene = fakeScene("b1", "b2");
    applySelectionHighlight(scene, "b1");
    applySelectionHighlight(scene, "b2");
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
    applySelectionHighlight(scene, "b1");
    for (const line of floorLines(buildingChild(scene, "b1"))) {
      line.visible = false; // simulate fresh-after-rebuild state
    }
    applySelectionHighlight(scene, "b1");
    for (const line of floorLines(buildingChild(scene, "b1"))) {
      expect(line.visible).toBe(true);
    }
  });
});

describe("applySelectionHighlight — material role still flips", () => {
  // Smoke test that the pre-existing responsibility is unaffected.
  it("flips materialRole on selected building", () => {
    const scene = fakeScene("b1", "b2");
    applySelectionHighlight(scene, "b1");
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

    applySelectionHighlight(scene, "b1");
    expect(child.userData.materialRole).toBe("selected");

    applySelectionHighlight(scene, null);
    expect(child.userData.materialRole).toBe("landmark");
  });
});
