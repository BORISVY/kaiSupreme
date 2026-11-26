// KAI — pure drawing primitives.
//
// These are the atoms of the new character: the energy ring, the dark core,
// the eye shapes (the existing contract), badges and particles. No state, no
// timers, no Tauri — everything here is a function of its arguments, so the
// renderer stays small and the drawing can be tested on its own.

import { clamp, lerp } from "../../core/anim";
import type { BotStateName } from "../../core/layout";
import type { Badge, EyeShape, RGB } from "../engine";
import type { Outfit } from "../wardrobe";

export type KaiParticleType = "heart" | "star" | "spark" | "sweat" | "z";

export interface KaiParticle {
  type: KaiParticleType;
  x: number; y: number;
  vx: number; vy: number;
  age: number; life: number;
  rot: number; size: number;
}

export const rgba = (c: RGB, a = 1) =>
  `rgba(${Math.round(c[0] * 255)},${Math.round(c[1] * 255)},${Math.round(c[2] * 255)},${a})`;

export const mixRGB = (a: RGB, b: RGB, t: number): RGB => [
  lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t),
];

const TWO_PI = Math.PI * 2;

export function roundRectPath(
  x: CanvasRenderingContext2D, X: number, Y: number, W: number, H: number, R: number,
) {
  const r = Math.max(0, Math.min(R, W / 2, H / 2));
  x.beginPath();
  x.moveTo(X + r, Y);
  x.arcTo(X + W, Y, X + W, Y + H, r);
  x.arcTo(X + W, Y + H, X, Y + H, r);
  x.arcTo(X, Y + H, X, Y, r);
  x.arcTo(X, Y, X + W, Y, r);
  x.closePath();
}

export function circlePath(x: CanvasRenderingContext2D, cx: number, cy: number, r: number) {
  x.beginPath();
  x.arc(cx, cy, Math.max(0.001, r), 0, TWO_PI);
  x.closePath();
}

/** The core becomes a rounded slot while a file is dragged over the island. */
export function slotPath(x: CanvasRenderingContext2D, R: number, morph: number) {
  const r = R * (0.86 + 0.14 * morph);
  const corner = R * (0.42 - 0.26 * morph);
  roundRectPath(x, -r, -r, r * 2, r * 2, corner);
}

/** Builds the current core outline without Path2D, so it also works in tests. */
export function kaiCorePath(x: CanvasRenderingContext2D, R: number, morph: number) {
  if (morph > 0.01) slotPath(x, R, morph);
  else circlePath(x, 0, 0, R);
}

function heartPath(x: CanvasRenderingContext2D, s: number) {
  x.beginPath();
  x.moveTo(0, s * 0.38);
  x.bezierCurveTo(-s * 1.05, -s * 0.15, -s * 0.5, -s * 0.95, 0, -s * 0.38);
  x.bezierCurveTo(s * 0.5, -s * 0.95, s * 1.05, -s * 0.15, 0, s * 0.38);
  x.closePath();
}

function starPath(x: CanvasRenderingContext2D, ro: number, ri: number) {
  x.beginPath();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? ri : ro;
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    x.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  x.closePath();
}

// ── Ring ──────────────────────────────────────────────────────────────────────

export interface KaiRingPattern {
  segments: number;
  /** Fraction of each slice that is lit; the rest is the gap. */
  dash: number;
  scale: number;
}

