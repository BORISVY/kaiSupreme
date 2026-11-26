// KAI Vivo — event → reaction, kept pure so it can be tested without a canvas.
// It only picks from the character's existing emotes and particles; it never
// answers a permission, changes a setting or starts a poll.

import type { BotEmoteName } from "./layout";

export const VIVO_EVENTS = [
  "wake", "permission", "finished", "error", "reminder", "music", "focus", "theme",
] as const;
export type VivoEvent = (typeof VIVO_EVENTS)[number];

export interface VivoReaction {
  emote: BotEmoteName | null;
  particles: readonly ("heart" | "star" | "spark" | "sweat" | "z")[];
  /** 0…1, added to the ring's existing motion for a moment. */
  glow: number;
  /** Milliseconds the emote and the glow last. */
  durationMs: number;
}

const none: VivoReaction = { emote: null, particles: [], glow: 0, durationMs: 0 };

/**
 * Permission requests deliberately get light only: an emote would cover the
 * approval eyes, and nothing here may make a request look less urgent.
 */
export function vivoReaction(event: VivoEvent): VivoReaction {
  switch (event) {
    case "wake":
      return { emote: "wink", particles: ["spark"], glow: 0.35, durationMs: 1100 };
    case "permission":
      return { emote: null, particles: ["spark"], glow: 0.55, durationMs: 1400 };
    case "finished":
      return { emote: "proud", particles: ["star"], glow: 0.7, durationMs: 1800 };
    case "error":
      return { emote: "annoyed", particles: [], glow: 0.45, durationMs: 900 };
    case "reminder":
      return { emote: "surprised", particles: ["spark"], glow: 0.5, durationMs: 1200 };
    case "music":
      return { emote: "happy", particles: ["heart"], glow: 0.45, durationMs: 1500 };
    case "focus":
      return { emote: null, particles: ["star"], glow: 0.4, durationMs: 1000 };
    case "theme":
      return { emote: "love", particles: ["spark"], glow: 0.8, durationMs: 1600 };
    default:
      return none;
  }
}

/**
 * A reaction fades back to the shipped ring motion. Linear decay is enough:
 * the ring already has its own easing, and this must always reach exactly 0 so
 * the island's frame loop can go back to 0 % CPU.
 */
export function decayGlow(value: number, dt: number, durationMs: number): number {
  if (value <= 0 || durationMs <= 0) return 0;
  return Math.max(0, value - (dt * 1000) / durationMs);
}
