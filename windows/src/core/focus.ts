// KAI's focus: Pomodoro, quiet hours and meeting detection.
//
// The clock is read here, from the wall clock, only while the island is open.
// No interval, polling or microphone ever runs while it is closed. Rust owns
// the file (`kai-focus.json`) and answers commands; this page only renders and
// decides when KAI should be discreet. Agent permission requests are never
// silenced by any of it.

import { Bridge, type FocusState, type FocusUpdate } from "./bridge";
import { Sound } from "./sound";
import { State } from "./state";

function fresh(): FocusState {
  return {
    pomodoro: {
      phase: "work", running: false, endsAt: 0, remainingMs: 25 * 60_000,
      workMinutes: 25, breakMinutes: 5,
    },
    quietHours: { enabled: false, start: "22:00", end: "07:00" },
    meetingDetection: false,
  };
}

/** Minutes past midnight, or null for a time Rust would have rejected anyway. */
function minuteOf(text: string): number | null {
  const m = /^(\d{2}):(\d{2})$/.exec(text);
  if (!m) return null;
  const hour = Number(m[1]);
  const minute = Number(m[2]);
  if (hour > 23 || minute > 59) return null;
  return hour * 60 + minute;
}

/** Quiet hours can cross midnight; identical start and end mean all day off. */
export function inQuietWindow(now: Date, start: string, end: string): boolean {
  const from = minuteOf(start);
  const to = minuteOf(end);
  if (from == null || to == null || from === to) return false;
  const at = now.getHours() * 60 + now.getMinutes();
  return from < to ? at >= from && at < to : at >= from || at < to;
}

/** `mm:ss` for the overlay. A phase never lasts more than 120 minutes. */
export function clockLeft(ms: number): string {
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(seconds / 60);
  return `${String(minutes).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
}

/** Running phases use the absolute end Rust saved; paused ones use what is left. */
export function remainingMs(state: FocusState, now = Date.now()): number {
  const p = state.pomodoro;
  return Math.max(0, p.running ? p.endsAt - now : p.remainingMs);
}

export const Focus = {
  state: fresh(),
  /** Local clock, refreshed only on an open/interaction. */
  quiet: false,
  /** Front app, asked only while the island is visible. */
  meeting: false,

  get hushed(): boolean {
    return this.quiet || this.meeting;
  },

  async load() {
    const value = await Bridge.kaiFocusState();
    if (value) this.state = value;
    this.refreshClock();
    return this.state;
  },

  refreshClock(now = new Date()) {
    const q = this.state.quietHours;
    const quiet = q.enabled && inQuietWindow(now, q.start, q.end);
    if (quiet !== this.quiet) {
      this.quiet = quiet;
      State.notify();
    }
  },

  /** `visible === false` clears a detected meeting without calling Rust at all. */
  async refresh(visible: boolean) {
    this.refreshClock();
    if (!visible || !this.state.meetingDetection) {
      if (this.meeting) {
        this.meeting = false;
        State.notify();
      }
      return;
    }
    const value = await Bridge.kaiMeetingVisible();
    const meeting = value === true;
    if (meeting !== this.meeting) {
      this.meeting = meeting;
      State.notify();
    }
  },

  async update(patch: FocusUpdate) {
    const value = await Bridge.kaiFocusUpdate(patch);
    if (value) this.state = value;
    await this.refresh(State.mode !== "hidden");
    State.notify();
    return this.state;
  },
};

/** Work events go quiet; a click of the user's own still makes its usual tick. */
export function quietSound(name: string) {
  if (!Focus.hushed) Sound.play(name);
}

/** Only positive work badges are held back; clearing one always goes through. */
export function quietBadge(set: () => void) {
  if (!Focus.hushed) set();
}

/** Monday 00:00 local time — the week the user sees on their own calendar. */
export function weekStart(now: number): number {
  const d = new Date(now);
  const monday = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  monday.setDate(monday.getDate() - ((d.getDay() + 6) % 7));
  return monday.getTime();
}

/** Sums completed work phases from Rust's local store; no polling or network. */
export function focusMinutesThisWeek(
  sessions: NonNullable<FocusState["sessions"]> | undefined,
  now: number,
): number {
  if (!sessions?.length) return 0;
  const from = weekStart(now);
  return sessions
    .filter((s) => s.endedAt >= from && s.endedAt <= now)
    .reduce((sum, s) => sum + Math.max(0, Math.min(120, s.minutes)), 0);
}
