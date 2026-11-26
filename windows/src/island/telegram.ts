// Telegram's reports → the page (src-tauri/src/telegram). A new message lights
// the pill with the conversation's name (never the text), KAI smiles and the
// "pop" sound plays — once for a burst — and the pill goes back to idle a minute later.

import { Bridge, onEvent } from "../core/bridge";
import { Sound } from "../core/sound";
import { State } from "../core/state";
import { Telegram, TELEGRAM_ID, type TgIslandView, type TgPillEvent } from "../core/telegram";
import type { BotEmoteName } from "../core/layout";

export interface TelegramHost {
  reveal(): void;
  emote(name: BotEmoteName): void;
}

const ANNOUNCE_GAP_MS = 4_000;
const RESET_AFTER_MS = 60_000;

let lastAnnounce = -Infinity;
let resetTimer: number | null = null;

export function registerTelegramHandlers(island: TelegramHost) {
  void onEvent<TgIslandView>("telegram", applyTelegram);
  void onEvent<TgPillEvent>("telegram-pill", (e) => handlePillEvent(island, e));
  void Bridge.telegramIsland().then((view) => {
    if (view) applyTelegram(view);
  });
}

function task() {
  return State.tasks.find((x) => x.id === TELEGRAM_ID);
}

export function applyTelegram(view: TgIslandView) {
  Telegram.view = view;
  State.notify();
}

export function handlePillEvent(island: TelegramHost, e: TgPillEvent, now = performance.now()) {
  const t = task();
  if (!t) return;
  if (!e.name && e.quiet) {
    // Turning the mode off: withdraw the badge.
    if (resetTimer != null) window.clearTimeout(resetTimer);
    resetTimer = null;
    t.state = "idle";
    t.steps = [];
    t.stepIndex = 0;
    t.pillBadge = null;
    State.notify();
    return;
  }
  if (!e.name || State.paused) return;
  t.state = "finished";
  t.steps = [e.name];
  t.stepIndex = 0;
  if (State.focusId !== TELEGRAM_ID) t.pillBadge = "finished";
  if (now - lastAnnounce > ANNOUNCE_GAP_MS) {
    lastAnnounce = now;
    island.emote("happy");
    Sound.play("pop");
  }
  island.reveal();
  if (resetTimer != null) window.clearTimeout(resetTimer);
  resetTimer = window.setTimeout(() => {
    resetTimer = null;
    const x = task();
    if (!x || x.state !== "finished") return;
    x.state = "idle";
    x.steps = [];
    x.stepIndex = 0;
    if (x.pillBadge === "finished") x.pillBadge = null;
    State.notify();
  }, RESET_AFTER_MS);
  State.notify();
}