/** Same wardrobe values, different visual meaning: each outfit is a ring pattern. */
export function kaiRingPattern(outfit: Outfit): KaiRingPattern {
  switch (outfit) {
    case "partyHat": return { segments: 8, dash: 0.32, scale: 1.06 };
    case "beanie": return { segments: 6, dash: 0.58, scale: 0.98 };
    case "crown": return { segments: 5, dash: 0.36, scale: 1.08 };
    case "sunglasses": return { segments: 2, dash: 0.82, scale: 1.0 };
    case "roundGlasses": return { segments: 4, dash: 0.64, scale: 0.96 };
    case "bow": return { segments: 6, dash: 0.24, scale: 1.0 };
    case "scarf": return { segments: 1, dash: 0.74, scale: 1.03 };
    case "witchHat": return { segments: 7, dash: 0.28, scale: 1.1 };
    case "pumpkin": return { segments: 10, dash: 0.2, scale: 1.05 };
    case "santaHat": return { segments: 3, dash: 0.68, scale: 1.03 };
    case "bunnyEars": return { segments: 2, dash: 0.92, scale: 1.08 };
    case "none":
    default: return { segments: 4, dash: 0.46, scale: 1.0 };
  }
}

export interface KaiRingMotion {
  /** Radians per second. */
  spin: number;
  /** Signed fraction of R added to the ring radius. */
  pulse: number;
  tilt: number;
  /** Fraction of R. */
  jitterX: number;
  alpha: number;
  sweep: number;
  broken: boolean;
  burst: boolean;
}

/**
 * State → ring behaviour. The state names and colours are the existing ones;
 * system load only nudges speed, pulse and brightness of that same motion —
 * it is not a state, an emotion or a message.
 */
export function kaiRingMotion(state: BotStateName, t: number, load?: number): KaiRingMotion {
  const motion = baseKaiRingMotion(state, t);
  if (load == null || !Number.isFinite(load)) return motion;
  const e = clamp(load, 0, 1);
  return {
    ...motion,
    spin: motion.spin + e * 0.45,
    pulse: motion.pulse + e * 0.018 * Math.sin(t * (4 + e * 4)),
    alpha: clamp(motion.alpha + e * 0.08, 0, 1),
  };
}

/** The shipped state motion, untouched. */
function baseKaiRingMotion(state: BotStateName, t: number): KaiRingMotion {
  switch (state) {
    case "working":
      return { spin: 1.55, pulse: 0.028 * Math.sin(t * 6.2), tilt: 0, jitterX: 0, alpha: 0.92, sweep: 0, broken: false, burst: false };
    case "thinking":
      return { spin: 0.62, pulse: 0.04 * (Math.sin(t * 4.7) + 0.45 * Math.sin(t * 9.3)), tilt: 0.05 * Math.sin(t * 2.1), jitterX: 0, alpha: 0.88, sweep: 0, broken: false, burst: false };
    case "searching":
      return { spin: 0.95, pulse: 0.018 * Math.sin(t * 3.4), tilt: 0, jitterX: 0, alpha: 0.9, sweep: 0.85, broken: false, burst: false };
    case "approval":
      return { spin: 0.85, pulse: 0.075 * Math.abs(Math.sin(t * 3.2)), tilt: 0, jitterX: 0, alpha: 0.96, sweep: 0, broken: false, burst: false };
    case "question":
      return { spin: 0.38, pulse: 0.014 * Math.sin(t * 2.2), tilt: 0.24, jitterX: 0, alpha: 0.88, sweep: 0, broken: false, burst: false };
    case "error":
      return { spin: 0.14, pulse: 0.008 * Math.sin(t * 18), tilt: 0, jitterX: 0.02 * Math.sin(t * 37), alpha: 0.95, sweep: 0, broken: true, burst: false };
    case "finished":
      return { spin: 2.4, pulse: 0.065 * Math.abs(Math.sin(t * 5.1)), tilt: 0, jitterX: 0, alpha: 0.96, sweep: 0, broken: false, burst: true };
    case "ratelimit":
      return { spin: 1.1, pulse: 0.04 * Math.sin(t * 7.4), tilt: 0, jitterX: 0, alpha: 0.94, sweep: 0, broken: false, burst: false };
    case "sleeping":
      return { spin: 0.08, pulse: 0.006 * Math.sin(t * 1.2), tilt: 0.04, jitterX: 0, alpha: 0.34, sweep: 0, broken: false, burst: false };
    case "dizzy":
      return { spin: 3.6, pulse: 0.022 * Math.sin(t * 12), tilt: 0.1 * Math.sin(t * 9), jitterX: 0, alpha: 0.92, sweep: 0, broken: false, burst: false };
    case "idle":
    default:
      return { spin: 0.34, pulse: 0.018 * Math.sin(t * 1.6), tilt: 0, jitterX: 0, alpha: 0.82, sweep: 0, broken: false, burst: false };
  }
}

