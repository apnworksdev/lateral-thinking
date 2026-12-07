/** Shared motion helpers + single rAF loop for the site. */

export function lerp(a: number, b: number, t: number) {
  return a + (b - a) * t;
}

export function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

export function easeOutExpo(t: number) {
  return t >= 1 ? 1 : 1 - Math.pow(2, -10 * t);
}

export function easeInOutCubic(t: number) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

export function easeInCubic(t: number) {
  return t * t * t;
}

export function easeOutCubic(t: number) {
  return 1 - Math.pow(1 - t, 3);
}

export function prefersReducedMotion() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export type RafTick = (time: number, dt: number) => void;

const subscribers = new Set<RafTick>();
let rafId = 0;
let lastTime = 0;

function frame(time: number) {
  const dt = lastTime ? Math.min(0.05, (time - lastTime) / 1000) : 0;
  lastTime = time;
  subscribers.forEach((tick) => tick(time, dt));
  if (subscribers.size > 0) {
    rafId = requestAnimationFrame(frame);
  } else {
    rafId = 0;
    lastTime = 0;
  }
}

function ensureLoop() {
  if (rafId || subscribers.size === 0) return;
  lastTime = 0;
  rafId = requestAnimationFrame(frame);
}

/** Subscribe to the shared rAF loop. Returns unsubscribe. */
export function subscribeRaf(tick: RafTick) {
  subscribers.add(tick);
  ensureLoop();
  return () => {
    subscribers.delete(tick);
    if (subscribers.size === 0 && rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
      lastTime = 0;
    }
  };
}
