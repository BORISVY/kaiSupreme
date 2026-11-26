// KAI — the new character renderer.
//
// It inherits BotEngine's whole simulation — states, emotes, tweens, blinks,
// particles, sounds, `busy`, outfit timings — and replaces only the pixels.
// No second emotion system, no new Tauri events, no changes to callers.

import { clamp, lerp } from "../../core/anim";
import { BotEngine, danceTransform, type EyeShape, type RGB } from "../engine";
import {
  drawKaiBadge, drawKaiCore, drawKaiEyeShape, drawKaiParticle,
  drawKaiRing, drawKaiSlot, kaiCorePath, mixRGB, rgba,
} from "./draw";

const TWO_PI = Math.PI * 2;
const EYE_SP = 0.37;
const EYE_P = -0.12;
const EYE_W = 0.27;
const EYE_H = 0.29;
const INK = "#E8FBFF";

export class KaiCharacter extends BotEngine {
  private coreRadius(R: number) {
    return R * 0.66;
  }

  /** The whole rigid roll turns like the old dressed character; otherwise the ring carries it. */
  private get rollsRigidly() {
    return !this.isMini && this.outfit !== "none" && this.outfitPresence > 0.05;
  }

  override draw(x: CanvasRenderingContext2D, W: number, H: number, load?: number) {
    const R = W * 0.3;
    const cx = W / 2 + this.ox * R;
    const cy = H / 2 + this.particleOverhang / 2 + this.oy * R + R * 0.06;
    const t = performance.now() / 1000;
    const rigid = this.rollsRigidly;

    x.save();
    if (rigid && Math.abs(this.roll) > 0.001) {
      x.translate(cx, cy);
      x.rotate(this.roll);
      x.translate(-cx, -cy);
    }

    this.drawFins(x, R, cx, cy, t);

    x.save();
    x.translate(cx, cy);
    x.rotate(this.tilt + (rigid ? 0 : this.roll));
    x.scale(this.sx, this.sy);

    // The monitor's load and KAI Vivo's short reaction share the same input;
    // neither adds a second animation loop.
    const ringLoad = clamp((load ?? 0) + this.vivoGlow, 0, 1);
    drawKaiRing(x, {
      R, color: this.col, state: this.state, t,
      outfit: this.outfit, outfitPresence: this.outfitPresence, isMini: this.isMini,
      load: ringLoad,
    });
    drawKaiCore(x, {
      R: this.coreRadius(R), morph: this.morph, color: this.col,
      tint: this.tint, blush: this.blush, bodyColor: this.bodyColor, t,
    });
    this.paintEyes(x, R, t, rigid);
    if (this.morph > 0.05) drawKaiSlot(x, this.coreRadius(R), this.morph, this.slotH);

    x.restore();
    x.restore();

    if (this.badge && this.badgeS > 0.01 && this.morph < 0.25) {
      x.save();
      x.translate(cx, cy);
      drawKaiBadge(x, this.badge, R, this.badgeS * (this.isMini ? 1.25 : 1));
      x.restore();
    }

    for (const p of this.particles) drawKaiParticle(x, p, R, cx, cy);
  }