export interface KaiRingOptions {
  R: number;
  color: RGB;
  state: BotStateName;
  t: number;
  outfit: Outfit;
  outfitPresence: number;
  isMini: boolean;
  /** 0…1 system load, when the island is showing the monitor. */
  load?: number;
}

/** The identity element: a thin orbital ring that carries the motion. */
export function drawKaiRing(
  x: CanvasRenderingContext2D,
  { R, color, state, t, outfit, outfitPresence, isMini, load }: KaiRingOptions,
) {
  const motion = kaiRingMotion(state, t, load);
  const target = kaiRingPattern(outfit);
  const presence = clamp(outfitPresence, 0, 1);
  const plain = kaiRingPattern("none");
  const segments = Math.max(1, Math.round(lerp(plain.segments, target.segments, presence)));
  const dash = lerp(plain.dash, target.dash, presence);
  const scale = lerp(plain.scale, target.scale, presence);
  const radius = Math.max(0.001, R * (0.92 + motion.pulse) * scale);
  const slice = TWO_PI / segments;
  const spin = t * motion.spin;

  x.save();
  x.rotate(motion.tilt);
  x.translate(motion.jitterX * R, 0);
  x.lineCap = "round";
  x.strokeStyle = rgba(color, motion.alpha);
  x.lineWidth = Math.max(1.1, R * (isMini ? 0.055 : 0.045));

  for (let i = 0; i < segments; i++) {
    if (motion.broken && i === segments - 1) continue;
    const a0 = spin + i * slice;
    x.beginPath();
    x.arc(0, 0, radius, a0, a0 + slice * dash);
    x.stroke();
  }

  if (motion.sweep > 0) {
    x.strokeStyle = rgba([0.91, 0.98, 1] as RGB, motion.sweep);
    x.lineWidth = Math.max(1.4, R * 0.07);
    x.beginPath();
    x.arc(0, 0, radius, spin, spin + 0.55);
    x.stroke();
  }

  if (motion.burst) {
    x.strokeStyle = rgba(color, 0.22);
    x.lineWidth = Math.max(1, R * 0.028);
    for (let i = 0; i < 6; i++) {
      const a = -spin * 0.6 + (i * TWO_PI) / 6;
      x.beginPath();
      x.arc(0, 0, radius + R * (0.06 + 0.02 * Math.sin(t * 8 + i)), a, a + 0.3);
      x.stroke();
    }
  }
  x.restore();
}

// ── Core ──────────────────────────────────────────────────────────────────────

export interface KaiCoreOptions {
  R: number;
  morph: number;
  color: RGB;
  tint: number;
  blush: number;
  bodyColor: RGB | null;
  t: number;
}

const CORE_TOP: RGB = [0.106, 0.165, 0.267];   // #1B2A44
const CORE_BOTTOM: RGB = [0.055, 0.086, 0.15]; // #0E1626
const REFLECTION: RGB = [0.49, 0.83, 0.99];    // #7DD3FC

