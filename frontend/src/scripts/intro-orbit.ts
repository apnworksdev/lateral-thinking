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

/* Timeline (ms) — solo entrada; luego interactiva hasta que el usuario sale. */
const LOGO_END = 500;
const LINES_START = 300;
const LINES_END = 1500;
const LINE_STAGGER = 35;
const FOLLOW_START = 1600;

/* Las imágenes siguen al ratón (formación con offsets del layout izquierdo). */
const FOLLOW_LERP = 0.1;
const HOVER_LERP = 0.12;
const HOVER_GROW = 0.25;
const LINE_OPACITY = 0.5;
const SCREEN_MARGIN = 48;

type Item = {
  el: HTMLLIElement;
  line: SVGLineElement;
  /** Offset respecto al centroide de la formación (px), medido al montar. */
  ox: number;
  oy: number;
  w: number;
  h: number;
  order: number;
  hover: number;
  /** Posición actual en coords de escena (centro de la imagen). */
  x: number;
  y: number;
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
    return {
      el,
      line,
      ox: 0,
      oy: 0,
      w: 0,
      h: 0,
      order: index,
      hover: 0,
      x: 0,
      y: 0,
      drawn: 1,
    };
  });

  let nodeX = 0;
  let nodeY = 0;
  let originX = 0;
  let originY = 0;
  /** Centroide de reposo (formación izquierda) en coords de escena. */
  let restCX = 0;
  let restCY = 0;
  /** Centroide actual que persigue al ratón. */
  let followX = 0;
  let followY = 0;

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

    const sceneRect = scene.getBoundingClientRect();
    const nodeRect = node.getBoundingClientRect();
    originX = sceneRect.left;
    originY = sceneRect.top;
    nodeX = nodeRect.left + nodeRect.width / 2 - originX;
    nodeY = nodeRect.top + nodeRect.height / 2 - originY;

    const centers = items.map((item) => {
      const rect = item.el.getBoundingClientRect();
      item.w = item.el.offsetWidth;
      item.h = item.el.offsetHeight;
      return {
        item,
        x: rect.left + rect.width / 2 - originX,
        y: rect.top + rect.height / 2 - originY,
      };
    });

    restCX = centers.reduce((s, c) => s + c.x, 0) / Math.max(1, centers.length);
    restCY = centers.reduce((s, c) => s + c.y, 0) / Math.max(1, centers.length);
    followX = restCX;
    followY = restCY;

    centers.forEach(({ item, x, y }, index) => {
      item.ox = x - restCX;
      item.oy = y - restCY;
      item.x = x;
      item.y = y;
      item.order = index;
    });

    // Stagger por ángulo respecto al nodo (abanico).
    [...items]
      .sort(
        (a, b) =>
          Math.atan2(a.y - nodeY, a.x - nodeX) - Math.atan2(b.y - nodeY, b.x - nodeX),
      )
      .forEach((item, order) => {
        item.order = order;
      });
  };

  let pointerX: number | null = null;
  let pointerY: number | null = null;
  let touchX: number | null = null;
  let touchY: number | null = null;
  let canExit = false;

  const lineDuration = Math.max(
    400,
    LINES_END - LINES_START - (items.length - 1) * LINE_STAGGER,
  );

  const setNode = (opacity: number, scale: number, tx = 0, ty = 0) => {
    node.style.opacity = String(opacity);
    node.style.transform = `translate(-50%, -50%) translate3d(${tx}px, ${ty}px, 0) scale(${scale})`;
  };

  const renderLine = (item: Item, lineP: number, fade: number) => {
    const x = nodeX + (item.x - nodeX) * Math.max(lineP, 0);
    const y = nodeY + (item.y - nodeY) * Math.max(lineP, 0);
    item.line.setAttribute("x1", String(nodeX));
    item.line.setAttribute("y1", String(nodeY));
    item.line.setAttribute("x2", String(x));
    item.line.setAttribute("y2", String(y));
    item.line.style.strokeOpacity = String(LINE_OPACITY * clamp(lineP * 4, 0, 1) * fade);
  };

  const placeItem = (item: Item, scale: number, opacity: number) => {
    // left/top del li es el ancla con translate(-50%,-50%); movemos con transform.
    const restLeft = item.x - item.ox - (item.x - followX);
    // Posición deseada del centro: follow + offset
    const cx = followX + item.ox;
    const cy = followY + item.oy;
    item.x = cx;
    item.y = cy;
    // Convertir a offset respecto al left/top CSS original (centroide rest + ox).
    const homeX = restCX + item.ox;
    const homeY = restCY + item.oy;
    const dx = cx - homeX;
    const dy = cy - homeY;
    item.el.style.transform = `translate3d(${dx}px, ${dy}px, 0) translate(-50%, -50%) scale(${scale})`;
    item.el.style.opacity = String(opacity);
    void restLeft;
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
      const cx = lerp(from.x, nodeX, e);
      const cy = lerp(from.y, nodeY, e);
      const homeX = restCX + item.ox;
      const homeY = restCY + item.oy;
      item.el.style.transform = `translate3d(${cx - homeX}px, ${cy - homeY}px, 0) translate(-50%, -50%) scale(${from.scale * (1 - e)})`;
      item.el.style.opacity = String(from.opacity * (1 - e));
      item.x = cx;
      item.y = cy;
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
    touchX = event.touches[0]?.clientX ?? null;
    touchY = event.touches[0]?.clientY ?? null;
    if (touchX !== null) pointerX = touchX;
    if (touchY !== null) pointerY = touchY;
  };
  const onTouchMove = (event: TouchEvent) => {
    if (state === "exit") return;
    event.preventDefault();
    touchX = event.touches[0]?.clientX ?? touchX;
    touchY = event.touches[0]?.clientY ?? touchY;
    if (touchX !== null) pointerX = touchX;
    if (touchY !== null) pointerY = touchY;
  };
  const onTouchEnd = () => {
    touchX = null;
    touchY = null;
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
        placeItem(item, 1, 1);
        renderLine(item, 1, 1);
      });
      setNode(1, 1);
      canExit = true;
      return;
    }

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("touchstart", onTouchStart, { passive: true });
    window.addEventListener("touchmove", onTouchMove, { passive: false });
    window.addEventListener("touchend", onTouchEnd, { passive: true });
    window.addEventListener("touchcancel", onTouchEnd, { passive: true });
    cleanups.push(() => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("touchstart", onTouchStart);
      window.removeEventListener("touchmove", onTouchMove);
      window.removeEventListener("touchend", onTouchEnd);
      window.removeEventListener("touchcancel", onTouchEnd);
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

      const frames = dt * 60;
      const logoP = easeOutExpo(clamp(t / LOGO_END, 0, 1));
      setNode(logoP, lerp(0.8, 1, logoP));

      /* Tras la entrada: el centroide sigue al ratón (coords de escena). */
      if (t >= FOLLOW_START && pointerX !== null && pointerY !== null) {
        const targetX = clamp(pointerX - originX, SCREEN_MARGIN, scene.clientWidth - SCREEN_MARGIN);
        const targetY = clamp(pointerY - originY, SCREEN_MARGIN, scene.clientHeight - SCREEN_MARGIN);
        const k = 1 - Math.pow(1 - FOLLOW_LERP, frames);
        followX = lerp(followX, targetX, k);
        followY = lerp(followY, targetY, k);
      } else {
        followX = lerp(followX, restCX, 1 - Math.pow(1 - FOLLOW_LERP, frames));
        followY = lerp(followY, restCY, 1 - Math.pow(1 - FOLLOW_LERP, frames));
      }

      const appears: number[] = [];
      items.forEach((item, index) => {
        const local = t - LINES_START - item.order * LINE_STAGGER;
        const lineP = easeOutExpo(clamp(local / lineDuration, 0, 1));
        const appear = clamp((lineP - 0.9) / 0.1, 0, 1);
        appears[index] = appear;

        const homeX = restCX + item.ox;
        const homeY = restCY + item.oy;
        const cx = followX + item.ox;
        const cy = followY + item.oy;
        item.x = cx;
        item.y = cy;
        const pop = lerp(0.85, 1, appear);
        item.el.style.transform = `translate3d(${cx - homeX}px, ${cy - homeY}px, 0) translate(-50%, -50%) scale(${pop})`;
        item.el.style.opacity = String(appear);
        item.drawn = pop;
        renderLine(item, lineP, 1);
      });

      /* Hover grow (ratón fino) */
      let hit = -1;
      if (finePointer && pointerX !== null && pointerY !== null) {
        const px = pointerX - originX;
        const py = pointerY - originY;
        let best = Infinity;
        items.forEach((item, index) => {
          if (appears[index] < 0.5) return;
          const hw = (item.w * item.drawn) / 2;
          const hh = (item.h * item.drawn) / 2;
          const dx = px - item.x;
          const dy = py - item.y;
          if (Math.abs(dx) > hw || Math.abs(dy) > hh) return;
          const d = dx * dx + dy * dy;
          if (d < best) {
            best = d;
            hit = index;
          }
        });
      }

      const hoverK = 1 - Math.pow(1 - HOVER_LERP, frames);
      items.forEach((item, index) => {
        item.hover = lerp(item.hover, index === hit ? 1 : 0, hoverK);
        const scale = item.drawn * (1 + HOVER_GROW * item.hover);
        const homeX = restCX + item.ox;
        const homeY = restCY + item.oy;
        item.el.style.transform = `translate3d(${item.x - homeX}px, ${item.y - homeY}px, 0) translate(-50%, -50%) scale(${scale})`;
        item.el.style.zIndex = index === hit ? "40" : String(3 + index);
        item.drawn = scale;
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
