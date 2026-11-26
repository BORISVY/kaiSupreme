// The Pomodoro tab: a sixth button in the island's main navigation, opening
// the same focus timer as the palette overlay, with no timer left behind.

import { afterEach, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { installFakeDom } from "./fakedom.mjs";

installFakeDom();

const { buildHeader, buildViews } = await import("../src/views/views.ts");
const { buildPomodoro } = await import("../src/views/pomodoro.ts");
const { Focus } = await import("../src/core/focus.ts");
const { State } = await import("../src/core/state.ts");
const { Bridge } = await import("../src/core/bridge.ts");
const { Sound } = await import("../src/core/sound.ts");

const source = (relative) => readFileSync(fileURLToPath(new URL(`../src/${relative}`, import.meta.url)), "utf8");
const settle = () => new Promise((resolve) => setImmediate(resolve));
const MINUTE = 60_000;

const original = {
  state: Bridge.kaiFocusState,
  update: Bridge.kaiFocusUpdate,
  meeting: Bridge.kaiMeetingVisible,
  play: Sound.play,
  view: State.view,
  mode: State.mode,
};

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

let patches;
let reads;
let played;
let view;

beforeEach(() => {
  patches = [];
  reads = 0;
  played = [];
  State.view = "overview";
  State.mode = "expanded";
  Focus.quiet = false;
  Focus.meeting = false;
  Focus.state = focusState();
  Bridge.kaiFocusState = async () => { reads++; return Focus.state; };
  Bridge.kaiFocusUpdate = async (patch) => {
    patches.push(patch);
    if (patch.action === "start") Focus.state.pomodoro.running = true;
    if (patch.action === "pause") Focus.state.pomodoro.running = false;
    if (patch.action === "skip") Focus.state.pomodoro.phase = "break";
    if (patch.action === "reset") Focus.state.pomodoro.phase = "work";
    if (patch.quietEnabled != null) Focus.state.quietHours = {
      ...Focus.state.quietHours, enabled: patch.quietEnabled,
    };
    if (patch.meetingDetection != null) Focus.state.meetingDetection = patch.meetingDetection;
    if (patch.workMinutes != null) Focus.state.pomodoro.workMinutes = patch.workMinutes;
    if (patch.breakMinutes != null) Focus.state.pomodoro.breakMinutes = patch.breakMinutes;
    return Focus.state;
  };
  Bridge.kaiMeetingVisible = async () => false;
  Sound.play = (name) => played.push(name);
  view = buildPomodoro();
});

afterEach(() => {
  Bridge.kaiFocusState = original.state;
  Bridge.kaiFocusUpdate = original.update;
  Bridge.kaiMeetingVisible = original.meeting;
  Sound.play = original.play;
  State.view = original.view;
  State.mode = original.mode;
});

const button = (label) => view.el.find(".kai-focus-btn").find((b) => b.textContent.includes(label));

test("the header has a Pomodoro tab that switches to the new view", () => {
  const opened = [];
  const actions = {
    blip() {},
    setView: (v) => opened.push(v),
    toggleSound() {},
    openTutorial: () => opened.push("tutorial"),
  };
  const header = buildHeader(actions);
  const tabs = header.el.querySelector(".tabs").children;
  assert.equal(tabs.length, 11);
  assert.equal(tabs[1].getAttribute("title"), "Today");
  assert.equal(tabs[6].getAttribute("title"), "Local memory");
  assert.equal(tabs[7].getAttribute("title"), "Pomodoro");
  assert.equal(tabs[8].getAttribute("title"), "Shortcuts");
  assert.equal(tabs[9].getAttribute("title"), "Orbit");
  assert.equal(tabs[10].getAttribute("title"), "Game prices");
  const tab = tabs[7];
  assert.equal(tab.getAttribute("title"), "Pomodoro");
  tab.fire("click");
  assert.deepEqual(opened, ["pomodoro"]);
  State.view = "pomodoro";
  header.sync();
  assert.equal(tab.classList.contains("on"), true);

  const help = header.el.find(".help")[0];
  assert.equal(help.getAttribute("title"), "Tutorial");
  help.fire("click");
  assert.deepEqual(opened, ["pomodoro", "tutorial"]);
});

test("the view registry carries the tab's view, plus the three new cards", () => {
  const addEventListener = window.addEventListener;
  window.addEventListener = () => {}; // overview's Escape listener: webview-only
  try {
    const actions = { blip() {}, setView() {}, toggleSound() {}, askChat() {}, setFocus() {} };
    const views = buildViews(actions, () => {});
    for (const name of ["pomodoro", "hoje", "memory", "capture"]) {
      assert.ok(views.has(name), `${name} is missing from the registry`);
    }
  } finally {
    window.addEventListener = addEventListener;
  }
});

test("the card shows the clock and every control from the shared store", () => {
  assert.ok(view.el.textContent.includes("Pomodoro"));
  assert.ok(view.el.textContent.includes("25:00"));
  assert.ok(view.el.textContent.includes("Start"));
  assert.ok(view.el.textContent.includes("Focus time"));
  assert.ok(view.el.textContent.includes("Break time"));
  assert.ok(view.el.textContent.includes("Quiet hours"));
  assert.ok(view.el.textContent.includes("Meeting detection"));
  assert.ok(view.el.textContent.includes("Agent requests still show"));
  assert.equal(view.el.find(".kai-focus-btn").length, 9);
  assert.deepEqual(patches, [], "showing the card starts nothing");
});

test("start, pause, skip and reset use the same commands as the overlay", async () => {
  button("Start").fire("click");
  await settle();
  assert.deepEqual(patches[0], { action: "start" });
  assert.ok(view.el.textContent.includes("Pause"));
  button("Pause").fire("click");
  await settle();
  assert.deepEqual(patches[1], { action: "pause" });
  button("Skip").fire("click");
  await settle();
  assert.deepEqual(patches[2], { action: "skip" });
  assert.ok(view.el.textContent.includes("Break time"));
  button("Reset").fire("click");
  await settle();
  assert.deepEqual(patches[3], { action: "reset" });
  assert.ok(view.el.textContent.includes("Focus time"));
  assert.equal(played.length, 4, "each click sounds once");
});

test("the steppers and the two switches send only what changed", async () => {
  const rows = view.el.find(".kai-focus-row");
  const step = (row) => row.find(".kai-focus-btn");
  step(rows[0])[1].fire("click");
  await settle();
  assert.deepEqual(patches[0], { workMinutes: 26 });
  step(rows[1])[0].fire("click");
  await settle();
  assert.deepEqual(patches[1], { breakMinutes: 4 });
  button("Quiet hours").fire("click");
  await settle();
  assert.deepEqual(patches[2], { quietEnabled: true });
  assert.equal(button("Quiet hours").getAttribute("aria-pressed"), "true");
  button("Meeting detection").fire("click");
  await settle();
  assert.deepEqual(patches[3], { meetingDetection: true });
});

test("the visible tab counts down from the absolute end and reloads an overdue phase once", async () => {
  Focus.state = focusState({
    pomodoro: {
      phase: "work", running: true, endsAt: Date.now() + 65_000,
      remainingMs: 25 * MINUTE, workMinutes: 25, breakMinutes: 5,
    },
  });
  assert.equal(view.tick(0), true);
  assert.ok(view.el.textContent.includes("01:05"));

  Focus.state.pomodoro.endsAt = Date.now() - 1;
  const next = focusState({
    pomodoro: {
      phase: "break", running: true, endsAt: Date.now() + 5 * MINUTE,
      remainingMs: 5 * MINUTE, workMinutes: 25, breakMinutes: 5,
    },
  });
  Bridge.kaiFocusState = async () => { reads++; return next; };
  view.tick(1000);
  view.tick(2000);
  await settle();
  assert.equal(reads, 1, "Rust is asked once, not once per frame");
  assert.ok(view.el.textContent.includes("Break time"));
});

test("a paused card leaves the frame loop alone and owns no interval", () => {
  assert.equal(view.tick(0), false);
  const pomodoro = source("views/pomodoro.ts");
  assert.ok(!pomodoro.includes("setInterval"), "no background timer in the view");
  assert.ok(!pomodoro.includes("setTimeout"), "no background timer in the view");
  assert.ok(pomodoro.includes("tick(_nowMs: number)"), "the island drives the seconds");
});

test("opening the tab loads the file and asks about a meeting only while visible", async () => {
  let meetings = 0;
  Focus.state.meetingDetection = true;
  Bridge.kaiMeetingVisible = async () => { meetings++; return false; };
  view.show();
  await settle();
  assert.equal(reads, 1);
  assert.equal(meetings, 1);
});