/** Dark sphere with an inner reflection; solid mini colours only tint it. */
export function drawKaiCore(
  x: CanvasRenderingContext2D,
  { R, morph, color, tint, blush, bodyColor, t }: KaiCoreOptions,
) {
  const top = bodyColor ? mixRGB(bodyColor, CORE_BOTTOM, 0.72) : CORE_TOP;
  const bottom = bodyColor ? mixRGB(bodyColor, CORE_BOTTOM, 0.86) : CORE_BOTTOM;

  kaiCorePath(x, R, morph);
  const g = x.createRadialGradient(-R * 0.34, -R * 0.45, R * 0.04, 0, 0, R * 1.18);
  g.addColorStop(0, rgba(top));
  g.addColorStop(1, rgba(bottom));
  x.fillStyle = g;
  x.fill();

  kaiCorePath(x, R, morph);
  const hl = x.createRadialGradient(-R * 0.35, -R * 0.48, 0, -R * 0.35, -R * 0.48, R * 0.78);
  hl.addColorStop(0, rgba(REFLECTION, 0.2));
  hl.addColorStop(1, rgba(REFLECTION, 0));
  x.fillStyle = hl;
  x.fill();

  const glow = tint * (1 - morph);
  if (glow > 0.01) {
    kaiCorePath(x, R, morph);
    const tg = x.createRadialGradient(0, R, R * 0.05, 0, R * 0.25, R * 1.35);
    tg.addColorStop(0, rgba(color, 0.38 * glow));
    tg.addColorStop(1, rgba(color, 0));
    x.fillStyle = tg;
    x.fill();
  }

  const warm = Math.max(blush, 0) * (1 - morph);
  if (warm > 0.01) {
    x.save();
    kaiCorePath(x, R, morph);
    x.clip();
    x.fillStyle = rgba([1, 0.47, 0.59] as RGB, 0.34 * warm);
    for (const sd of [-1, 1]) {
      x.beginPath();
      x.ellipse(sd * R * 0.56 + Math.sin(t) * R * 0.03, R * 0.2, R * 0.19, R * 0.1, 0, 0, TWO_PI);
      x.fill();
    }
    x.restore();
  }
}

/** Dark slot across the lower face, used while a file drop is in progress. */
export function drawKaiSlot(x: CanvasRenderingContext2D, R: number, morph: number, slotH: number) {
  const w = R * 1.34 * morph;
  const h = Math.min(R * 0.42, slotH * R * morph);
  const y = R * 0.26;

  x.save();
  kaiCorePath(x, R, morph);
  x.clip();

  x.strokeStyle = rgba(REFLECTION, 0.34 * morph);
  x.lineWidth = Math.max(1, R * 0.018);
  x.beginPath();
  x.moveTo(-w * 0.46, y - h / 2 - R * 0.05);
  x.lineTo(w * 0.46, y - h / 2 - R * 0.05);
  x.stroke();

  if (h > 0.8) {
    const g = x.createLinearGradient(0, y - h / 2, 0, y + h / 2);
    g.addColorStop(0, "rgb(5,10,20)");
    g.addColorStop(1, "rgb(18,30,50)");
    roundRectPath(x, -w / 2, y - h / 2, w, h, Math.min(w / 2, h / 2));
    x.fillStyle = g;
    x.fill();
  }
  x.restore();
}

// ── Eyes ──────────────────────────────────────────────────────────────────────

/**
 * The thirteen eye shapes are a contract shared with the old engine and the
 * rest of the app. They are drawn again here (KAI's ink and geometry), not
 * imported from the old character.
 */
