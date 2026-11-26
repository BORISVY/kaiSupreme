// A new "Today" tab: the day's calls, reminders, waiting requests, focus,
// Spotify and mentions in one place. It only reads what the rest of the island
// already has, plus two on-demand reads (the digest and the reminders file).
// Nothing here polls, and permission requests are never hidden or answered.

import { h, clear } from "./dom";
import { Bridge, type DigestView, type ReminderView } from "../core/bridge";
import { readBookings, dayKey } from "../core/calendar";
import { Focus, clockLeft, focusMinutesThisWeek, remainingMs } from "../core/focus";
import { FlowBridge, type FlowPrefs } from "../core/flow";
import { language, t, tl } from "../i18n/i18n";
import { Sound } from "../core/sound";
import { Spotify } from "../core/spotify";
import { State } from "../core/state";
import { WhatsApp } from "../core/whatsapp";
import type { ViewActions } from "./views";
import type { ViewHost } from "./views";

export function buildHoje(actions: ViewActions): ViewHost {
  let digest: DigestView | null = null;
  let reminders: ReminderView[] = [];
  let prefs: FlowPrefs | null = null;
  let baseHidePill = false;
  let hidingPills = false;
  let loading = false;

  const date = h("div", { class: "hoje-date" });
  const calendar = h("div", { class: "hoje-rows" });
  const reminderRows = h("div", { class: "hoje-rows" });
  const approvals = h("div", { class: "hoje-rows" });
  const focus = h("div", { class: "hoje-focus" });
  const spotify = h("div", { class: "hoje-spotify" });
  const mentions = h("div", { class: "hoje-rows" });

  const openApproval = h("button", { class: "hoje-action", type: "button" }, h("span", { text: tl("Open") }));
  openApproval.addEventListener("click", () => {
    const req = State.pendingApproval;
    if (!req) return;
    actions.setFocus(req.pillId);
    actions.setView(req.questions ? "question" : "approval");
  });

  const openCalendar = h("button", { class: "hoje-action", type: "button" }, h("span", { text: t("Calendar") }));
  openCalendar.addEventListener("click", () => {
    actions.setFocus("integration_calcom");
    actions.setView("overview");
  });

  const openMentions = h("button", { class: "hoje-action", type: "button" }, h("span", { text: t("Mentions") }));
  openMentions.addEventListener("click", () => {
    actions.setFocus("integration_whatsapp");
    actions.setView("overview");
  });

  const hideBtn = h("button", { class: "hoje-toggle", type: "button" }, h("span", { text: tl("Less distractions") }));
  hideBtn.addEventListener("click", () => {
    if (!prefs) return;
    hidingPills = !hidingPills;
    void FlowBridge.setPrefs({ ...prefs, hidePill: hidingPills || baseHidePill });
    Sound.play("tick");
    draw();
  });

  const pauseBtn = h("button", { class: "hoje-toggle", type: "button" }, h("span", { text: tl("Pause Spotify") }));
  pauseBtn.addEventListener("click", () => {
    if (!Spotify.state.playing) return;
    void Bridge.spotifyControl("playPause");
    Sound.play("tick");
    draw();
  });

  const el = h(
    "div",
    { class: "view" },
    h(
      "div",
      { class: "card wash hoje-card" },
      h("div", { class: "hoje-head" }, h("b", { text: tl("Today") }), date),
      h(
        "div",
        { class: "hoje-grid" },
        h("section", { class: "hoje-section" }, h("b", { text: t("Calendar") }), calendar, openCalendar),
        h("section", { class: "hoje-section" }, h("b", { text: t("Reminders") }), reminderRows),
        h("section", { class: "hoje-section" }, h("b", { text: t("Approvals") }), approvals, openApproval),
        h("section", { class: "hoje-section" }, h("b", { text: t("Focus") }), focus, pauseBtn, hideBtn),
        h("section", { class: "hoje-section wide" }, h("b", { text: t("Spotify") }), spotify),
        h("section", { class: "hoje-section wide" }, h("b", { text: t("Mentions") }), mentions, openMentions),
      ),
    ),
  );
  (el.querySelector(".card") as HTMLElement).style.setProperty("--wash", "rgba(99,102,241,0.42)");

  const short = (text: string, size = 54) => text.length > size ? `${text.slice(0, size - 1)}…` : text;
  const time = (dateMs: number) => new Date(dateMs).toLocaleTimeString(language(), { hour: "2-digit", minute: "2-digit" });

  function drawCalendar() {
    clear(calendar);
    const bookings = readBookings(State.integrations.integration_calcom?.data.bookings);
    const today = bookings?.filter((b) => dayKey(b.start) === dayKey(new Date())) ?? [];
    if (!today.length) {
      calendar.append(h("div", { class: "hoje-empty", text: t("No calls scheduled") }));
      return;
    }
    for (const b of today.slice(0, 2)) {
      calendar.append(h("div", { class: "hoje-row" },
        h("span", { class: "hoje-time", text: time(b.start.getTime()) }),
        h("span", { class: "hoje-text", text: short(b.title || t("Meeting")) })));
    }
  }

  function drawReminders() {
    clear(reminderRows);
    if (!reminders.length) {
      reminderRows.append(h("div", { class: "hoje-empty", text: t("No reminders") }));
      return;
    }
    const now = Date.now();
    for (const r of reminders.slice(0, 3)) {
      const mins = Math.max(0, Math.ceil((r.due - now) / 60_000));
      reminderRows.append(h("div", { class: "hoje-row" },
        h("span", { class: "hoje-text", text: short(r.message) }),
        h("span", { class: "hoje-time", text: `${mins} ${t("min")}` })));
    }
  }

  function drawApprovals() {
    clear(approvals);
    const req = State.pendingApproval;
    if (!req) {
      approvals.append(h("div", { class: "hoje-empty", text: t("Nothing waiting") }));
      openApproval.style.display = "none";
      return;
    }
    openApproval.style.display = "";
    approvals.append(h("div", { class: "hoje-row" },
      h("span", { class: "hoje-text", text: short(req.who || req.tool || req.command) })));
  }

  function drawFocus() {
    clear(focus);
    const s = Focus.state;
    focus.append(
      h("div", { class: "hoje-clock", text: clockLeft(remainingMs(s)) }),
      h("div", { class: "hoje-row" },
        h("span", { text: s.pomodoro.phase === "break" ? t("Break time") : t("Focus time") }),
        h("span", { class: "hoje-dim", text: `${t("This week")} · ${focusMinutesThisWeek(s.sessions, Date.now())} ${t("min")}` })),
    );
    if (digest) {
      focus.append(h("div", { class: "hoje-dim", text: `${t("Summary")} · ${digest.unread} ${t("Unread")}` }));
    }
  }

  function drawSpotify() {
    clear(spotify);
    const s = Spotify.state;
    if (!s.playing || !s.track) {
      spotify.append(h("div", { class: "hoje-empty", text: t("Spotify") }));
      return;
    }
    spotify.append(h("div", { class: "hoje-row" },
      h("span", { class: "hoje-text", text: short(s.track.title) }),
      h("span", { class: "hoje-dim", text: short(s.track.artist, 28) })));
  }

  function drawMentions() {
    clear(mentions);
    const found = WhatsApp.view.conversations
      .flatMap((c) => c.messages.map((m) => ({ c, m })))
      .filter(({ m }) => m.mentionsMe && !m.fromMe)
      .sort((a, b) => b.m.date - a.m.date)
      .slice(0, 2);
    if (!found.length) {
      mentions.append(h("div", { class: "hoje-empty", text: t("No mentions") }));
      openMentions.style.display = "none";
      return;
    }
    openMentions.style.display = "";
    for (const { m } of found) {
      mentions.append(h("div", { class: "hoje-row" },
        h("span", { class: "hoje-text", text: `${short(m.senderName || m.chat, 18)}: ${short(m.text)}` })));
    }
  }

  function draw() {
    date.textContent = new Date().toLocaleDateString(language(), { weekday: "long", day: "numeric", month: "long" });
    drawCalendar();
    drawReminders();
    drawApprovals();
    drawFocus();
    drawSpotify();
    drawMentions();
    hideBtn.classList.toggle("on", hidingPills);
    hideBtn.setAttribute("aria-pressed", String(hidingPills));
    pauseBtn.disabled = !Spotify.state.playing;
  }

  draw();

  return {
    el,
    show() {
      if (loading) return;
      loading = true;
      void Promise.all([
        Bridge.kaiDigest().then((value) => { if (value) digest = value; }).catch(() => {}),
        Bridge.kaiRemindersList().then((value) => { if (value) reminders = value; }).catch(() => {}),
        Focus.load().catch(() => {}),
        FlowBridge.status().then((status) => {
          if (!status?.prefs) return;
          prefs = status.prefs;
          baseHidePill = status.prefs.hidePill;
          hidingPills = false;
        }).catch(() => {}),
      ]).finally(() => { loading = false; draw(); });
    },
    sync() { draw(); },
    /** Only the visible Today tab drives the seconds; no interval is kept. */
    tick(_nowMs: number) {
      const p = Focus.state.pomodoro;
      const label = clockLeft(remainingMs(Focus.state));
      const node = focus.querySelector(".hoje-clock");
      if (node && node.textContent !== label) node.textContent = label;
      return p.running;
    },
  };
}
