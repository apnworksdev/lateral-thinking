import {
  clamp,
  easeInCubic,
  easeOutCubic,
  easeOutExpo,
  lerp,
  prefersReducedMotion,
  subscribeRaf,
} from "../lib/motion";

/** Timeline total ≤ 8s hasta logo en Home. */
const ENTRY_MS = 1200;
const GALLERY_MS = 3000;
const ABSORB_MS = 900;
const GHOST_MS = 1200;
const WORDMARK_MS = 600;
const RISE_MS = 1000;
const ABSORB_STAGGER = 25;
const SWALLOW_MS = 300;
const SKIP_FADE_MS = 200;

/** Entrada lista para skip → absorción (tras líneas/imágenes). */
export const INTRO_READY_MS = ENTRY_MS;

const LOGO_END = 400;
const LINES_START = 200;
const LINES_END = 1100;
const LINE_STAGGER = 28;
const ORBIT_START = ENTRY_MS;

const FRICTION = 0.94;
const AMBIENT_SPEED = 0.12;
const IDLE_MS = 1400;
const WHEEL_IMPULSE = 0.002;
const TOUCH_IMPULSE = 0.015;
const MAX_VEL = 3;

if (import.meta.env.DEV) {
  const total = ENTRY_MS + GALLERY_MS + ABSORB_MS + GHOST_MS + WORDMARK_MS + RISE_MS;
  if (total > 8000) {
    console.warn(`[intro] timeline ${total}ms exceeds 8000ms budget`);
  }
}
const TILT_BASE = 0;
const MOUSE_TILT = (4 * Math.PI) / 180;

const SPREAD = 0.85;
const STILL_AFTER_MS = 180;

const SCALE_MIN = 0.6;
const SCALE_MAX = 1.15;
const OPACITY_MIN = 0.25;
const HOVER_LERP = 0.12;
const HOVER_GROW = 0.25;
const PROX_RADIUS = 320;
const PROX_LERP = 0.14;
const PROX_GROW = 0.32;

const LINE_OPACITY = 0.5;
const SCREEN_MARGIN = 48;
const EYE_Z = 13;

const WORDMARK_SRC = "/intro/lateral-logo/wordmark.png";
const SPRITE_SRC = "/intro/lateral-logo/ghost-body-sprite.png";

type Phase = "enter" | "gallery" | "absorb" | "ghost" | "wordmark" | "home" | "done";

type Item = {
  el: HTMLLIElement;
  line: SVGLineElement;
  dx: number;
  dy: number;
  z0: number;
  w: number;
  h: number;
  order: number;
  lag: number;
  hover: number;
  prox: number;
  x: number;
  y: number;
  scale: number;
  opacity: number;
  curX: number;
  curY: number;
  drawn: number;
};

const frac = (n: number) => n - Math.floor(n);
const depthScale = (d: number) => lerp(SCALE_MIN, SCALE_MAX, (d + 1) / 2);
const depthOpacity = (d: number) => lerp(OPACITY_MIN, 1, (d + 1) / 2);

function preload(src: string) {
  return new Promise<void>((resolve) => {
    const img = new Image();
    const done = () => resolve();
    img.onload = () => {
      if (img.decode) img.decode().then(done).catch(done);
      else done();
    };
    img.onerror = done;
    img.src = src;
  });
}

