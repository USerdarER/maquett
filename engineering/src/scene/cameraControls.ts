import * as THREE from "three";

export type CameraRefs = {
  theta: number;
  phi: number;
  dist: number;
  target: THREE.Vector3;
};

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
};

export function attachCameraControls(
  domEl: HTMLElement,
  camera: THREE.PerspectiveCamera,
  refs: CameraRefs,
): CameraControlsHandle {
  const updateCamera = () => {
    const { theta, phi, dist, target } = refs;
    camera.position.set(
      target.x + dist * Math.sin(theta) * Math.cos(phi),
      target.y + dist * Math.sin(phi),
      target.z + dist * Math.cos(theta) * Math.cos(phi),
    );
    camera.lookAt(target);
  };

  const mouse = { down: false, x: 0, y: 0, button: 0 };
  let cursorIdle = "grab";
  let distMin = 20;
  let distMax = 180;
  let panSpeed = 0.15;

  const onDown = (ex: number, ey: number, button: number) => {
    mouse.down = true;
    mouse.x = ex;
    mouse.y = ey;
    mouse.button = button;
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
  };
}
