// Section cut tool — pure state shape + plane math.
//
// State lives in Workspace3D (next to `vis` and `sun`), not in `useEditState`,
// because section is non-modal scene-appearance state — it doesn't add or
// remove buildings or affect selection. See ADR-024.
//
// `buildSectionPlane` mutates a caller-owned `THREE.Plane` in place: TopoModel
// allocates one plane on mount and the section effect rewrites it on every
// slider tick. Reusing the same instance avoids any THREE.js material program
// recompile on parameter change (the renderer's `clippingPlanes` array
// reference stays the same).
//
// Plane math conventions (Three.js +Y up, XZ horizontal):
//   axis="x" → normal = (cosθ, 0,  sinθ)   tilt swings YZ-plane around Y
//   axis="y" → normal = (0,    cosθ, sinθ) tilt swings XZ-plane around X
//   axis="z" → normal = (sinθ, 0,  cosθ)   tilt swings XY-plane around Y
// The plane equation is normal·p + constant = 0, and Three.js culls the
// negative side. Setting constant = -position keeps "everything in front of
// the slider" (axis · p < position), matching the user-facing "Hide back
// half" mental model.

import * as THREE from "three";

export type SectionAxis = "x" | "y" | "z";

export type SectionState = {
  axis: SectionAxis;
  position: number;
  angle: number;
  showHatch: boolean;
  hideBack: boolean;
};

export const INITIAL_SECTION: SectionState = {
  axis: "x",
  position: 42,
  angle: 0,
  showHatch: true,
  hideBack: true,
};

export function buildSectionPlane(s: SectionState, target: THREE.Plane): THREE.Plane {
  const rad = (s.angle * Math.PI) / 180;
  const c = Math.cos(rad);
  const sin = Math.sin(rad);
  switch (s.axis) {
    case "x":
      target.normal.set(c, 0, sin);
      break;
    case "y":
      target.normal.set(0, c, sin);
      break;
    case "z":
      target.normal.set(sin, 0, c);
      break;
  }
  target.constant = -s.position;
  return target;
}
