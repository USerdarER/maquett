// Orbit / pan / zoom camera controls. Owns the camera lifecycle so callers
// can swap projections without breaking event-handler closures.
//
// **Why the camera lives in a `let` (not the parameter)** — Phase 3 Step 9
// added `setProjection(kind)` which builds a new camera and reassigns it.
// Mouse / wheel / touch handlers close over the camera reference; if the
// reference were the parameter, swapping it wouldn't reach the handlers
// (they'd keep poking the disposed camera). Hoisting to a `let` makes the
// reassignment visible to every closure. The handle exposes `getCamera()`
// for callers (TopoModel uses it for `renderer.render(scene, camera)`).
//
// **Ortho frustum is derived from `refs.dist × tan(fov/2)`** — the
// perspective camera's visible vertical extent at distance `d` with FOV
// `fov` is `2·d·tan(fov/2)`. Building the orthographic frustum to match
// keeps the swap visually seamless (same scene scale at the moment of
// swap). Wheel-zoom continues to mutate `refs.dist`; ortho's
// `updateCamera` recomputes the frustum each tick from the current dist.
// This keeps a single scalar (`dist`) as the source of zoom truth across
// both projections — switching back to perspective preserves zoom level.
//
// The `view-preset` animations live here too (instead of in a separate
// module) because they manipulate the same `refs.theta/phi` the orbit
// handler does — co-location keeps the per-frame contention obvious.
// Animation supersession via a counter token: each `animateToView`
// increments it, per-frame ticks bail when superseded. Mouse-down also
// bumps the token so dragging cancels the animation cleanly.

import * as THREE from "three";

const FOV_DEG = 40;
const HALF_FOV_TAN = Math.tan(THREE.MathUtils.degToRad(FOV_DEG / 2));

export type CameraRefs = {
  theta: number;
  phi: number;
  dist: number;
  target: THREE.Vector3;
};

export type ProjectionKind = "persp" | "ortho";
export type ViewPreset = "iso" | "top" | "front" | "side";

export type CameraControlsHandle = {
  dispose: () => void;
  updateCamera: () => void;
  setCursor: (cursor: string) => void;
  /** Move the orbit target and zoom distance (used after import resizes the world). */
  recenter: (target: THREE.Vector3, dist: number) => void;
  /** Adjust the wheel-zoom min/max distance (m). */
  setDistLimits: (min: number, max: number) => void;
  /** Adjust the pan-drag sensitivity (world m per pixel). Defaults to 0.15. */
  setPanSpeed: (speedPerPixel: number) => void;
  /** Read the currently active camera (perspective or orthographic). */
  getCamera: () => THREE.PerspectiveCamera | THREE.OrthographicCamera;
  /** Read which projection kind the camera is currently using. */
  getProjection: () => ProjectionKind;
  /**
   * Swap the camera between perspective and orthographic. Preserves target,
   * dist, theta, phi, near/far. Visually seamless — ortho frustum is sized
   * to match the perspective camera's visible extent at the moment of swap.
   */
  setProjection: (kind: ProjectionKind) => void;
  /**
   * Animate `theta` / `phi` to canned angles for a view preset. `target`
   * and `dist` are preserved (presets reset orientation, not framing).
   * Re-entering supersedes any in-flight animation.
   */
  animateToView: (view: ViewPreset, durationMs?: number) => void;
  /**
   * Compute scene bbox via `Box3.setFromObject(sceneRoot)` and recenter +
   * zoom to fit. No-ops on empty bboxes (e.g. before scene init).
   */
  frameAll: (sceneRoot: THREE.Object3D) => void;
};

export type CameraControlsOptions = {
  /**
   * Callback fired when `setProjection` swaps the camera. Lets the caller
   * keep an external ref in sync (e.g. TopoModel's `cameraRef.current` is
   * read by `useSceneInteraction`).
   */
  onCameraChanged?: (next: THREE.PerspectiveCamera | THREE.OrthographicCamera) => void;
  /**
   * Viewport size in CSS pixels. Used by ortho's `updateCamera` to size the
   * frustum. Defaults to `domEl.clientWidth/clientHeight`. A function
   * (rather than a snapshot) is required because viewport size changes on
   * window resize.
   */
  getViewport?: () => { w: number; h: number };
};