export function initIntro(intro: HTMLElement) {
  const root = document.documentElement;
  const scene = intro.querySelector<HTMLElement>("[data-us-scene]");
  const svg = intro.querySelector<SVGSVGElement>(".us__lines");
  const logo = intro.querySelector<HTMLElement>("[data-lt-logo]");
  const eyeBig =
    intro.querySelector<HTMLElement>("[data-eye-big]") ||
    intro.querySelector<HTMLElement>("[data-us-node]");
  const gallery = intro.querySelector<HTMLElement>(".us__gallery");
  const lis = [...intro.querySelectorAll<HTMLLIElement>(".us__gallery li")];

  const reduced = prefersReducedMotion();
  const finePointer = window.matchMedia("(hover: hover) and (pointer: fine)").matches;
  const mobileLayout = window.matchMedia("(max-width: 1023px)").matches;

  let phase: Phase = "enter";
  let done = false;
  const cleanups: Array<() => void> = [];
  let unsubRaf: (() => void) | null = null;

  const markSeen = () => {
    document.cookie = "lt-intro=1; Max-Age=604800; Path=/; SameSite=Lax";
  };

  const onVis = () => {
    root.classList.toggle("lt-ghost-paused", document.hidden);
  };
  document.addEventListener("visibilitychange", onVis);
  cleanups.push(() => document.removeEventListener("visibilitychange", onVis));

  const finish = () => {
    if (done) return;
    done = true;
    phase = "done";
    unsubRaf?.();
    unsubRaf = null;
    cleanups.splice(0).forEach((fn) => fn());
    root.classList.remove("intro-open");
    intro.remove();
  };

  if (!scene || !svg || !logo || !eyeBig || !gallery || lis.length === 0) {
    markSeen();
    finish();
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
      lag: 0.03 + (index % 5) * 0.012 + (index % 3) * 0.028,
      hover: 0,
      prox: 0,
      x: 0,
      y: 0,
      scale: 1,
      opacity: 0,
      curX: 0,
      curY: 0,
      drawn: 1,
    };
  });

  let nodeX = 0;
  let nodeY = 0;
  let originX = 0;
  let originY = 0;
  let eyeVX = 0;
  let eyeVY = 0;
  let radius = 1;

  let phi = 0;
  let vel = 0;
  let ambient = 0;
  let lastInput = 0;
  let pointerX: number | null = null;
  let pointerY: number | null = null;
  let lastPointerX: number | null = null;
  let lastPointerY: number | null = null;
  let stillMs = 0;
  let mouseTilt = 0;
  let touchY: number | null = null;
  let clock = 0;
  let galleryArmed = false;
  let phaseT0 = 0;
  let absorbOrder: number[] = [];
  let absorbFrom: Array<{ x: number; y: number; scale: number; opacity: number }> = [];
  let flipFrom: DOMRect | null = null;
  let flipTo: DOMRect | null = null;
  let homeTextSent = false;
  let skipToAbsorb = false;
  let skipToHome = false;

  const lineDuration = Math.max(400, LINES_END - LINES_START - (items.length - 1) * LINE_STAGGER);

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

  const measureEye = () => {
    const rect = eyeBig.getBoundingClientRect();
    eyeVX = rect.left + rect.width / 2;
    eyeVY = rect.top + rect.height / 2;
  };

  const measure = () => {
    items.forEach(({ el }) => {
      el.style.transform = "";
      el.style.top = "";
    });
    logo.style.transform = "";
    if (!mobileLayout) fitToScreen();

    const sceneRect = scene.getBoundingClientRect();
    originX = sceneRect.left;
    originY = sceneRect.top;
    measureEye();
    nodeX = eyeVX - originX;
    nodeY = eyeVY - originY;

    items.forEach((item) => {
      const rect = item.el.getBoundingClientRect();
      item.dx = rect.left + rect.width / 2 - eyeVX;
      item.dy = rect.top + rect.height / 2 - eyeVY;
      item.w = item.el.offsetWidth;
      item.h = item.el.offsetHeight;
      item.curX = rect.left + rect.width / 2;
      item.curY = rect.top + rect.height / 2;
    });

    // Limitar radio horizontal para que ninguna imagen salga del viewport (margen 24 + menú).
    const menu = document.querySelector(".menu");
    const menuW = menu instanceof HTMLElement ? menu.getBoundingClientRect().width : 96;
    const maxRight = window.innerWidth - menuW - 24;
    const maxLeft = 24;
    const halfSpan = Math.max(40, Math.min(eyeVX - maxLeft, maxRight - eyeVX));
    const maxAbsDx = Math.max(1, ...items.map((item) => Math.abs(item.dx) + item.w / 2));
    const fit = Math.min(1, halfSpan / maxAbsDx);
    if (fit < 1) {
      items.forEach((item) => {
        item.dx *= fit;
      });
    }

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

  const addVel = (amount: number) => {
    if (phase !== "gallery" && phase !== "enter") return;
    vel = clamp(vel + amount, -MAX_VEL, MAX_VEL);
    lastInput = clock;
  };

  const eyesEl = intro.querySelector<HTMLElement>(".ghost-eyes");

  const setLogo = (opacity: number, scale: number) => {
    logo.style.opacity = String(opacity);
    logo.style.transform = `scale(${scale})`;
  };

  /** Trago solo en los ojos (no escala todo el logo). */
  const setEyesSwallow = (scale: number) => {
    if (!eyesEl) return;
    eyesEl.style.transform = `scale(${scale})`;
  };

  const renderLine = (item: Item, lineP: number, fade: number) => {
    const svgRect = svg.getBoundingClientRect();
    const x1 = eyeVX - svgRect.left;
    const y1 = eyeVY - svgRect.top;
    const x2 = item.curX - svgRect.left;
    const y2 = item.curY - svgRect.top;
    item.line.setAttribute("x1", String(x1));
    item.line.setAttribute("y1", String(y1));
    item.line.setAttribute("x2", String(x1 + (x2 - x1) * Math.max(lineP, 0)));
    item.line.setAttribute("y2", String(y1 + (y2 - y1) * Math.max(lineP, 0)));
    item.line.style.strokeOpacity = String(LINE_OPACITY * clamp(lineP * 4, 0, 1) * fade);
  };

  const project = (item: Item, tilt = TILT_BASE) => {
    const cos = Math.cos(phi);
    const sin = Math.sin(phi);
    const x = item.dx * cos + item.z0 * sin;
    const z = -item.dx * sin + item.z0 * cos;
    const y = item.dy * Math.cos(tilt) - z * Math.sin(tilt);
    const d = clamp(z / radius, -1, 1);
    const d0 = clamp(item.z0 / radius, -1, 1);
    item.x = x;
    item.y = y;
    item.scale = clamp(depthScale(d) / depthScale(d0), SCALE_MIN, SCALE_MAX);
    item.opacity = clamp(depthOpacity(d) / depthOpacity(d0), OPACITY_MIN, 1);
    const depthZ = Math.round(((d + 1) / 2) * 20);
    // Detrás del ojo si z negativo; delante si positivo.
    item.el.style.zIndex = String(d < 0 ? Math.max(1, depthZ) : EYE_Z + 1 + depthZ);
  };

  const writeItem = (item: Item, scale: number, opacity: number) => {
    const restX = eyeVX + item.dx;
    const restY = eyeVY + item.dy;
    const ox = item.curX - restX;
    const oy = item.curY - restY;
    item.el.style.transform = `translate3d(${ox}px, ${oy}px, 0) translate(-50%, -50%) scale(${scale})`;
    item.el.style.opacity = String(opacity);
    item.drawn = scale;
  };

  const onWheel = (event: WheelEvent) => {
    if (phase !== "gallery" && phase !== "enter") return;
    event.preventDefault();
    addVel((event.deltaY + event.deltaX) * WHEEL_IMPULSE);
  };
  const onTouchStart = (event: TouchEvent) => {
    const t = event.touches[0];
    if (!t) return;
    touchY = t.clientY;
    pointerX = t.clientX;
    pointerY = t.clientY;
  };
  const onTouchMove = (event: TouchEvent) => {
    if (phase !== "gallery" && phase !== "enter") return;
    event.preventDefault();
    const t = event.touches[0];
    if (!t) return;
    pointerX = t.clientX;
    pointerY = t.clientY;
    if (touchY !== null) addVel(-(t.clientY - touchY) * TOUCH_IMPULSE);
    touchY = t.clientY;
  };
  const onTouchEnd = () => {
    touchY = null;
  };
  const onPointerMove = (event: PointerEvent) => {
    if (event.pointerType === "touch") return;
    pointerX = event.clientX;
    pointerY = event.clientY;
  };

  const beginAbsorb = (time: number) => {
    if (phase === "absorb" || phase === "ghost" || phase === "wordmark" || phase === "home") return;
    phase = "absorb";
    phaseT0 = time;
    vel = 0;
    ambient = 0;
    measureEye();
    absorbFrom = items.map((item) => ({
      x: item.curX,
      y: item.curY,
      scale: item.drawn,
      opacity: Number(item.el.style.opacity) || 0,
    }));
    absorbOrder = items
      .map((item, index) => ({
        index,
        dist: Math.hypot(item.curX - eyeVX, item.curY - eyeVY),
      }))
      .sort((a, b) => a.dist - b.dist)
      .map((entry) => entry.index);
    items.forEach((item) => {
      item.el.style.zIndex = String(EYE_Z - 1);
    });
  };

  const clearGallery = () => {
    gallery.remove();
    svg.remove();
    items.length = 0;
  };

  const beginGhost = (time: number) => {
    phase = "ghost";
    phaseT0 = time;
    clearGallery();
    logo.classList.add("is-ghost", "is-ghost-enter");
    logo.classList.remove("lt-logo--still");
  };

  const beginWordmark = (time: number) => {
    phase = "wordmark";
    phaseT0 = time;
    logo.classList.add("is-wordmark", "is-wordmark-enter");
    // Fantasma ya centrado vía CSS; el wordmark sale a la izquierda sin desplazar el ancla.
  };

  const beginHome = (time: number) => {
    phase = "home";
    phaseT0 = time;
    markSeen();
    logo.classList.add("is-ghost", "is-wordmark", "lt-logo--complete");
    logo.classList.remove("lt-logo--still", "is-ghost-enter", "is-wordmark-enter");
    logo.style.opacity = "1";
    logo.style.clipPath = "";
    measureEye();
    flipFrom = logo.getBoundingClientRect();
    const slot = document.querySelector<HTMLElement>("[data-home-logo]");
    flipTo = slot?.getBoundingClientRect() ?? null;

    // Sacar el logo del overlay para que el fade de la intro no lo oculte.
    logo.classList.remove("lt-logo--intro");
    logo.style.position = "fixed";
    logo.style.left = `${flipFrom.left}px`;
    logo.style.top = `${flipFrom.top}px`;
    logo.style.width = `${flipFrom.width}px`;
    logo.style.height = `${flipFrom.height}px`;
    logo.style.transform = "";
    logo.style.zIndex = "40";
    document.body.appendChild(logo);

    intro.style.transition = `opacity ${RISE_MS}ms var(--ease-inout)`;
    intro.style.background = "transparent";
    intro.style.opacity = "1";
    requestAnimationFrame(() => {
      intro.style.opacity = "0";
    });
    homeTextSent = false;
  };

  const settleLogoInHome = () => {
    const slot = document.querySelector<HTMLElement>("[data-home-logo]");
    if (slot) {
      logo.classList.add("lt-logo--complete");
      logo.classList.remove("lt-logo--intro", "lt-logo--still");
      logo.style.cssText = "";
      slot.replaceChildren(logo);
    }
    finish();
  };

  const onSkip = () => {
    if (phase === "enter" || phase === "gallery") {
      skipToAbsorb = true;
      return;
    }
    if (phase === "absorb" || phase === "ghost" || phase === "wordmark") {
      skipToHome = true;
    }
  };

  intro.addEventListener("click", (event) => {
    if (event.target instanceof Element && event.target.closest("a")) return;
    onSkip();
  });
  const onKey = (event: KeyboardEvent) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onSkip();
    }
  };
  window.addEventListener("keydown", onKey);
  cleanups.push(() => {
    window.removeEventListener("keydown", onKey);
  });

  const reducedPath = async () => {
    measure();
    items.forEach((item) => {
      project(item);
      item.curX = eyeVX + item.x;
      item.curY = eyeVY + item.y;
      writeItem(item, 1, 1);
      renderLine(item, 1, 1);
    });
    setLogo(1, 1);
    await new Promise((r) => setTimeout(r, 1000));
    clearGallery();
    logo.classList.add("lt-logo--complete", "lt-logo--still");
    setLogo(1, 1);
    await new Promise((r) => setTimeout(r, 300));
    markSeen();
    settleLogoInHome();
  };

  const run = () => {
    measure();
    phase = "enter";
    phaseT0 = performance.now();

    if (reduced) {
      void reducedPath();
      return;
    }

    void Promise.all([preload(WORDMARK_SRC), preload(SPRITE_SRC)]);

    window.addEventListener("wheel", onWheel, { passive: false });
    window.addEventListener("touchstart", onTouchStart, { passive: true });
    window.addEventListener("touchmove", onTouchMove, { passive: false });
    window.addEventListener("touchend", onTouchEnd, { passive: true });
    window.addEventListener("touchcancel", onTouchEnd, { passive: true });
    window.addEventListener("pointermove", onPointerMove);
    cleanups.push(() => {
      window.removeEventListener("wheel", onWheel);
      window.removeEventListener("touchstart", onTouchStart);
      window.removeEventListener("touchmove", onTouchMove);
      window.removeEventListener("touchend", onTouchEnd);
      window.removeEventListener("touchcancel", onTouchEnd);
      window.removeEventListener("pointermove", onPointerMove);
    });

    let t0: number | null = null;

    unsubRaf = subscribeRaf((time, dt) => {
      if (done) return;
      if (t0 === null) t0 = time;
      const t = time - t0;
      clock = t;
      const frames = Math.max(0.01, dt * 60);

      if (skipToHome && phase !== "home" && phase !== "done") {
        skipToHome = false;
        logo.style.transition = `opacity ${SKIP_FADE_MS}ms linear`;
        logo.classList.add("is-ghost", "is-wordmark", "lt-logo--complete");
        logo.style.opacity = "1";
        beginHome(time);
      }
      if (skipToAbsorb && (phase === "enter" || phase === "gallery")) {
        skipToAbsorb = false;
        beginAbsorb(time);
      }

      measureEye();

      /* ——— ENTER + GALLERY ——— */
      if (phase === "enter" || phase === "gallery") {
        const logoP = easeOutExpo(clamp(t / LOGO_END, 0, 1));
        setLogo(logoP, lerp(0.8, 1, logoP));

        if (phase === "enter" && t >= ORBIT_START) {
          phase = "gallery";
          phaseT0 = time;
          galleryArmed = true;
        }

        const orbitLive = t >= ORBIT_START;
        const following = orbitLive && pointerX !== null && pointerY !== null;
        const maxX = window.innerWidth - SCREEN_MARGIN;
        const maxY = window.innerHeight - SCREEN_MARGIN;

        let tiltTarget = 0;
        const px = pointerX;
        const py = pointerY;
        if (finePointer && following && px !== null && py !== null) {
          const ny = (py / window.innerHeight) * 2 - 1;
          tiltTarget = -ny * MOUSE_TILT;
        }
        mouseTilt = lerp(mouseTilt, tiltTarget, 1 - Math.pow(0.95, frames));

        if (following && px !== null && py !== null) {
          const moved =
            lastPointerX === null ||
            Math.hypot(px - lastPointerX, py - (lastPointerY ?? py)) > 1.5;
          if (moved) {
            stillMs = 0;
            lastInput = t;
          } else {
            stillMs += dt * 1000;
          }
          lastPointerX = px;
          lastPointerY = py;
        }

        vel *= Math.pow(FRICTION, frames);
        const hovering = finePointer && items.some((item) => item.hover > 0.01 || item.prox > 0.4);
        const ambientTarget = orbitLive && t - lastInput > IDLE_MS ? 1 : 0;
        ambient = lerp(ambient, ambientTarget, 1 - Math.pow(0.95, frames));
        phi += (vel + AMBIENT_SPEED * ambient * (hovering ? 0.3 : 1)) * dt;
        const tilt = TILT_BASE + mouseTilt;

        const appears: number[] = [];
        items.forEach((item, index) => {
          project(item, tilt);
          const local = t - LINES_START - item.order * LINE_STAGGER;
          const lineP = easeOutExpo(clamp(local / lineDuration, 0, 1));
          const appear = clamp((lineP - 0.9) / 0.1, 0, 1);
          appears[index] = appear;

          let targetX = eyeVX + item.x;
          let targetY = eyeVY + item.y;
          if (following && px !== null && py !== null) {
            targetX = clamp(px + item.x * SPREAD, SCREEN_MARGIN, maxX);
            targetY = clamp(py + item.y * SPREAD, SCREEN_MARGIN, maxY);
          }
          const settleLag =
            following && stillMs > STILL_AFTER_MS ? Math.min(0.2, item.lag * 1.5) : item.lag;
          const k = 1 - Math.pow(1 - settleLag, frames);
          item.curX = lerp(item.curX, targetX, k);
          item.curY = lerp(item.curY, targetY, k);

          const pop = lerp(0.85, 1, appear);
          writeItem(item, item.scale * pop, appear * item.opacity);
          renderLine(item, lineP, item.opacity);
        });

        let hit = -1;
        if (finePointer && px !== null && py !== null) {
          let bestZ = -Infinity;
          items.forEach((item, index) => {
            if (appears[index] < 0.5 || item.opacity < 0.4) return;
            const hw = (item.w * item.drawn) / 2;
            const hh = (item.h * item.drawn) / 2;
            if (Math.abs(px - item.curX) > hw || Math.abs(py - item.curY) > hh) return;
            const z = Number(item.el.style.zIndex) || 0;
            if (z >= bestZ) {
              bestZ = z;
              hit = index;
            }
          });
        }

        const hoverK = 1 - Math.pow(1 - HOVER_LERP, frames);
        const proxK = 1 - Math.pow(1 - PROX_LERP, frames);
        items.forEach((item, index) => {
          item.hover = lerp(item.hover, index === hit ? 1 : 0, hoverK);
          let proxTarget = 0;
          if (finePointer && px !== null && py !== null && appears[index] > 0.4) {
            const dist = Math.hypot(px - item.curX, py - item.curY);
            const raw = clamp(1 - dist / PROX_RADIUS, 0, 1);
            proxTarget = raw * raw * (3 - 2 * raw);
          }
          item.prox = lerp(item.prox, proxTarget, proxK);
          const pop = lerp(0.85, 1, appears[index]);
          const grow = 1 + HOVER_GROW * item.hover + PROX_GROW * item.prox * (1 - item.hover);
          writeItem(item, item.scale * pop * grow, appears[index] * item.opacity);
          const depthZ = Number(item.el.style.zIndex) || 10;
          item.el.style.zIndex = String(
            Math.round(depthZ + item.prox * 200 + item.hover * 80 + index),
          );
        });

        if (galleryArmed && time - phaseT0 >= GALLERY_MS) {
          beginAbsorb(time);
        }
        return;
      }

      /* ——— ABSORB ——— */
      if (phase === "absorb") {
        const n = absorbOrder.length;
        const total = ABSORB_MS + Math.max(0, n - 1) * ABSORB_STAGGER;
        let allDone = true;
        absorbOrder.forEach((itemIndex, order) => {
          const item = items[itemIndex];
          const from = absorbFrom[itemIndex];
          const local = time - phaseT0 - order * ABSORB_STAGGER;
          const p = easeInCubic(clamp(local / ABSORB_MS, 0, 1));
          if (p < 1) allDone = false;
          item.curX = lerp(from.x, eyeVX, p);
          item.curY = lerp(from.y, eyeVY, p);
          const scale = lerp(from.scale, 0.15, p);
          const opacity = p < 0.6 ? from.opacity : from.opacity * (1 - (p - 0.6) / 0.4);
          writeItem(item, scale, opacity);
          renderLine(item, 1 - p, opacity);
        });

        const swallowT = time - phaseT0 - total;
        if (allDone && swallowT >= 0) {
          const s = clamp(swallowT / SWALLOW_MS, 0, 1);
          // ease-out: 1 → 1.08 → 1
          const pop = s < 0.5 ? lerp(1, 1.08, s * 2) : lerp(1.08, 1, (s - 0.5) * 2);
          setLogo(1, 1);
          setEyesSwallow(pop);
          if (s >= 1) {
            setEyesSwallow(1);
            beginGhost(time);
          }
        } else {
          setLogo(1, 1);
        }
        return;
      }

      /* ——— GHOST ——— */
      if (phase === "ghost") {
        setLogo(1, 1);
        if (time - phaseT0 >= GHOST_MS) {
          beginWordmark(time);
        }
        return;
      }

      /* ——— WORDMARK ——— */
      if (phase === "wordmark") {
        setLogo(1, 1);
        if (time - phaseT0 >= WORDMARK_MS) {
          beginHome(time);
        }
        return;
      }

      /* ——— HOME FLIP ——— */
      if (phase === "home") {
        const p = clamp((time - phaseT0) / RISE_MS, 0, 1);
        const e = easeOutCubic(p);
        if (!homeTextSent && p >= 0.6) {
          homeTextSent = true;
          window.dispatchEvent(new Event("lt:intro-home-text"));
        }
        if (flipFrom && flipTo && flipTo.width > 1 && flipTo.height > 1) {
          const x = lerp(flipFrom.left, flipTo.left, e);
          const y = lerp(flipFrom.top, flipTo.top, e);
          const w = lerp(flipFrom.width, flipTo.width, e);
          const h = lerp(flipFrom.height, flipTo.height, e);
          logo.style.left = `${x}px`;
          logo.style.top = `${y}px`;
          logo.style.width = `${w}px`;
          logo.style.height = `${h}px`;
          logo.style.setProperty("--eye-d", `${(w * 42) / 626}px`);
          // Gris → blanco
          logo.style.filter = `brightness(${lerp(1, 0, e)}) invert(${e})`;
        } else if (flipFrom && flipTo) {
          // Fallback si el slot aún mide 0: escala por --eye-d.
          const eyeDIntro =
            parseFloat(getComputedStyle(logo).getPropertyValue("--eye-d")) || 56;
          const eyeDHome = (100 * 42) / 164;
          const sc = lerp(1, eyeDHome / eyeDIntro, e);
          const x = lerp(flipFrom.left, flipTo.left, e);
          const y = lerp(flipFrom.top, flipTo.top, e);
          logo.style.left = `${x}px`;
          logo.style.top = `${y}px`;
          logo.style.transform = `scale(${sc})`;
          logo.style.transformOrigin = "top left";
          logo.style.filter = `brightness(${lerp(1, 0, e)}) invert(${e})`;
        }
        if (p >= 1) settleLogoInHome();
      }
    });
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
    if (done) return;
    run();
  });
}
