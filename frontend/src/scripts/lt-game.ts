/**
 * LT Chaos game — canvas overlay opened from the menu mark.
 * Official sprites: ghost (2-frame idle) + 8 falling props.
 */

import { clamp, lerp, prefersReducedMotion, subscribeRaf } from "../lib/motion";

export const CATEGORIES = [
  { id: "cables", sheet: "01_cables", file: "01_cables@4x.png" },
  { id: "gaffer", sheet: "02_gaffer", file: "02_gaffer@4x.png" },
  { id: "walkie", sheet: "03_walkie", file: "03_walkie@4x.png" },
  { id: "foco", sheet: "04_foco", file: "04_foco@4x.png" },
  { id: "flightcase", sheet: "05_flightcase", file: "05_flightcase@4x.png" },
  { id: "zapatilla", sheet: "06_zapatilla", file: "06_zapatilla@4x.png" },
  { id: "skate", sheet: "07_skate", file: "07_skate@4x.png" },
  { id: "pase", sheet: "08_pase", file: "08_pase@4x.png" },
] as const;

export type CategoryId = (typeof CATEGORIES)[number]["id"];

const QUOTA = 8;
const DURATION_S = 45;
const PLAYER_R = 22;
const COLLECT_R = 34;
const MAX_FALLING = 14;
const SPAWN_EVERY_S = 0.18;
const GHOST_FRAME_S = 0.28;
const SPRITE_DRAW = 52;
const GHOST_DRAW = 56;
const SHEET_CELL = 128; // 4x sheet: 10 × 128px frames
const SHEET_URL = "/game/spritesheet.png";
const BG = {
  floor: "/game/bg/floor@3x.png",
  truss: "/game/bg/truss@3x.png",
  focoOn: "/game/bg/foco_on@3x.png",
} as const;
/** Horizontal anchors for focos along the truss (studio plato layout). */
const FOCO_XS = [0.2, 0.72];

/** Order in spritesheet@4x.png (matches spritesheet.json × 4). */
const SHEET_INDEX: Record<string, number> = {
  ghost_0: 0,
  ghost_1: 1,
  "01_cables": 2,
  "02_gaffer": 3,
  "03_walkie": 4,
  "04_foco": 5,
  "05_flightcase": 6,
  "06_zapatilla": 7,
  "07_skate": 8,
  "08_pase": 9,
};

interface GameArt {
  sheet: HTMLImageElement;
  floor: HTMLImageElement;
  truss: HTMLImageElement;
  focoOn: HTMLImageElement;
}

type Phase = "idle" | "playing" | "won" | "lost";

interface Item {
  id: number;
  category: CategoryId;
  x: number;
  y: number;
  vx: number;
  vy: number;
  collected: boolean;
}

export interface GameHud {
  timeEl: HTMLElement;
  barEl: HTMLElement;
  scoreEl: HTMLElement;
  counters: Record<CategoryId, HTMLElement>;
  winPanel: HTMLElement;
  losePanel: HTMLElement;
}

export interface GameController {
  start: () => void;
  stop: () => void;
  resize: () => void;
  isPlaying: () => boolean;
}

function rand(min: number, max: number) {
  return min + Math.random() * (max - min);
}

function dist(ax: number, ay: number, bx: number, by: number) {
  return Math.hypot(ax - bx, ay - by);
}

