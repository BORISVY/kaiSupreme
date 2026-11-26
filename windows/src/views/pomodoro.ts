// KAI's Pomodoro tab — the focus timer in the island's main navigation.
//
// It is the same store and the same commands as the palette overlay and the
// Settings page: Rust owns `%APPDATA%\Coucou\kai-focus.json`, this card only
// renders it. The countdown is driven by the island's rAF `tick`, so it runs
// while this tab is on screen and leaves no interval behind when it is not.

import { h } from "./dom";
import { Focus, clockLeft, remainingMs } from "../core/focus";
import { Sound } from "../core/sound";
import { t, tl, type Msg } from "../i18n/i18n";
import type { ViewHost } from "./views";

export function buildPomodoro(): ViewHost {
  let reloading = false;

  const status = h("div", { class: "kai-focus-status" });
  const time = h("div", { class: "kai-focus-time" });
  const phase = h("div", { class: "kai-focus-phase" });

  const button = (label: string | Msg, run: () => void, cls = ""): HTMLElement =>
    h(
      "button",
      {
        class: cls ? `kai-focus-btn ${cls}` : "kai-focus-btn",
        type: "button",
        onclick: () => {
          Sound.play("tick");
          run();
        },
      },
      h("span", { text: label }),
    );

  const act = (patch: Parameters<typeof Focus.update>[0]) =>
    void Focus.update(patch).then(draw);

  const start = button("", () => {
    const running = Focus.state.pomodoro.running;
    act({ action: running ? "pause" : "start" });
  }, "primary");
  const skip = button(tl("Skip"), () => act({ action: "skip" }));
  const reset = button(tl("Reset"), () => act({ action: "reset" }));

  const stepper = (label: string | Msg, key: "workMinutes" | "breakMinutes", value: () => number) => {
    const shown = h("b", { text: "0" });
    const minus = button("−", () => {
      const next = Math.max(1, value() - 1);
      act(key === "workMinutes" ? { workMinutes: next } : { breakMinutes: next });
    });
    const plus = button("+", () => {
      const next = Math.min(120, value() + 1);
      act(key === "workMinutes" ? { workMinutes: next } : { breakMinutes: next });
    });
    const row = h(
      "div",
      { class: "kai-focus-row" },
      h("span", { text: label }),
      h("div", { class: "kai-focus-step" }, minus, shown, plus),
    );
    return { row, shown };
  };
  const work = stepper(tl("Focus time"), "workMinutes", () => Focus.state.pomodoro.workMinutes);
  const rest = stepper(tl("Break time"), "breakMinutes", () => Focus.state.pomodoro.breakMinutes);

  const quiet = button(tl("Quiet hours"), () =>
    act({ quietEnabled: !Focus.state.quietHours.enabled }));
  const meeting = button(tl("Meeting detection"), () =>
    act({ meetingDetection: !Focus.state.meetingDetection }));

  const el = h(
    "div",
    { class: "view" },
    h(
      "div",
      { class: "card wash pomodoro-card" },
      h(
        "div",
        { class: "pomodoro-head" },
        h("b", { text: tl("Pomodoro") }),
        h("span", { class: "pomodoro-note", text: tl("Focus timer") }),
      ),
      h(
        "div",
        { class: "pomodoro-body" },
        h("div", { class: "pomodoro-left" }, status, time, phase),
        h(
          "div",
          { class: "pomodoro-right" },
          h("div", { class: "kai-focus-actions" }, start, skip, reset),
          work.row,
          rest.row,
          h("div", { class: "kai-focus-toggles" }, quiet, meeting),
        ),
      ),
    ),
  );
  (el.querySelector(".card") as HTMLElement).style.setProperty(
    "--wash",
    "rgba(99,102,241,0.45)",
  );

  /** Buttons are never rebuilt: a click must survive a mouse-down/up pair. */
  function draw() {
    const p = Focus.state.pomodoro;
    status.textContent = Focus.meeting
      ? t("A meeting is open")
      : Focus.quiet
        ? t("KAI is quiet now")
        : t("Agent requests still show");
    time.textContent = clockLeft(remainingMs(Focus.state));
    phase.textContent = p.phase === "break" ? t("Break time") : t("Focus time");
    (start.firstChild as HTMLElement).textContent = p.running ? t("Pause") : t("Start");
    el.classList.toggle("running", p.running);
    work.shown.textContent = String(p.workMinutes);
    rest.shown.textContent = String(p.breakMinutes);
    for (const [node, on] of [
      [quiet, Focus.state.quietHours.enabled],
      [meeting, Focus.state.meetingDetection],
    ] as const) {
      node.classList.toggle("on", on);
      node.setAttribute("aria-pressed", String(on));
    }
  }

  draw();

  return {
    el,
    show() {
      reloading = false;
      // Load first: a meeting is only asked about once the file says whether
      // detection is on, and only while this tab is on screen.
      void Focus.load().then(async () => {
        draw();
        await Focus.refresh(true);
        draw();
      });
    },
    sync() {
      draw();
    },
    /** Only the island's visible tab drives the seconds; no interval is kept. */
    tick(_nowMs: number) {
      const p = Focus.state.pomodoro;
      const left = remainingMs(Focus.state);
      const label = clockLeft(left);
      if (time.textContent !== label) time.textContent = label;
      if (p.running && left <= 0 && !reloading) {
        reloading = true;
        // Rust moves an overdue phase on at the next read, never locally.
        void Focus.load().then(draw).finally(() => {
          reloading = false;
        });
      }
      return p.running;
    },
  };
}
