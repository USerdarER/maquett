// Frame clock — module-level pub/sub of one tick per WebGL render frame.
//
// TopoModel pushes `tick(performance.now())` once per RAF callback. Consumers
// subscribe to that stream — e.g. <StatusBar> reads a 60-frame running fps
// average via the useFrameRate hook below.
//
// A second requestAnimationFrame would measure the *page's* frame budget, not
// the WebGL render rate, so the readout would lie when WebGL hangs. Sharing
// TopoModel's RAF keeps the metric honest.
//
// Module-level (rather than React context) because the app only ever mounts
// one TopoModel and one workspace at a time. Keeps TopoModel free of any
// hook dependency on the consumer side — the call resolves to a no-op until
// at least one subscriber registers, so this stays a non-breaking addition
// today (Step 11 introduces the StatusBar that subscribes).

import { useEffect, useState } from "react";

type FrameSubscriber = (now: number) => void;

const subscribers = new Set<FrameSubscriber>();

export function tickFrameClock(now: number): void {
  for (const s of subscribers) s(now);
}

export function subscribeFrameClock(cb: FrameSubscriber): () => void {
  subscribers.add(cb);
  return () => {
    subscribers.delete(cb);
  };
}

/**
 * Running-average WebGL FPS, computed from the timestamps TopoModel pushes
 * into the frame clock. Stays at the seed value (60) until the buffer holds
 * at least two samples.
 *
 * Only re-renders the consumer when the rounded fps changes, so a steady
 * 60 fps holds the displayed value and avoids 60 React renders/second.
 */
export function useFrameRate(samples = 60): number {
  const [fps, setFps] = useState(60);

  useEffect(() => {
    const buf: number[] = [];
    return subscribeFrameClock((now) => {
      buf.push(now);
      if (buf.length > samples) buf.shift();
      if (buf.length < 2) return;
      const dt = buf[buf.length - 1] - buf[0];
      if (dt <= 0) return;
      const next = Math.round(((buf.length - 1) * 1000) / dt);
      setFps((prev) => (prev === next ? prev : next));
    });
  }, [samples]);

  return fps;
}
