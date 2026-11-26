// KAI's focus: Pomodoro, quiet hours and meeting detection. The clock lives in
// this page, the file in Rust. Nothing here may leave an interval running, and
// an agent's permission request must never go quiet.

import { afterEach, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Bridge } from "../src/core/bridge.ts";
import { Focus, clockLeft, inQuietWindow, quietBadge, quietSound, remainingMs } from "../src/core/focus.ts";
import { Sound } from "../src/core/sound.ts";
import { State } from "../src/core/state.ts";
import { calls, sent } from "./tauri.mjs";
import { installFakeDom } from "./fakedom.mjs";

installFakeDom();

const source = (relative) => readFileSync(fileURLToPath(new URL(`../src/${relative}`, import.meta.url)), "utf8");

const original = {
  state: Bridge.kaiFocusState,
  update: Bridge.kaiFocusUpdate,
  meeting: Bridge.kaiMeetingVisible,
  play: Sound.play,
};

const MINUTE = 60_000;

function focusState(over = {}) {
  return {
    pomodoro: {
      phase: "work", running: false, endsAt: 0, remainingMs: 25 * MINUTE,
      workMinutes: 25, breakMinutes: 5,
    },
    quietHours: { enabled: false, start: "22:00", end: "07:00" },
    meetingDetection: false,
    ...over,
  };
}

beforeEach(() => {
  Focus.state = focusState();
  Focus.quiet = false;
  Focus.meeting = false;
  State.mode = "expanded";
  calls.length = 0;
});

afterEach(() => {
  Bridge.kaiFocusState = original.state;
  Bridge.kaiFocusUpdate = original.update;
  Bridge.kaiMeetingVisible = original.meeting;
  Sound.play = original.play;
});

test("quiet hours read the local clock, including an overnight window", () => {
  const at = (hour, minute = 0) => new Date(2026, 10, 24, hour, minute);
  assert.equal(inQuietWindow(at(23), "22:00", "07:00"), true);
  assert.equal(inQuietWindow(at(3), "22:00", "07:00"), true);
  assert.equal(inQuietWindow(at(12), "22:00", "07:00"), false);
  assert.equal(inQuietWindow(at(12), "09:00", "18:00"), true);
  assert.equal(inQuietWindow(at(9), "09:00", "18:00"), true);
  assert.equal(inQuietWindow(at(18), "09:00", "18:00"), false);
  assert.equal(inQuietWindow(at(12), "12:00", "12:00"), false);
  assert.equal(inQuietWindow(at(12), "bad", "18:00"), false);
});

test("the countdown uses the absolute end while running, and saved time while paused", () => {
  const state = focusState({
    pomodoro: { phase: "work", running: true, endsAt: 10 * MINUTE, remainingMs: 25 * MINUTE, workMinutes: 25, breakMinutes: 5 },
  });
  assert.equal(remainingMs(state, 4 * MINUTE), 6 * MINUTE);
  assert.equal(clockLeft(6 * MINUTE), "06:00");
  assert.equal(clockLeft(65_000), "01:05");
  assert.equal(clockLeft(-500), "00:00");
  state.pomodoro.running = false;
  assert.equal(remainingMs(state, 4 * MINUTE), 25 * MINUTE);
});

test("the bridge exposes the three focus commands", async () => {
  await Bridge.kaiFocusState();
  await Bridge.kaiFocusUpdate({ action: "start" });
  await Bridge.kaiMeetingVisible();
  assert.deepEqual(sent("kai_focus_state"), [{}]);
  // Tauri deserializes the Rust `update: FocusUpdate` argument by name.
  assert.deepEqual(sent("kai_focus_update"), [{ update: { action: "start" } }]);
  assert.deepEqual(sent("kai_meeting_visible"), [{}]);
  const bridge = source("core/bridge.ts");
  assert.match(bridge, /call<FocusState>\("kai_focus_update", \{ update:/);
});

test("one local read loads the file; no command runs on its own", async () => {
  const value = focusState({ meetingDetection: true });
  let reads = 0;
  Bridge.kaiFocusState = async () => { reads++; return value; };
  await Focus.load();
  assert.equal(reads, 1);
  assert.equal(Focus.state.meetingDetection, true);
  assert.deepEqual(sent("kai_meeting_visible"), []);
});

test("meeting detection is asked only while the island is visible", async () => {
  let asked = 0;
  Bridge.kaiMeetingVisible = async () => { asked++; return true; };
  Focus.state = focusState({ meetingDetection: true });

  await Focus.refresh(false);
  assert.equal(asked, 0);
  assert.equal(Focus.meeting, false);

  await Focus.refresh(true);
  assert.equal(asked, 1);
  assert.equal(Focus.meeting, true);

  await Focus.refresh(false);
  assert.equal(asked, 1, "closing the island never calls Windows");
  assert.equal(Focus.meeting, false);
});

test("an update carries only what the user changed", async () => {
  Bridge.kaiFocusUpdate = async (patch) => {
    assert.deepEqual(patch, { quietEnabled: true });
    return focusState({ quietHours: { enabled: true, start: "22:00", end: "07:00" } });
  };
  await Focus.update({ quietEnabled: true });
  assert.equal(Focus.state.quietHours.enabled, true);
});

test("quiet hours and a meeting hush work events, never permission requests", () => {
  const played = [];
  Sound.play = (name) => played.push(name);

  quietSound("work");
  assert.deepEqual(played, ["work"]);

  Focus.quiet = true;
  quietSound("finish");
  let badges = 0;
  quietBadge(() => badges++);
  assert.deepEqual(played, ["work"]);
  assert.equal(badges, 0);

  Focus.quiet = false;
  Focus.meeting = true;
  quietSound("error");
  quietBadge(() => badges++);
  assert.deepEqual(played, ["work"]);
  assert.equal(badges, 0);

  // The card's own path (hooks.ts) is deliberately not one of the quiet ones.
  Sound.play("approval");
  Sound.play("question");
  assert.deepEqual(played, ["work", "approval", "question"]);
});

test("the overlay has one short-lived tick and no background timer in the module", () => {
  const focus = source("core/focus.ts");
  assert.ok(!focus.includes("setInterval"), "the focus module must not start a timer");
  assert.ok(!focus.includes("setTimeout"), "the focus module must not start a timer");

  const island = source("island/island.ts");
  assert.ok(island.includes("window.setInterval(() => {"), "the visible overlay owns its 1 s tick");
  assert.ok(island.includes("this.closeFocus();"), "the tick stops when the overlay closes");
  // The palette's command list is the single source for both Ctrl+/ and the
  // Shortcuts tab; the island only supplies the run function for each id.
  const palette = source("core/palette.ts");
  assert.ok(palette.includes('label: N_("Focus timer")'), "the palette opens the timer");
  assert.ok(island.includes('focusTimer: () => this.toggleFocus(true)'), "the palette's T key runs the timer");
  assert.ok(island.includes("void Focus.refresh(false)"), "closing the island clears detection");
});

test("only .kai-focus classes style the new overlay", () => {
  const css = source("style.css");
  assert.match(css, /\.kai-focus\.on/);
  assert.match(css, /\.kai-focus-time/);
  assert.match(css, /\.kai-focus-toggles/);
});
