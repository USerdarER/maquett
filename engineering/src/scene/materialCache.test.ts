import * as THREE from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  acquireMaterial,
  disposeAllMaterials,
  releaseMaterial,
  type MatRole,
} from "./materialCache";

const STANDARD_ROLES: ReadonlyArray<"default" | "selected" | "wall"> = [
  "default",
  "selected",
  "wall",
];

// The cache is module-level state; reset it between tests so leftover entries
// from one case can't bleed into the next. `disposeAllMaterials` is also one
// of the functions under test — exercising it in afterEach also guarantees it
// doesn't throw on partial or empty caches.
afterEach(() => {
  disposeAllMaterials();
});

describe("acquireMaterial — role coverage", () => {
  it.each(STANDARD_ROLES)(
    "%s role returns a MeshStandardMaterial with ADR-024 sided settings",
    (role) => {
      const m = acquireMaterial(role);
      expect(m).toBeInstanceOf(THREE.MeshStandardMaterial);
      // ADR-024: every scene material is DoubleSide so the section cut tool
      // reveals filled interiors. shadowSide is pinned to BackSide so the
      // cardboard-stripe self-shadow artefact doesn't appear.
      expect(m.side).toBe(THREE.DoubleSide);
      expect(m.shadowSide).toBe(THREE.BackSide);
    },
  );

  it("edge role returns a LineBasicMaterial (no side/shadow settings)", () => {
    const m = acquireMaterial("edge");
    expect(m).toBeInstanceOf(THREE.LineBasicMaterial);
  });
});

describe("acquireMaterial / releaseMaterial — ref-counting", () => {
  it("two acquires of the same role return the SAME instance", () => {
    const a = acquireMaterial("default");
    const b = acquireMaterial("default");
    expect(b).toBe(a);
  });

  it("two acquires of different roles return DIFFERENT instances", () => {
    const def = acquireMaterial("default");
    const sel = acquireMaterial("selected");
    expect(sel).not.toBe(def);
  });

  it("release once after two acquires keeps the entry alive (no dispose)", () => {
    const m = acquireMaterial("default");
    const disposeSpy = vi.spyOn(m, "dispose");
    acquireMaterial("default"); // count: 2

    releaseMaterial("default"); // count: 1
    expect(disposeSpy).not.toHaveBeenCalled();
    // Still cached — a fresh acquire returns the same instance.
    expect(acquireMaterial("default")).toBe(m);
  });

  it("releasing to zero disposes the material exactly once", () => {
    const m = acquireMaterial("default");
    const disposeSpy = vi.spyOn(m, "dispose");

    releaseMaterial("default"); // count → 0 → dispose
    expect(disposeSpy).toHaveBeenCalledTimes(1);

    // Re-acquiring after disposal returns a FRESH instance, not the disposed
    // one — the cache entry was deleted on release-to-zero.
    const next = acquireMaterial("default");
    expect(next).not.toBe(m);
  });

  it("releaseMaterial on a role that was never acquired is a no-op", () => {
    // No throw, no side effect. Repeated release on an empty entry is also safe.
    expect(() => releaseMaterial("default")).not.toThrow();
    expect(() => releaseMaterial("edge")).not.toThrow();
  });

  it("release past zero is harmless (cache entry was already removed)", () => {
    acquireMaterial("default");
    releaseMaterial("default"); // → 0, disposed, entry removed
    // Second release sees no entry and returns early.
    expect(() => releaseMaterial("default")).not.toThrow();
  });
});

describe("disposeAllMaterials", () => {
  it("disposes every cached entry and clears the cache", () => {
    const roles: MatRole[] = ["default", "selected", "edge", "wall"];
    const materials = roles.map((r) => acquireMaterial(r));
    const spies = materials.map((m) => vi.spyOn(m, "dispose"));

    disposeAllMaterials();

    for (const spy of spies) expect(spy).toHaveBeenCalledTimes(1);

    // After dispose-all, a re-acquire returns a fresh instance for every role.
    for (let i = 0; i < roles.length; i++) {
      const next = acquireMaterial(roles[i]);
      expect(next).not.toBe(materials[i]);
    }
  });

  it("is a no-op on an empty cache (no throw)", () => {
    expect(() => disposeAllMaterials()).not.toThrow();
  });
});
