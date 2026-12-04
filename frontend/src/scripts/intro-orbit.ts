import {
  clamp,
  easeInOutCubic,
  easeOutExpo,
  lerp,
  prefersReducedMotion,
  subscribeRaf,
} from "../lib/motion";

/** Mínimo de entrada (ms) antes de permitir salir con clic. Sin auto-corte. */
export const INTRO_READY_MS = 2000;
const EXIT_DURATION = 900;

/* Timeline (ms) — solo entrada; luego queda interactiva hasta que el usuario sale. */
const LOGO_END = 500;
const LINES_START = 300;
const LINES_END = 1500;
const LINE_STAGGER = 35;
const ORBIT_START = 1600;

/* Orbit */
const FRICTION = 0.94; // per 60fps frame
const AMBIENT_SPEED = 0.05; // rad/s
const IDLE_MS = 1400;
const WHEEL_IMPULSE = 0.004;
const TOUCH_IMPULSE = 0.03;
const MAX_VEL = 6;
/** Inclinación base del plano (rad). El ratón suma ±MOUSE_TILT. */
const TILT_BASE = 0;
const MOUSE_TILT = (4 * Math.PI) / 180; // ±4°
const MOUSE_SPIN = 0.004; // rad/frame en los bordes (como Mutant)
const MOUSE_LERP = 0.05;

/* Depth + hover */
const SCALE_MIN = 0.6;
const SCALE_MAX = 1.15;
const OPACITY_MIN = 0.25;
const HOVER_LERP = 0.12;
const HOVER_GROW = 0.25;

const LINE_OPACITY = 0.5;
const SCREEN_MARGIN = 48;

type Item = {
  el: HTMLLIElement;
  line: SVGLineElement;
  /** Rest offset from node center (px). */
  dx: number;
  dy: number;
  /** Rest depth (px). */
  z0: number;
  w: number;
  h: number;
  /** Order by angle around the node (line stagger). */
  order: number;
  hover: number;
  /** Cached last frame values (used as exit origin). */
  x: number;
  y: number;
  scale: number;
  opacity: number;
  /** Last scale written to the DOM (hover + pop included). */
  drawn: number;
};

const frac = (n: number) => n - Math.floor(n);
const depthScale = (d: number) => lerp(SCALE_MIN, SCALE_MAX, (d + 1) / 2);
const depthOpacity = (d: number) => lerp(OPACITY_MIN, 1, (d + 1) / 2);

