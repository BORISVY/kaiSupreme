// Settings → Focus timer. The same file and the same commands as the island's
// overlay (`core/focus.ts`), drawn in the settings window so the timer is easy
// to find. No second store: Rust owns kai-focus.json and the wall clock is read
// here only while this page is on screen.

import { Bridge, onEvent, type FocusState, type FocusUpdate } from "../core/bridge";
import { Focus, clockLeft, inQuietWindow, remainingMs } from "../core/focus";
import { t } from "../i18n/i18n";
import { clear, h } from "../views/dom";

let state: FocusState | null = null;
let mounted = false;
let visible = true;
let tick: number | undefined;
let stopVisibility: (() => void) | null = null;
let redraw: (() => void) | null = null;

async function reload() {
  const fresh = await Bridge.kaiFocusState();
  if (fresh) state = fresh;
}

async function update(patch: FocusUpdate) {
  const fresh = await Bridge.kaiFocusUpdate(patch);
  if (fresh) state = fresh;
  redraw?.();
}

function stopTick() {
  if (tick != null) {
    window.clearInterval(tick);
    tick = undefined;
  }
}

function startTick() {
  if (!mounted || !visible || tick != null) return;
  tick = window.setInterval(() => {
    if (!mounted || !visible) {
      stopTick();
      return;
    }
    const current = state ?? Focus.state;
    if (current.pomodoro.running && remainingMs(current) <= 0) {
      // Rust catches an overdue phase up on the next read; never locally.
      void reload().then(() => redraw?.());
      return;
    }
    redraw?.();
  }, 1000);
}

/** Called when the settings page changes. The 1 s tick dies with the page. */
export function disposeFocus() {
  mounted = false;
  stopTick();
  stopVisibility?.();
  stopVisibility = null;
  redraw = null;
}

export function focusSection(): HTMLElement {
  disposeFocus();
  mounted = true;
  visible = true;

  const body = h("div", { class: "kai-focus-settings-body" });
  const section = h(
    "section",
    { class: "kai-focus-settings", "data-anchor": "focus.timer" },
    h("h2", {}, h("span", { text: t("Focus timer") })),
    body,
  );

  redraw = () => {
    const s = state ?? Focus.state;
    const p = s.pomodoro;
    const quiet = s.quietHours.enabled && inQuietWindow(new Date(), s.quietHours.start, s.quietHours.end);

    const button = (label: string, patch: FocusUpdate, cls = "") =>
      h("button", { class: cls, type: "button", text: label, onclick: () => void update(patch) });
    const stepper = (label: string, minutes: number, key: "workMinutes" | "breakMinutes") =>
      h(
        "div",
        { class: "row" },
        h("label", { text: label }),
        h("button", {
          type: "button",
          text: "−",
          onclick: () => void update(key === "workMinutes"
            ? { workMinutes: Math.max(1, minutes - 1) }
            : { breakMinutes: Math.max(1, minutes - 1) }),
        }),
        h("span", { class: "kai-focus-settings-minutes", text: String(minutes) }),
        h("button", {
          type: "button",
          text: "+",
          onclick: () => void update(key === "workMinutes"
            ? { workMinutes: Math.min(120, minutes + 1) }
            : { breakMinutes: Math.min(120, minutes + 1) }),
        }),
      );

    clear(body);
    body.append(
      h("div", { class: "kai-focus-settings-clock" },
        h("div", { class: "kai-focus-settings-time", text: clockLeft(remainingMs(s)) }),
        h("div", {
          class: "kai-focus-settings-phase",
          text: p.phase === "break" ? t("Break time") : t("Focus time"),
        }),
      ),
      h("div", {
        class: "kai-focus-settings-status",
        text: quiet ? t("KAI is quiet now") : t("Agent requests still show"),
      }),
      h("div", { class: "row" },
        button(p.running ? t("Pause") : t("Start"), { action: p.running ? "pause" : "start" }, "primary"),
        button(t("Skip"), { action: "skip" }),
        button(t("Reset"), { action: "reset" }),
      ),
      stepper(t("Focus time"), p.workMinutes, "workMinutes"),
      stepper(t("Break time"), p.breakMinutes, "breakMinutes"),
      h("div", { class: "row" },
        h("label", { text: t("Quiet hours") }),
        h("button", {
          class: s.quietHours.enabled ? "switch on" : "switch",
          type: "button",
          "aria-pressed": s.quietHours.enabled,
          onclick: () => void update({ quietEnabled: !s.quietHours.enabled }),
        }),
      ),
      h("div", { class: "row" },
        h("label", { text: t("Meeting detection") }),
        h("button", {
          class: s.meetingDetection ? "switch on" : "switch",
          type: "button",
          "aria-pressed": s.meetingDetection,
          onclick: () => void update({ meetingDetection: !s.meetingDetection }),
        }),
      ),
    );
  };

  void reload().then(() => { if (mounted) redraw?.(); });
  startTick();
  void onEvent<boolean>("hub-visible", (shown) => {
    visible = shown;
    if (shown) startTick();
    else stopTick();
  }).then((unlisten) => {
    if (!mounted) unlisten();
    else stopVisibility = unlisten;
  });

  return section;
}
