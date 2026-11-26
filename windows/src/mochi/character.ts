// KAI — one seam for the animated character.
//
// The app uses the same character in seven places: the island (and its closed
// bar), the desktop window, the mini bots, the hub walkers, the dictation pill
// and the weekly-recap share image. Until now every one of them constructed a
// `BotEngine` directly. This module owns that decision instead.
//
// `CharacterRenderer` is deliberately the *surface those callers already use*:
// the existing states, emotes, eye shapes, badges and sound names are contracts,
// not things to redesign. The factory now returns `KaiCharacter`, which reuses
// the engine's simulation and replaces only the drawing — no caller, pill,
// card, Settings view, chat, integration or Tauri command/event was touched.

import type { BotEmoteName, BotStateName } from "../core/layout";
import type { VivoEvent } from "../core/kai-vivo";
import type { EyeShape, RGB } from "./engine";
import { KaiCharacter } from "./kai/renderer";
import type { Outfit } from "./wardrobe";

export interface CharacterRenderer {
  // Layout / appearance knobs the callers already set.
  isMini: boolean;
  bodyColor: RGB | null;
  particleOverhang: number;
  /** Fired when three slaps land inside 1.7 s (→ dizzy + confused view). */
  onDizzy: (() => void) | null;

  // Eyes and emotes are the existing contracts — never redefined here.
  permanentEye: EyeShape | null;
  eyeOverride: EyeShape | null;
  eyeOverrideUntil: number;
  tgEs: number;

  // Morph / mouth spring, read and written by the island's drop sequence.
  readonly morph: number;
  slotHTarget: number;
  slotH: number;
  slotHVel: number;

  // Gaze.
  lookX: number;
  lookY: number;

  // States and emotions (same names as core/layout.ts).
  setState(next: BotStateName, force?: boolean): void;
  setPermanentEmote(emote: BotEmoteName | null): void;
  triggerEmote(emote: BotEmoteName, duration?: number): void;
  /** KAI Vivo: a short reaction to a visible event, never an approval. */
  react(event: VivoEvent): void;
  clearVivo(): void;
  setOutfit(next: Outfit, animated?: boolean): void;
  setDancing(dancing: boolean): void;
  setUpdateHint(color: RGB | null): void;
  readonly showsUpdateHint: boolean;

  // Interactions.
  blink(): void;
  squash(): void;
  gulp(): void;
  slap(): void;
  greet(): void;
  animateMorph(target: number, durationMs?: number): void;
  resetMorph(): void;

  // The frame loop relies on `busy` to stop requesting frames when idle —
  // that is what keeps the island at 0 % CPU while hidden.
  readonly busy: boolean;
  update(dt: number): void;
  applyDance(ctx: CanvasRenderingContext2D, W: number, H: number): void;
  /** `load` (0…1) only modulates the existing energy ring; never an emotion. */
  draw(ctx: CanvasRenderingContext2D, W: number, H: number, load?: number): void;
}

/** The single place that decides which character implementation is in use. */
export function createCharacter(): CharacterRenderer {
  return new KaiCharacter();
}