const VIEW_ANGLES: Readonly<Record<ViewPreset, { theta: number; phi: number }>> = {
  iso:   { theta: Math.PI / 5,  phi: Math.PI / 5.5 },
  top:   { theta: 0,            phi: Math.PI / 2.2 },
  front: { theta: 0,            phi: 0.05          },
  side:  { theta: Math.PI / 2,  phi: 0.05          },
};

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function attachCameraControls(
  domEl: HTMLElement,
  initialCamera: THREE.PerspectiveCamera | THREE.OrthographicCamera,
  refs: CameraRefs,
  opts: CameraControlsOptions = {},
): CameraControlsHandle {
  let camera: THREE.PerspectiveCamera | THREE.OrthographicCamera = initialCamera;

  const readViewport = (): { w: number; h: number } => {
    if (opts.getViewport) return opts.getViewport();
    return { w: domEl.clientWidth, h: domEl.clientHeight };
  };

  const updateCamera = () => {
    const { theta, phi, dist, target } = refs;
    camera.position.set(
      target.x + dist * Math.sin(theta) * Math.cos(phi),
      target.y + dist * Math.sin(phi),
      target.z + dist * Math.cos(theta) * Math.cos(phi),
    );
    camera.lookAt(target);
    if (camera instanceof THREE.OrthographicCamera) {
      const { w, h } = readViewport();
      const aspect = h > 0 ? w / h : 1;
      const halfH = dist * HALF_FOV_TAN;
      const halfW = halfH * aspect;
      camera.left = -halfW;
      camera.right = halfW;
      camera.top = halfH;
      camera.bottom = -halfH;
      camera.updateProjectionMatrix();
    }
  };

  const mouse = { down: false, x: 0, y: 0, button: 0 };
  let cursorIdle = "grab";
  let distMin = 20;
  let distMax = 180;
  let panSpeed = 0.15;
  let animToken = 0;

  const onDown = (ex: number, ey: number, button: number) => {
    mouse.down = true;
    mouse.x = ex;
    mouse.y = ey;
    mouse.button = button;
    // Cancel any in-flight view-preset animation so it doesn't fight the user.
    animToken++;
    domEl.style.cursor = button === 2 ? "move" : cursorIdle === "crosshair" ? "crosshair" : "grabbing";
  };

  const onUp = () => {
    mouse.down = false;
    domEl.style.cursor = cursorIdle;
  };

  const onMove = (ex: number, ey: number) => {
    if (!mouse.down) return;
    const dx = ex - mouse.x;
    const dy = ey - mouse.y;
    if (mouse.button === 2) {
      const right = new THREE.Vector3();
      camera.getWorldDirection(right);
      const up = new THREE.Vector3(0, 1, 0);
      right.cross(up).normalize();
      const forward = new THREE.Vector3();
      camera.getWorldDirection(forward);
      forward.y = 0;
      forward.normalize();
      refs.target.add(right.multiplyScalar(-dx * panSpeed));
      refs.target.add(forward.multiplyScalar(dy * panSpeed));
    } else {
      refs.theta -= dx * 0.004;
      refs.phi = Math.max(0.05, Math.min(Math.PI / 2.2, refs.phi + dy * 0.004));
    }
    mouse.x = ex;
    mouse.y = ey;
    updateCamera();
  };

  const onWheel = (e: WheelEvent) => {
    e.preventDefault();
    // Wheel sensitivity scales with zoom distance so big bboxes don't take
    // dozens of scroll-ticks to traverse.
    const speed = Math.max(0.06, refs.dist * 0.001);
    refs.dist = Math.max(distMin, Math.min(distMax, refs.dist + e.deltaY * speed));
    updateCamera();
  };

  const md = (e: MouseEvent) => onDown(e.clientX, e.clientY, e.button);
  const mm = (e: MouseEvent) => onMove(e.clientX, e.clientY);
  const ts = (e: TouchEvent) => {
    const t = e.touches[0];
    onDown(t.clientX, t.clientY, 0);
  };
  const tm = (e: TouchEvent) => {
    const t = e.touches[0];
    onMove(t.clientX, t.clientY);
  };
  const ctx = (e: Event) => e.preventDefault();

  domEl.addEventListener("mousedown", md);
  domEl.addEventListener("contextmenu", ctx);
  window.addEventListener("mouseup", onUp);
  window.addEventListener("mousemove", mm);
  domEl.addEventListener("touchstart", ts);
  window.addEventListener("touchend", onUp);
  window.addEventListener("touchmove", tm);
  domEl.addEventListener("wheel", onWheel, { passive: false });

  domEl.style.cursor = cursorIdle;

  const getProjection = (): ProjectionKind =>
    camera instanceof THREE.OrthographicCamera ? "ortho" : "persp";

  const setProjection = (kind: ProjectionKind) => {
    if (kind === getProjection()) return;
    const { w, h } = readViewport();
    const aspect = h > 0 ? w / h : 1;
    const near = camera.near;
    const far = camera.far;
    let next: THREE.PerspectiveCamera | THREE.OrthographicCamera;
    if (kind === "persp") {
      next = new THREE.PerspectiveCamera(FOV_DEG, aspect, near, far);
    } else {
      const halfH = refs.dist * HALF_FOV_TAN;
      const halfW = halfH * aspect;
      next = new THREE.OrthographicCamera(-halfW, halfW, halfH, -halfH, near, far);
    }
    camera = next;
    opts.onCameraChanged?.(next);
    updateCamera();
  };

  const animateToView = (view: ViewPreset, durationMs = 400) => {
    const target = VIEW_ANGLES[view];
    const startTheta = refs.theta;
    const startPhi = refs.phi;
    const myToken = ++animToken;
    const startTime = performance.now();
    const tick = () => {
      if (myToken !== animToken) return;
      const elapsed = performance.now() - startTime;
      const t = Math.min(1, elapsed / durationMs);
      const eased = easeInOutCubic(t);
      refs.theta = lerp(startTheta, target.theta, eased);
      refs.phi = lerp(startPhi, target.phi, eased);
      updateCamera();
      if (t < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  };

  const frameAll = (sceneRoot: THREE.Object3D) => {
    const box = new THREE.Box3().setFromObject(sceneRoot);
    if (box.isEmpty()) return;
    const center = new THREE.Vector3();
    const size = new THREE.Vector3();
    box.getCenter(center);
    box.getSize(size);
    const longest = Math.max(size.x, size.y, size.z);
    if (longest <= 0) return;
    // 1.6 × longest matches the perspective camera's visible extent at that
    // distance with a little headroom. Same scalar works for ortho since
    // ortho's frustum is derived from `dist` via `updateCamera`.
    const dist = Math.max(distMin, Math.min(distMax, longest * 1.6));
    refs.target.copy(center);
    refs.dist = dist;
    updateCamera();
  };

  return {
    dispose: () => {
      domEl.removeEventListener("mousedown", md);
      domEl.removeEventListener("contextmenu", ctx);
      window.removeEventListener("mouseup", onUp);
      window.removeEventListener("mousemove", mm);
      domEl.removeEventListener("touchstart", ts);
      window.removeEventListener("touchend", onUp);
      window.removeEventListener("touchmove", tm);
      domEl.removeEventListener("wheel", onWheel);
    },
    updateCamera,
    setCursor: (c: string) => {
      cursorIdle = c;
      if (!mouse.down) domEl.style.cursor = c;
    },
    recenter: (target: THREE.Vector3, dist: number) => {
      refs.target.copy(target);
      refs.dist = Math.max(distMin, Math.min(distMax, dist));
      updateCamera();
    },
    setDistLimits: (min: number, max: number) => {
      distMin = min;
      distMax = max;
      refs.dist = Math.max(distMin, Math.min(distMax, refs.dist));
      updateCamera();
    },
    setPanSpeed: (s: number) => {
      panSpeed = s;
    },
    getCamera: () => camera,
    getProjection,
    setProjection,
    animateToView,
    frameAll,
  };
}