export function drawKaiEyeShape(
  x: CanvasRenderingContext2D,
  shape: EyeShape,
  w: number, h: number,
  side: number,
  ink: string,
  open: number,
  t: number,
) {
  switch (shape) {
    case "wide":
      drawKaiEyeShape(x, "pill", w * 1.16, h * 1.12, side, ink, open, t);
      break;
    case "pill": {
      const hh = Math.max(h * open, w * 0.3);
      roundRectPath(x, -w / 2, -hh / 2, w, hh, Math.min(w / 2, hh / 2));
      x.fill();
      break;
    }
    case "dot":
      x.beginPath();
      x.arc(0, 0, w * 0.45, 0, TWO_PI);
      x.fill();
      break;
    case "line":
      x.rotate(-side * 0.2);
      roundRectPath(x, -w * 0.78, -w * 0.21, w * 1.56, w * 0.42, w * 0.21);
      x.fill();
      break;
    case "flat":
      roundRectPath(x, -w * 0.72, -w * 0.2, w * 1.44, w * 0.4, w * 0.2);
      x.fill();
      break;
    case "happy":
      x.lineWidth = w * 0.5;
      x.lineCap = "round";
      x.beginPath();
      x.arc(0, h * 0.18, w * 0.82, Math.PI * 1.12, Math.PI * 1.88);
      x.stroke();
      break;
    case "closed":
      x.lineWidth = w * 0.36;
      x.lineCap = "round";
      x.beginPath();
      x.arc(0, -h * 0.08, w * 0.78, Math.PI * 0.15, Math.PI * 0.85);
      x.stroke();
      break;
    case "spiral": {
      x.lineWidth = w * 0.22;
      x.lineCap = "round";
      x.beginPath();
      for (let a = 0; a < 4.4 * Math.PI; a += 0.2) {
        const r = w * 0.06 + a * w * 0.058;
        const aa = a + t * 9 * side;
        const px = Math.cos(aa) * r;
        const py = Math.sin(aa) * r;
        if (a === 0) x.moveTo(px, py);
        else x.lineTo(px, py);
      }
      x.stroke();
      break;
    }
    case "heart": {
      const keep = x.fillStyle;
      x.fillStyle = "#FF4D6D";
      heartPath(x, w * 1.2);
      x.fill();
      x.fillStyle = keep;
      break;
    }
    case "star": {
      const keep = x.fillStyle;
      x.fillStyle = "#F7B32B";
      x.rotate(t * 1.5 * side);
      starPath(x, w * 1.05, w * 0.46);
      x.fill();
      x.fillStyle = keep;
      break;
    }
    case "tired":
      roundRectPath(x, -w / 2, -h * 0.02, w, h * 0.38, w / 2);
      x.fill();
      roundRectPath(x, -w * 0.62, -h * 0.1, w * 1.24, w * 0.22, w * 0.11);
      x.fill();
      break;
    case "wink":
      if (side < 0) {
        const hh = Math.max(h * open, w * 0.3);
        roundRectPath(x, -w / 2, -hh / 2, w, hh, Math.min(w / 2, hh / 2));
        x.fill();
      } else {
        x.lineWidth = w * 0.5;
        x.lineCap = "round";
        x.beginPath();
        x.arc(0, h * 0.18, w * 0.82, Math.PI * 1.12, Math.PI * 1.88);
        x.stroke();
      }
      break;
    case "cup": {
      const hh = Math.max(h * open, w * 0.3);
      const cr = Math.min(w / 2, hh / 2);
      x.beginPath();
      x.moveTo(-w / 2, -hh / 2);
      x.lineTo(w / 2, -hh / 2);
      x.lineTo(w / 2, hh / 2 - cr);
      x.quadraticCurveTo(w / 2, hh / 2, w / 2 - cr, hh / 2);
      x.lineTo(-w / 2 + cr, hh / 2);
      x.quadraticCurveTo(-w / 2, hh / 2, -w / 2, hh / 2 - cr);
      x.closePath();
      x.fill();
      break;
    }
  }
}

// ── Badge and particles ───────────────────────────────────────────────────────

