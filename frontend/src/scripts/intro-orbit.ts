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

const LOGO_END = 500;
const LINES_START = 300;
const LINES_END = 1500;
const LINE_STAGGER = 35;
const FOLLOW_START = 1600;

/** Separación al seguir el ratón (1 = misma que en reposo). */
const SPREAD = 0.85;
/** Giro al mover el ratón (rad/s); parado se queda un orbit suave. */
const DRIFT_SPEED = 0.35;
const DRIFT_IDLE = 0.08; // orbit residual con el ratón quieto
const STILL_AFTER_MS = 180;
/** Radio de influencia del ratón para el grow por zona (px). */
const PROX_RADIUS = 320;
const PROX_LERP = 0.14;
const PROX_GROW = 0.32;
const LINE_OPACITY = 0.5;
const SCREEN_MARGIN = 48;

type Item = {
  el: HTMLLIElement;
  line: SVGLineElement;
  /** Reposo en coords de viewport (centro). */
  restX: number;
  restY: number;
  /** Offset respecto al centroide de reposo. */
  ox: number;
  oy: number;
  /** Posición actual en viewport. */
  curX: number;
  curY: number;
  /** Velocidad de seguimiento (unas rápidas, otras lentas). */
  lag: number;
  /** Fase / ritmo propios en el giro alrededor del cursor. */
  phase: number;
  spin: number;
  w: number;
  h: number;
  order: number;
  /** 0–1 suavizado: cercanía al ratón (grow + z-index continuo). */
  prox: number;
  drawn: number;
};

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

  const plainExit = () => {
    if (state === "exit") return;
    state = "exit";
    markSeen();
    intro.classList.add("is-leaving");
    const timer = window.setTimeout(finish, reduced ? 60 : EXIT_DURATION);
    cleanups.push(() => window.clearTimeout(timer));
  };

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
    return;
  }

  const items: Item[] = lis.map((el, index) => {
    const line = document.createElementNS("http://www.w3.org/2000/svg", "line");
    svg.appendChild(line);
    const n = lis.length || 1;
    return {
      el,
      line,
      restX: 0,
      restY: 0,
      ox: 0,
      oy: 0,
      curX: 0,
      curY: 0,
      // Rango amplio: unas casi pegan al ratón, otras van muy retrasadas.
      lag: 0.03 + (index % 5) * 0.012 + (index % 3) * 0.028,
      phase: (index / n) * Math.PI * 2,
      // Ritmo de órbita distinto por imagen (± alrededor del drift global).
      spin: 0.65 + (index % 4) * 0.22,
      w: 0,
      h: 0,
      order: index,
      prox: 0,
      drawn: 1,
    };
  });

  let nodeVX = 0;
  let nodeVY = 0;
  let canExit = false;
  let pointerX: number | null = null;
  let pointerY: number | null = null;
  let lastPointerX: number | null = null;
  let lastPointerY: number | null = null;
  let stillMs = 0;
  let drift = 0;
  let driftMul = 1;

  const lineDuration = Math.max(
    400,
    LINES_END - LINES_START - (items.length - 1) * LINE_STAGGER,
  );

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

  const measure = () => {
    items.forEach(({ el }) => {
      el.style.transform = "";
      el.style.left = "";
      el.style.top = "";
    });
    node.style.transform = "";
    if (!mobileLayout) fitToScreen();

    const nodeRect = node.getBoundingClientRect();
    nodeVX = nodeRect.left + nodeRect.width / 2;
    nodeVY = nodeRect.top + nodeRect.height / 2;

    items.forEach((item) => {
      const rect = item.el.getBoundingClientRect();
      item.restX = rect.left + rect.width / 2;
      item.restY = rect.top + rect.height / 2;
      item.curX = item.restX;
      item.curY = item.restY;
      item.w = item.el.offsetWidth;
      item.h = item.el.offsetHeight;
    });

    const cx = items.reduce((s, i) => s + i.restX, 0) / items.length;
    const cy = items.reduce((s, i) => s + i.restY, 0) / items.length;
    items.forEach((item) => {
      item.ox = item.restX - cx;
      item.oy = item.restY - cy;
    });

    [...items]
      .sort(
        (a, b) =>
          Math.atan2(a.restY - nodeVY, a.restX - nodeVX) -
          Math.atan2(b.restY - nodeVY, b.restX - nodeVX),
      )
      .forEach((item, order) => {
        item.order = order;
      });
  };

  const setNode = (opacity: number, scale: number, tx = 0, ty = 0) => {
    node.style.opacity = String(opacity);
    node.style.transform = `translate(-50%, -50%) translate3d(${tx}px, ${ty}px, 0) scale(${scale})`;
  };

  const renderLine = (item: Item, lineP: number, fade: number) => {
    const svgRect = svg.getBoundingClientRect();
    const x1 = nodeVX - svgRect.left;
    const y1 = nodeVY - svgRect.top;
    const x2 = nodeVX + (item.curX - nodeVX) * Math.max(lineP, 0) - svgRect.left;
    const y2 = nodeVY + (item.curY - nodeVY) * Math.max(lineP, 0) - svgRect.top;
    item.line.setAttribute("x1", String(x1));
    item.line.setAttribute("y1", String(y1));
    item.line.setAttribute("x2", String(x2));
    item.line.setAttribute("y2", String(y2));
    item.line.style.strokeOpacity = String(LINE_OPACITY * clamp(lineP * 4, 0, 1) * fade);
  };

  const writeItem = (item: Item, scale: number, opacity: number) => {
    const dx = item.curX - item.restX;
    const dy = item.curY - item.restY;
    item.el.style.transform = `translate3d(${dx}px, ${dy}px, 0) translate(-50%, -50%) scale(${scale})`;
    item.el.style.opacity = String(opacity);
    item.drawn = scale;
  };

  let exitStart = 0;
  let exitFrom: Array<{ x: number; y: number; scale: number; opacity: number }> = [];
  let flip: { tx: number; ty: number; scale: number } | null = null;

  const startExit = (time: number) => {
    if (state === "exit") return;
    state = "exit";
    exitStart = time;
    markSeen();
    exitFrom = items.map((item) => ({
      x: item.curX,
      y: item.curY,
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
      item.curX = lerp(from.x, nodeVX, e);
      item.curY = lerp(from.y, nodeVY, e);
      writeItem(item, from.scale * (1 - e), from.opacity * (1 - e));
      renderLine(item, 1, 1 - e);
    });
    if (flip) {
      setNode(t > 0.85 ? 1 - (t - 0.85) / 0.15 : 1, lerp(1, flip.scale, e), flip.tx * e, flip.ty * e);
    } else {
      setNode(1 - clamp((t - 0.3) / 0.7, 0, 1), lerp(1, 0.9, e));
    }
    if (t >= 1) finish();
  };

  const onPointerMove = (event: PointerEvent) => {
    if (event.pointerType === "touch") return;
    pointerX = event.clientX;
    pointerY = event.clientY;
  };
  const onTouchStart = (event: TouchEvent) => {
    const t = event.touches[0];
    if (!t) return;
    pointerX = t.clientX;
    pointerY = t.clientY;
  };
  const onTouchMove = (event: TouchEvent) => {
    if (state === "exit") return;
    event.preventDefault();
    const t = event.touches[0];
    if (!t) return;
    pointerX = t.clientX;
    pointerY = t.clientY;
  };
  const onResize = () => {
    if (state === "wait") return;
    measure();
  };

  window.addEventListener("resize", onResize);
  cleanups.push(() => window.removeEventListener("resize", onResize));

  const run = () => {
    measure();
    state = "run";

    if (reduced) {
      items.forEach((item) => {
        writeItem(item, 1, 1);
        renderLine(item, 1, 1);
      });
      setNode(1, 1);
      canExit = true;
      return;
    }

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("touchstart", onTouchStart, { passive: true });
    window.addEventListener("touchmove", onTouchMove, { passive: false });
    cleanups.push(() => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("touchstart", onTouchStart);
      window.removeEventListener("touchmove", onTouchMove);
    });

    let t0: number | null = null;
    let pendingSkip = false;
    exitRequest = () => {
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
      if (t >= INTRO_READY_MS) canExit = true;
      if (pendingSkip) {
        startExit(time);
        exitFrame(time);
        return;
      }

      const frames = Math.max(0.01, dt * 60);
      const logoP = easeOutExpo(clamp(t / LOGO_END, 0, 1));
      setNode(logoP, lerp(0.8, 1, logoP));

      const follow = t >= FOLLOW_START && pointerX !== null && pointerY !== null;
      const maxX = window.innerWidth - SCREEN_MARGIN;
      const maxY = window.innerHeight - SCREEN_MARGIN;

      if (follow) {
        const moved =
          lastPointerX === null ||
          Math.hypot(pointerX - lastPointerX, pointerY - (lastPointerY ?? pointerY)) > 1.5;
        if (moved) {
          stillMs = 0;
          driftMul = lerp(driftMul, 1, 1 - Math.pow(0.85, frames));
        } else {
          stillMs += dt * 1000;
          // Ratón parado: orbit suave (no congeladas), no el ritmo completo.
          const stillT = clamp((stillMs - STILL_AFTER_MS) / 400, 0, 1);
          const idleMul = DRIFT_IDLE / DRIFT_SPEED;
          driftMul = lerp(driftMul, lerp(1, idleMul, stillT), 1 - Math.pow(0.9, frames));
        }
        lastPointerX = pointerX;
        lastPointerY = pointerY;
        drift += dt * DRIFT_SPEED * driftMul;
      }

      const appears: number[] = [];
      items.forEach((item, index) => {
        const local = t - LINES_START - item.order * LINE_STAGGER;
        const lineP = easeOutExpo(clamp(local / lineDuration, 0, 1));
        const appear = clamp((lineP - 0.9) / 0.1, 0, 1);
        appears[index] = appear;

        let targetX = item.restX;
        let targetY = item.restY;
        if (follow) {
          // Offset rotado: la formación gira despacio → distintas fotos pasan bajo el cursor.
          const ang = drift * item.spin + item.phase;
          const cos = Math.cos(ang);
          const sin = Math.sin(ang);
          const rx = (item.ox * cos - item.oy * sin) * SPREAD;
          const ry = (item.ox * sin + item.oy * cos) * SPREAD;
          targetX = clamp(pointerX + rx, SCREEN_MARGIN, maxX);
          targetY = clamp(pointerY + ry, SCREEN_MARGIN, maxY);
        }
        // Parado: un poco más de lag para seguir el orbit suave sin nerviosismo.
        const settleLag =
          follow && stillMs > STILL_AFTER_MS ? Math.min(0.2, item.lag * 1.5) : item.lag;
        const k = 1 - Math.pow(1 - settleLag, frames);
        item.curX = lerp(item.curX, targetX, k);
        item.curY = lerp(item.curY, targetY, k);

        const pop = lerp(0.85, 1, appear);
        writeItem(item, pop, appear);
        renderLine(item, lineP, 1);
      });

      // Grow por zona: cuanto más cerca del ratón, más grande (varias a la vez).
      // z-index continuo según prox → sin saltos al cruzarse.
      const proxK = 1 - Math.pow(1 - PROX_LERP, frames);
      items.forEach((item, index) => {
        let targetProx = 0;
        if (finePointer && pointerX !== null && pointerY !== null && appears[index] > 0.4) {
          const dx = pointerX - item.curX;
          const dy = pointerY - item.curY;
          const dist = Math.hypot(dx, dy);
          const raw = clamp(1 - dist / PROX_RADIUS, 0, 1);
          // Curva suave: las de la zona del cursor crecen más, sin on/off seco.
          targetProx = raw * raw * (3 - 2 * raw);
        }
        item.prox = lerp(item.prox, targetProx, proxK);
        const scale = item.drawn * (1 + PROX_GROW * item.prox);
        writeItem(item, scale, appears[index]);
        // z continuo por proximidad (+ índice estable): sin saltos al cruzarse; siempre > logo.
        item.el.style.zIndex = String(Math.round(200 + item.prox * 400 + index));
      });
    });

    cleanups.push(unsubscribe);
  };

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