function formatTime(seconds: number) {
  const s = Math.max(0, Math.ceil(seconds));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Failed to load ${src}`));
    img.src = src;
  });
}

function drawFrame(
  ctx: CanvasRenderingContext2D,
  sheet: HTMLImageElement,
  key: string,
  x: number,
  y: number,
  size: number,
) {
  const index = SHEET_INDEX[key];
  if (index == null) return;
  const sx = index * SHEET_CELL;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(sheet, sx, 0, SHEET_CELL, SHEET_CELL, x - size / 2, y - size / 2, size, size);
}

function drawFloor(
  ctx: CanvasRenderingContext2D,
  art: GameArt,
  w: number,
  h: number,
) {
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(art.floor, 0, 0, w, h);
}

/** Truss + focos drawn above falling trash so props pass behind the lights. */
function drawTrussAndFocos(
  ctx: CanvasRenderingContext2D,
  art: GameArt,
  w: number,
) {
  ctx.imageSmoothingEnabled = false;
  const trussH = Math.max(18, Math.round(w * (48 / 960)));
  ctx.drawImage(art.truss, 0, 0, w, trussH);

  const focoW = Math.max(22, Math.round(w * (60 / 960)));
  const focoH = Math.round(focoW * (66 / 60));
  for (const nx of FOCO_XS) {
    const x = nx * w - focoW / 2;
    const y = trussH - Math.round(focoH * 0.12);
    ctx.drawImage(art.focoOn, x, y, focoW, focoH);
  }
}

let artPromise: Promise<GameArt> | null = null;

export function preloadGameSprites() {
  if (!artPromise) {
    artPromise = Promise.all([
      loadImage(SHEET_URL),
      loadImage(BG.floor),
      loadImage(BG.truss),
      loadImage(BG.focoOn),
    ]).then(([sheet, floor, truss, focoOn]) => ({
      sheet,
      floor,
      truss,
      focoOn,
    }));
  }
  return artPromise;
}

export function createLtGame(
  canvas: HTMLCanvasElement,
  hud: GameHud,
  onWin: () => void,
  onLose: () => void,
): GameController {
  const rawCtx = canvas.getContext("2d");
  if (!rawCtx) {
    return { start() {}, stop() {}, resize() {}, isPlaying: () => false };
  }
  const ctx: CanvasRenderingContext2D = rawCtx;

  let phase: Phase = "idle";
  let unsubscribe: (() => void) | null = null;
  let width = 0;
  let height = 0;
  let dpr = 1;
  let art: GameArt | null = null;

  let playerX = 0;
  let playerY = 0;
  let targetX = 0;
  let targetY = 0;
  let pointerActive = false;

  let items: Item[] = [];
  let counts: Record<CategoryId, number> = Object.fromEntries(
    CATEGORIES.map((c) => [c.id, 0]),
  ) as Record<CategoryId, number>;
  let score = 0;
  let timeLeft = DURATION_S;
  let elapsed = 0;
  let spawnAcc = 0;
  let nextId = 1;

  const reduced = prefersReducedMotion();
  const follow = reduced ? 1 : 0.45;
  const gravity = reduced ? 160 : 95;

  function resize() {
    const parent = canvas.parentElement;
    if (!parent) return;
    const rect = parent.getBoundingClientRect();
    width = Math.max(280, Math.floor(rect.width));
    height = Math.max(220, Math.floor(rect.height));
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function neededCategory(): CategoryId | null {
    const deficit = CATEGORIES.map((c) => ({
      id: c.id,
      need: QUOTA - counts[c.id],
      raining: items.filter((it) => !it.collected && it.category === c.id).length,
    })).filter((c) => c.need > 0);

    if (deficit.length === 0) return null;
    deficit.sort((a, b) => b.need - a.need || a.raining - b.raining);
    const pool = deficit.slice(0, Math.min(4, deficit.length));
    return pool[Math.floor(Math.random() * pool.length)]!.id;
  }

  function spawnItem() {
    if (items.filter((it) => !it.collected).length >= MAX_FALLING) return;
    const category = neededCategory();
    if (!category) return;
    const margin = 40;
    items.push({
      id: nextId++,
      category,
      x: rand(margin, width - margin),
      // Drop from just under the truss / focos
      y: rand(-40, 8),
      vx: rand(-22, 22),
      vy: rand(18, 42),
      collected: false,
    });
  }

  function updateHud() {
    hud.timeEl.textContent = formatTime(timeLeft);
    hud.barEl.style.transform = `scaleX(${clamp(timeLeft / DURATION_S, 0, 1)})`;
    hud.scoreEl.textContent = String(score).padStart(3, "0");
    for (const cat of CATEGORIES) {
      const el = hud.counters[cat.id];
      if (el) el.textContent = `${counts[cat.id]}/${QUOTA}`;
    }
  }

  function resetState() {
    counts = Object.fromEntries(CATEGORIES.map((c) => [c.id, 0])) as Record<
      CategoryId,
      number
    >;
    items = [];
    nextId = 1;
    score = 0;
    timeLeft = DURATION_S;
    elapsed = 0;
    spawnAcc = 0;
    playerX = width / 2;
    playerY = height * 0.62;
    targetX = playerX;
    targetY = playerY;
    pointerActive = false;
    hud.winPanel.hidden = true;
    hud.losePanel.hidden = true;
    for (let i = 0; i < 6; i++) spawnItem();
    updateHud();
  }

  function collectNear() {
    for (const item of items) {
      if (item.collected) continue;
      if (dist(playerX, playerY, item.x, item.y) > COLLECT_R) continue;
      item.collected = true;
      counts[item.category] += 1;
      score += 1;
      updateHud();
    }
    items = items.filter((it) => !it.collected);

    if (CATEGORIES.every((c) => counts[c.id] >= QUOTA)) {
      phase = "won";
      hud.winPanel.hidden = false;
      onWin();
    }
  }

  function pointerToLocal(clientX: number, clientY: number) {
    const rect = canvas.getBoundingClientRect();
    targetX = clamp(((clientX - rect.left) / rect.width) * width, PLAYER_R, width - PLAYER_R);
    targetY = clamp(
      ((clientY - rect.top) / rect.height) * height,
      PLAYER_R + 40,
      height - PLAYER_R,
    );
    pointerActive = true;
  }

  function onPointerMove(event: PointerEvent) {
    if (phase !== "playing") return;
    pointerToLocal(event.clientX, event.clientY);
  }

  function onPointerDown(event: PointerEvent) {
    if (phase !== "playing") return;
    canvas.setPointerCapture(event.pointerId);
    pointerToLocal(event.clientX, event.clientY);
  }

  function tick(_time: number, dt: number) {
    if (phase !== "playing") return;

    timeLeft = Math.max(0, timeLeft - dt);
    elapsed += dt;
    updateHud();

    if (pointerActive) {
      playerX = lerp(playerX, targetX, follow);
      playerY = lerp(playerY, targetY, follow);
    }

    spawnAcc += dt;
    while (spawnAcc >= SPAWN_EVERY_S) {
      spawnAcc -= SPAWN_EVERY_S;
      spawnItem();
    }

    for (const item of items) {
      item.vy += gravity * dt;
      item.x += item.vx * dt;
      item.y += item.vy * dt;
      if (item.x < 28 || item.x > width - 28) {
        item.vx *= -0.85;
        item.x = clamp(item.x, 28, width - 28);
      }
    }
    items = items.filter((it) => it.y < height + 60);

    collectNear();

    if (phase === "playing" && timeLeft <= 0) {
      phase = "lost";
      hud.losePanel.hidden = false;
      onLose();
    }

    draw();
  }

  function draw() {
    ctx.clearRect(0, 0, width, height);
    if (art) {
      drawFloor(ctx, art, width, height);

      // Trash behind truss/focos
      for (const item of items) {
        const meta = CATEGORIES.find((c) => c.id === item.category);
        if (!meta) continue;
        drawFrame(ctx, art.sheet, meta.sheet, item.x, item.y, SPRITE_DRAW);
      }

      drawTrussAndFocos(ctx, art, width);

      const ghostKey = Math.floor(elapsed / GHOST_FRAME_S) % 2 === 0 ? "ghost_0" : "ghost_1";
      drawFrame(ctx, art.sheet, ghostKey, playerX, playerY, GHOST_DRAW);
    } else {
      ctx.fillStyle = "#e8e8e8";
      ctx.fillRect(0, 0, width, height);
    }

    ctx.strokeStyle = "#000";
    ctx.lineWidth = 2;
    ctx.strokeRect(1, 1, width - 2, height - 2);
  }

  function bindPointer(on: boolean) {
    const method = on ? "addEventListener" : "removeEventListener";
    canvas[method]("pointerdown", onPointerDown as EventListener);
    canvas[method]("pointermove", onPointerMove as EventListener);
  }

  function start() {
    stop();
    resize();
    resetState();
    phase = "playing";
    bindPointer(true);

    void preloadGameSprites().then((loaded) => {
      art = loaded;
      if (phase === "playing") draw();
    });

    unsubscribe = subscribeRaf(tick);
    draw();
  }

  function stop() {
    phase = "idle";
    bindPointer(false);
    unsubscribe?.();
    unsubscribe = null;
  }

  return {
    start,
    stop,
    resize,
    isPlaying: () => phase === "playing",
  };
}