export function initIntro(intro: HTMLElement) {
  const root = document.documentElement;
  const scene = intro.querySelector<HTMLElement>("[data-us-scene]");
  const svg = intro.querySelector<SVGSVGElement>(".us__lines");
  const node = intro.querySelector<HTMLElement>("[data-us-node]");
  const lis = [...intro.querySelectorAll<HTMLLIElement>(".us__gallery li")];

  const reduced = prefersReducedMotion();
  const finePointer = window.matchMedia("(hover: hover) and (pointer: fine)").matches;
  const mobileLayout = window.matchMedia("(max-width: 1023px)").matches;

  let state: "wait" | "run" | "exit" = "wait";
  let done = false;
  const cleanups: Array<() => void> = [];

  const markSeen = () => {
    document.cookie = "lt-intro=1; Max-Age=604800; Path=/; SameSite=Lax";
  };

  const finish = () => {
    if (done) return;
    done = true;
    cleanups.splice(0).forEach((fn) => fn());
    const home = document.querySelector<HTMLElement>(".home");
    if (home) {
      home.style.clipPath = "";
      home.style.transition = "";
    }
    root.classList.remove("intro-open");
    intro.remove();
  };

  /** Static fade out (reduced motion, skip before ready, missing scene). */
  const plainExit = () => {
    if (state === "exit") return;
    state = "exit";
    markSeen();
    intro.classList.add("is-leaving");
    const timer = window.setTimeout(finish, reduced ? 60 : EXIT_DURATION);
    cleanups.push(() => window.clearTimeout(timer));
  };

  /* Skip: click / Enter / Space at any time. */
  let exitRequest: () => void = plainExit;
  const onClick = (event: MouseEvent) => {
    const target = event.target;
    if (target instanceof Element && target.closest("a")) return;
    exitRequest();
  };
  const onKey = (event: KeyboardEvent) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      exitRequest();
    }
  };
  intro.addEventListener("click", onClick);
  window.addEventListener("keydown", onKey);
  cleanups.push(() => {
    intro.removeEventListener("click", onClick);
    window.removeEventListener("keydown", onKey);
  });

  if (!scene || !svg || !node || lis.length === 0) {
    // Sin escena: no cortar solo; espera clic/tecla (plainExit ya está enlazado).
    return;
  }

  const items: Item[] = lis.map((el, index) => {
    const line = document.createElementNS("http://www.w3.org/2000/svg", "line");
    svg.appendChild(line);
    return {
      el,
      line,
      dx: 0,
      dy: 0,
      z0: 0,
      w: 0,
      h: 0,
      order: index,
      hover: 0,
      x: 0,
      y: 0,
      scale: 1,
      opacity: 0,
      drawn: 1,
    };
  });

  /* Measured geometry (scene coordinates) */
  let nodeX = 0;
  let nodeY = 0;
  let originX = 0;
  let originY = 0;
  let radius = 1;

  const fitToScreen = () => {
    items.forEach(({ el }) => {
      const box = el.getBoundingClientRect();
      if (box.height < 2) return;
      let shift = 0;
      if (box.top < SCREEN_MARGIN) shift = SCREEN_MARGIN - box.top;
      const overflow = box.bottom + shift - (window.innerHeight - SCREEN_MARGIN);
      if (overflow > 1) shift -= overflow;
      if (Math.abs(shift) > 1) {
        el.style.top = `${parseFloat(getComputedStyle(el).top) + shift}px`;
      }
    });
  };

  /** Measure rest layout (φ=0). Resets inline transforms first. */
  const measure = () => {
    items.forEach(({ el }) => {
      el.style.transform = "";
      el.style.top = "";
    });
    node.style.transform = "";
    if (!mobileLayout) fitToScreen();

    const sceneRect = scene.getBoundingClientRect();
    const nodeRect = node.getBoundingClientRect();
    originX = sceneRect.left;
    originY = sceneRect.top;
    nodeX = nodeRect.left + nodeRect.width / 2 - originX;
    nodeY = nodeRect.top + nodeRect.height / 2 - originY;

    // Center of each (translate(-50%,-50%)) box is its CSS anchor point.
    items.forEach((item) => {
      const rect = item.el.getBoundingClientRect();
      item.dx = rect.left + rect.width / 2 - originX - nodeX;
      item.dy = rect.top + rect.height / 2 - originY - nodeY;
      item.w = item.el.offsetWidth;
      item.h = item.el.offsetHeight;
    });

    const maxDx = Math.max(160, ...items.map((item) => Math.abs(item.dx)));
    const amp = maxDx * 0.6;
    items.forEach((item, index) => {
      item.z0 = (frac((index + 1) * 0.618034) - 0.5) * 2 * amp;
    });
    radius = Math.max(1, ...items.map((item) => Math.hypot(item.dx, item.z0)));

    [...items]
      .sort((a, b) => Math.atan2(a.dy, a.dx) - Math.atan2(b.dy, b.dx))
      .forEach((item, order) => {
        item.order = order;
      });
  };

  /* Input state */
  let phi = 0;
  let vel = 0;
  let ambient = 0;
  let lastInput = 0;
  let pointerX: number | null = null;
  let pointerY: number | null = null;
  let mouseSpin = 0;
  let mouseTilt = 0;
  let touchY: number | null = null;
  let clock = 0;
  let canExit = false;

  const addVel = (amount: number) => {
    vel = clamp(vel + amount, -MAX_VEL, MAX_VEL);
    lastInput = clock;
  };

  const lineDuration = Math.max(400, LINES_END - LINES_START - (items.length - 1) * LINE_STAGGER);

  const setNode = (opacity: number, scale: number, tx = 0, ty = 0) => {
    node.style.opacity = String(opacity);
    node.style.transform = `translate(-50%, -50%) translate3d(${tx}px, ${ty}px, 0) scale(${scale})`;
  };

  /** Draws one line. `lineP` = line growth 0–1, `fade` = exit fade multiplier. */
  const render = (item: Item, lineP: number, fade: number) => {
    const x = nodeX + item.x * Math.max(lineP, 0);
    const y = nodeY + item.y * Math.max(lineP, 0);
    item.line.setAttribute("x1", String(nodeX));
    item.line.setAttribute("y1", String(nodeY));
    item.line.setAttribute("x2", String(x));
    item.line.setAttribute("y2", String(y));
    item.line.style.strokeOpacity = String(LINE_OPACITY * clamp(lineP * 4, 0, 1) * fade);
  };

  /** Project every item for rotation phi (billboards: translate + scale only). */
  const project = (item: Item, tilt = TILT_BASE) => {
    const cos = Math.cos(phi);
    const sin = Math.sin(phi);
    const x = item.dx * cos + item.z0 * sin;
    const z = -item.dx * sin + item.z0 * cos;
    const y = item.dy * Math.cos(tilt) - z * Math.sin(tilt);
    const d = clamp(z / radius, -1, 1);
    const d0 = clamp(item.z0 / radius, -1, 1);
    const scale = clamp(depthScale(d) / depthScale(d0), SCALE_MIN, SCALE_MAX);
    const opacity = clamp(depthOpacity(d) / depthOpacity(d0), OPACITY_MIN, 1);
    item.x = x;
    item.y = y;
    item.scale = scale;
    item.opacity = opacity;
    item.el.style.zIndex = String(3 + Math.round(((d + 1) / 2) * 20));
  };

  const place = (item: Item, scale: number, opacity: number) => {
    const ox = item.x - item.dx;
    const oy = item.y - item.dy;
    item.el.style.transform = `translate3d(${ox}px, ${oy}px, 0) translate(-50%, -50%) scale(${scale})`;
    item.el.style.opacity = String(opacity);
  };

  /* Exit (gather → fade, FLIP logo, circle reveal) */
  let exitStart = 0;
  let exitFrom: Array<{ x: number; y: number; scale: number; opacity: number }> = [];
  let flip: { tx: number; ty: number; scale: number } | null = null;

  const startExit = (time: number) => {
    if (state === "exit") return;
    state = "exit";
    exitStart = time;
    markSeen();
    exitFrom = items.map((item) => ({
      x: item.x,
      y: item.y,
      scale: item.drawn,
      opacity: Number(item.el.style.opacity) || 0,
    }));

    const nodeRect = node.getBoundingClientRect();
    const cx = nodeRect.left + nodeRect.width / 2;
    const cy = nodeRect.top + nodeRect.height / 2;

    const target = document.querySelector<HTMLElement>("[data-home-logo]");
    if (target) {
      const rect = target.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        flip = {
          tx: rect.left + rect.width / 2 - cx,
          ty: rect.top + rect.height / 2 - cy,
          scale: clamp(rect.width / nodeRect.width, 0.05, 4),
        };
      }
    }

    const home = document.querySelector<HTMLElement>(".home");
    if (home) {
      const r = Math.hypot(Math.max(cx, window.innerWidth - cx), Math.max(cy, window.innerHeight - cy));
      home.style.transition = "";
      home.style.clipPath = `circle(0px at ${cx}px ${cy}px)`;
      void home.offsetWidth;
      home.style.transition = `clip-path ${EXIT_DURATION}ms var(--ease-inout)`;
      home.style.clipPath = `circle(${r}px at ${cx}px ${cy}px)`;
      intro.classList.add("is-revealing");
    }
    intro.classList.add("is-leaving");
  };

  const exitFrame = (time: number) => {
    const t = clamp((time - exitStart) / EXIT_DURATION, 0, 1);
    const e = easeInOutCubic(t);
    items.forEach((item, index) => {
      const from = exitFrom[index];
      item.x = lerp(from.x, 0, e);
      item.y = lerp(from.y, 0, e);
      place(item, from.scale * (1 - e), from.opacity * (1 - e));
      render(item, 1, 1 - e);
    });
    if (flip) {
      setNode(t > 0.85 ? 1 - (t - 0.85) / 0.15 : 1, lerp(1, flip.scale, e), flip.tx * e, flip.ty * e);
    } else {
      setNode(1 - clamp((t - 0.3) / 0.7, 0, 1), lerp(1, 0.9, e));
    }
    if (t >= 1) finish();
  };

  /* Input listeners (only while the intro is active) */
  const onWheel = (event: WheelEvent) => {
    if (state === "exit") return;
    event.preventDefault();
    addVel((event.deltaY + event.deltaX) * WHEEL_IMPULSE);
  };
  const onTouchStart = (event: TouchEvent) => {
    touchY = event.touches[0]?.clientY ?? null;
  };
  const onTouchMove = (event: TouchEvent) => {
    if (state === "exit") return;
    event.preventDefault();
    const y = event.touches[0]?.clientY;
    if (y === undefined || touchY === null) return;
    addVel(-(y - touchY) * TOUCH_IMPULSE);
    touchY = y;
  };
  const onTouchEnd = () => {
    touchY = null;
  };
  const onPointerMove = (event: PointerEvent) => {
    if (event.pointerType !== "mouse") return;
    pointerX = event.clientX;
    pointerY = event.clientY;
  };
  const onResize = () => {
    if (state === "wait") return;
    measure();
    if (reduced) staticFrame();
  };

  const staticFrame = () => {
    items.forEach((item) => {
      project(item);
      place(item, 1, 1);
      render(item, 1, 1);
    });
    setNode(1, 1);
  };

  window.addEventListener("resize", onResize);
  cleanups.push(() => window.removeEventListener("resize", onResize));

  const run = () => {
    measure();
    state = "run";

    if (reduced) {
      // Estática: sin giro; el usuario sale con clic/tecla.
      staticFrame();
      canExit = true;
      return;
    }

    window.addEventListener("wheel", onWheel, { passive: false });
    window.addEventListener("touchstart", onTouchStart, { passive: true });
    window.addEventListener("touchmove", onTouchMove, { passive: false });
    window.addEventListener("touchend", onTouchEnd, { passive: true });
    window.addEventListener("touchcancel", onTouchEnd, { passive: true });
    if (finePointer) window.addEventListener("pointermove", onPointerMove);
    cleanups.push(() => {
      window.removeEventListener("wheel", onWheel);
      window.removeEventListener("touchstart", onTouchStart);
      window.removeEventListener("touchmove", onTouchMove);
      window.removeEventListener("touchend", onTouchEnd);
      window.removeEventListener("touchcancel", onTouchEnd);
      window.removeEventListener("pointermove", onPointerMove);
    });

    let t0: number | null = null;
    let pendingSkip = false;
    exitRequest = () => {
      // Solo tras la entrada: evita cortar a medias las líneas/imágenes.
      if (canExit) pendingSkip = true;
    };

    const unsubscribe = subscribeRaf((time, dt) => {
      if (done) return;
      if (t0 === null) t0 = time;
      if (state === "exit") {
        exitFrame(time);
        return;
      }

      const t = time - t0;
      clock = t;
      if (t >= INTRO_READY_MS) canExit = true;
      if (pendingSkip) {
        startExit(time);
        exitFrame(time);
        return;
      }

      /* Logo: 0–0.5s fade + scale */
      const logoP = easeOutExpo(clamp(t / LOGO_END, 0, 1));
      setNode(logoP, lerp(0.8, 1, logoP));

      const frames = dt * 60;
      const orbitLive = t >= ORBIT_START;

      /* Ratón: X gira (lerp), Y inclina el plano — respuesta orgánica, no 1:1. */
      let spinTarget = 0;
      let tiltTarget = 0;
      if (finePointer && orbitLive && pointerX !== null && pointerY !== null) {
        const nx = (pointerX / window.innerWidth) * 2 - 1;
        const ny = (pointerY / window.innerHeight) * 2 - 1;
        spinTarget = nx * MOUSE_SPIN * 60; // ~rad/s at edge
        tiltTarget = -ny * MOUSE_TILT;
      }
      const mouseK = 1 - Math.pow(1 - MOUSE_LERP, frames);
      mouseSpin = lerp(mouseSpin, spinTarget, mouseK);
      mouseTilt = lerp(mouseTilt, tiltTarget, mouseK);
      if (Math.abs(spinTarget) > 0.02) lastInput = t;

      vel *= Math.pow(FRICTION, frames);
      const hovering = finePointer && items.some((item) => item.hover > 0.01);
      const ambientTarget =
        orbitLive && t - lastInput > IDLE_MS && Math.abs(mouseSpin) < 0.02 ? 1 : 0;
      ambient = lerp(ambient, ambientTarget, 1 - Math.pow(0.95, frames));
      const ambientVel = AMBIENT_SPEED * ambient * (hovering ? 0.3 : 1);
      phi += (vel + mouseSpin + ambientVel) * dt;
      const tilt = TILT_BASE + mouseTilt;

      /* Project + staged reveal */
      const appears: number[] = [];
      items.forEach((item, index) => {
        project(item, tilt);
        const local = t - LINES_START - item.order * LINE_STAGGER;
        const lineP = easeOutExpo(clamp(local / lineDuration, 0, 1));
        const appear = clamp((lineP - 0.9) / 0.1, 0, 1);
        appears[index] = appear;
        render(item, lineP, 1);
      });

      /* Hover: distance test in rAF (fine pointer only) */
      let hit = -1;
      if (finePointer && pointerX !== null && pointerY !== null) {
        const px = pointerX - originX - nodeX;
        const py = pointerY - originY - nodeY;
        let bestZ = -Infinity;
        items.forEach((item, index) => {
          if (appears[index] < 0.5) return;
          if (item.opacity < 0.4) return;
          const hw = (item.w * item.scale) / 2;
          const hh = (item.h * item.scale) / 2;
          if (Math.abs(px - item.x) > hw || Math.abs(py - item.y) > hh) return;
          const z = Number(item.el.style.zIndex);
          if (z > bestZ) {
            bestZ = z;
            hit = index;
          }
        });
      }

      const hoverK = 1 - Math.pow(1 - HOVER_LERP, frames);
      items.forEach((item, index) => {
        item.hover = lerp(item.hover, index === hit ? 1 : 0, hoverK);
        if (index === hit) item.el.style.zIndex = "40";
        const pop = lerp(0.85, 1, appears[index]);
        const scale = item.scale * pop * (1 + HOVER_GROW * item.hover);
        item.drawn = scale;
        place(item, scale, appears[index] * item.opacity);
      });
    });

    cleanups.push(unsubscribe);
  };

  /* Wait for images (capped) so rest geometry is measured at final size. */
  const pending = [...intro.querySelectorAll<HTMLImageElement>(".us__gallery img")]
    .filter((img) => !img.complete)
    .map(
      (img) =>
        new Promise<void>((resolve) => {
          img.addEventListener("load", () => resolve(), { once: true });
          img.addEventListener("error", () => resolve(), { once: true });
        }),
    );
  const cap = new Promise<void>((resolve) => window.setTimeout(resolve, 1200));
  Promise.race([Promise.all(pending), cap]).then(() => {
    if (done || state === "exit") return;
    run();
  });
}