  /** Angular fins replace the old hands; the greet wave still drives the right one. */
  private drawFins(
    x: CanvasRenderingContext2D, R: number, cx: number, cy: number, t: number,
  ) {
    if (this.hands <= 0.01 || this.isMini || R <= 14) return;

    const core = this.coreRadius(R);
    const fw = core * 0.24 * this.hands;
    const fh = core * 0.34 * this.hands;
    const baseX = core * 1.04 * this.sx;
    const baseY = core * 0.56 * this.sy;
    const isWaving = this.waveStart > 0 && t >= this.waveStart && t < this.waveUntil;
    const cosT = Math.cos(this.tilt);
    const sinT = Math.sin(this.tilt);

    const base: RGB = this.bodyColor
      ? mixRGB(this.bodyColor, [0.06, 0.1, 0.17] as RGB, 0.45)
      : mixRGB(this.col, [0.055, 0.086, 0.15] as RGB, 0.55);
    const lit = mixRGB(base, [1, 1, 1] as RGB, 0.28);

    for (const sd of [-1, 1]) {
      let localX = sd * baseX;
      let localY = baseY;
      let rot = 0;

      if (isWaving && sd > 0) {
        const wt = t - this.waveStart;
        const rise = clamp(wt / 0.18, 0, 1);
        const riseEased = 1 - Math.pow(1 - rise, 3);
        const waveX = core * 1.1 + Math.cos(13 * wt) * 0.12 * core;
        const waveY = -core * 0.12 - Math.sin(13 * wt) * 0.28 * core;
        localX = baseX + (waveX - baseX) * riseEased;
        localY = baseY + (waveY - baseY) * riseEased;
        rot = (-0.5 + Math.sin(13 * wt) * 0.35) * riseEased;
      } else if (isWaving && sd < 0) {
        localY += Math.sin(6 * (t - this.waveStart)) * 0.08 * core;
      }

      const worldX = cx + cosT * localX - sinT * localY;
      const worldY = cy + sinT * localX + cosT * localY;

      x.save();
      x.translate(worldX, worldY);
      if (rot !== 0) x.rotate(rot);
      const g = x.createLinearGradient(-fw, -fh, fw, fh);
      g.addColorStop(0, rgba(lit));
      g.addColorStop(1, rgba(base));
      x.beginPath();
      x.moveTo(-fw * 0.8, fh * 0.9);
      x.quadraticCurveTo(-fw * 1.15, -fh * 0.2, 0, -fh);
      x.quadraticCurveTo(fw * 1.15, -fh * 0.2, fw * 0.8, fh * 0.9);
      x.closePath();
      x.fillStyle = g;
      x.fill();
      x.restore();
    }
  }

  private paintEyes(
    x: CanvasRenderingContext2D, R: number, t: number, rigid: boolean,
  ) {
    let shape: EyeShape = this.eyeOverride ?? this.cfg.eye;
    if (
      this.isDancing && this.dancingLevel > 0.15 && !this.isMini &&
      (this.state === "idle" || this.state === "finished")
    ) shape = "happy";
    if (this.morph > 0.5) {
      if (this.isChewing) shape = "happy";
      else if (this.slotHTarget > 0.05 || this.slotH > 0.1) shape = "cup";
    }

    const core = this.coreRadius(R);
    x.save();
    kaiCorePath(x, core, this.morph);
    x.clip();
    x.fillStyle = INK;
    x.strokeStyle = INK;

    for (const sd of [-1, 1]) {
      const eyeYaw = sd * EYE_SP + this.yaw;
      // The rigid roll turns the whole character; the eyes must not roll again.
      let eyePitch = EYE_P + this.pitch + (rigid ? 0 : this.roll);
      eyePitch = ((eyePitch + Math.PI) % TWO_PI + TWO_PI) % TWO_PI - Math.PI;
      const cp = Math.cos(eyePitch);
      if (Math.cos(eyeYaw) * cp <= 0.04) continue;

      const ex = Math.sin(eyeYaw) * cp * core * 0.92;
      const ey = -Math.sin(eyePitch) * core * 0.78 + (this.morph > 0 ? core * 0.13 * this.morph : 0);
      const fx = lerp(Math.max(0.18, Math.cos(eyeYaw)), 1, this.morph * 0.7);
      const fy = lerp(Math.max(0.18, cp), 1, this.morph * 0.7);
      const mult = this.isMini ? 1.9 : 1;
      const ew = core * EYE_W * this.es * mult;
      const eh = core * EYE_H * this.es * mult;

      x.save();
      x.translate(ex, ey);
      x.scale(fx, fy);
      drawKaiEyeShape(x, shape, ew, eh, sd, INK, this.open, t);
      x.restore();
    }
    x.restore();
  }

  override applyDance(x: CanvasRenderingContext2D, W: number, H: number) {
    if (this.dancingLevel <= 0.001) return;
    const R = W * 0.3;
    const px = W / 2 + this.ox * R;
    const py = H / 2 + this.particleOverhang / 2 + this.oy * R + R * 0.06 + this.coreRadius(R);
    const d = danceTransform(performance.now() / 1000, this.dancingLevel, R);
    x.translate(px + d.dx, py + d.dy);
    x.rotate(d.rotate);
    x.scale(d.sx, d.sy);
    x.translate(-px, -py);
  }
}