/** Small ring-mounted indicator; same five badge kinds as the rest of the app. */
export function drawKaiBadge(
  x: CanvasRenderingContext2D,
  badge: Badge,
  R: number,
  scale: number,
) {
  const s = R * 0.2 * Math.max(0, scale);
  if (s <= 0.001) return;
  x.save();
  x.translate(R * 0.72, -R * 0.72);
  x.scale(s, s);
  x.fillStyle = rgba(badge.color, 0.95);
  x.beginPath();
  x.arc(0, 0, 0.85, 0, TWO_PI);
  x.fill();
  x.fillStyle = "#0E1626";
  x.strokeStyle = "#0E1626";
  x.lineWidth = 0.16;
  x.lineCap = "round";
  switch (badge.kind) {
    case "dots":
      for (const dx of [-0.34, 0, 0.34]) {
        x.beginPath();
        x.arc(dx, 0, 0.11, 0, TWO_PI);
        x.fill();
      }
      break;
    case "bang":
      roundRectPath(x, -0.09, -0.52, 0.18, 0.58, 0.09);
      x.fill();
      x.beginPath();
      x.arc(0, 0.3, 0.11, 0, TWO_PI);
      x.fill();
      break;
    case "question":
      x.font = "bold 1.05px system-ui, sans-serif";
      x.textAlign = "center";
      x.textBaseline = "middle";
      x.fillText("?", 0, 0.02);
      break;
    case "dot":
      x.beginPath();
      x.arc(0, 0, 0.22, 0, TWO_PI);
      x.fill();
      break;
    case "arrow":
      x.beginPath();
      x.moveTo(0, -0.5);
      x.lineTo(0.42, 0.02);
      x.lineTo(0.16, 0.02);
      x.lineTo(0.16, 0.5);
      x.lineTo(-0.16, 0.5);
      x.lineTo(-0.16, 0.02);
      x.lineTo(-0.42, 0.02);
      x.closePath();
      x.fill();
      break;
  }
  x.restore();
}

/** Particles keep the engine's motion; only the ink is KAI's. */
export function drawKaiParticle(
  x: CanvasRenderingContext2D,
  p: KaiParticle,
  R: number,
  cx: number,
  cy: number,
) {
  if (p.age <= 0 || p.age >= p.life) return;
  const k = p.age / p.life;
  const a = k < 0.2 ? k / 0.2 : 1 - (k - 0.2) / 0.8;
  if (a <= 0) return;

  const px = cx + (p.x + p.vx * p.age) * R * 1.3;
  const py = cy + (p.y + p.vy * p.age) * R * 1.3;
  const s = R * p.size * (1 + k * 0.4);

  x.save();
  x.translate(px, py);
  x.globalAlpha = clamp(a, 0, 1);
  switch (p.type) {
    case "heart":
      x.rotate(Math.sin(p.age * 6) * 0.3);
      x.fillStyle = "#FF4D6D";
      heartPath(x, s);
      x.fill();
      break;
    case "star":
      x.rotate(p.rot + p.age * 2);
      x.fillStyle = "#F7B32B";
      starPath(x, s, s * 0.45);
      x.fill();
      break;
    case "spark":
      x.rotate(p.rot);
      x.strokeStyle = "#E8FBFF";
      x.lineWidth = Math.max(1, s * 0.18);
      x.lineCap = "round";
      for (let i = 0; i < 4; i++) {
        const ang = (i * Math.PI) / 2;
        x.beginPath();
        x.moveTo(Math.cos(ang) * s * 0.3, Math.sin(ang) * s * 0.3);
        x.lineTo(Math.cos(ang) * s, Math.sin(ang) * s);
        x.stroke();
      }
      break;
    case "sweat":
      x.fillStyle = "#8DD8FF";
      x.beginPath();
      x.moveTo(0, -s);
      x.quadraticCurveTo(s * 0.8, s * 0.2, 0, s * 0.6);
      x.quadraticCurveTo(-s * 0.8, s * 0.2, 0, -s);
      x.fill();
      break;
    case "z":
      x.fillStyle = "#D1DBEB";
      x.font = `700 ${Math.max(6, s * 1.9)}px system-ui, "Segoe UI", sans-serif`;
      x.textAlign = "center";
      x.textBaseline = "middle";
      x.fillText("z", 0, 0);
      break;
  }
  x.restore();
}
