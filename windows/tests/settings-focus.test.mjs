// Settings → Focus timer must be easy to find and must not become a second
// clock: it reads the same Rust file and owns its 1 s tick only while visible.

import { afterEach, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { Bridge } from "../src/core/bridge.ts";
import { disposeFocus, focusSection } from "../src/settings/focus.ts";
import { installFakeDom } from "./fakedom.mjs";

installFakeDom();
// The Tauri event plugin's `listen()` asks for this when its unlisten runs.
globalThis.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: () => {} };

const MINUTE = 60_000;
const original = { state: Bridge.kaiFocusState, update: Bridge.kaiFocusUpdate };

function state(over = {}) {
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

async function settle() {
  await new Promise((resolve) => setImmediate(resolve));
}

beforeEach(() => {
  Bridge.kaiFocusState = async () => state();
  Bridge.kaiFocusUpdate = async () => state();
});

afterEach(() => {
  disposeFocus();
  Bridge.kaiFocusState = original.state;
  Bridge.kaiFocusUpdate = original.update;
});

test("the settings page shows one countdown and the controls from the shared state", async () => {
  const page = focusSection();
  await settle();
  assert.ok(page.textContent.includes("25:00"), "the saved time is on screen");
  assert.ok(page.textContent.includes("Focus time"));
  assert.ok(page.textContent.includes("Start"));
  assert.equal(page.getAttribute("data-anchor"), "focus.timer");
});

test("clicks send only the patch Rust needs and redraw from its answer", async () => {
  const patches = [];
  Bridge.kaiFocusUpdate = async (patch) => {
    patches.push(patch);
    if (patch.quietEnabled != null) return state({ quietHours: { enabled: patch.quietEnabled, start: "22:00", end: "07:00" } });
    if (patch.meetingDetection != null) return state({ meetingDetection: patch.meetingDetection });
    return state({ pomodoro: { phase: "work", running: true, endsAt: Date.now() + 25 * MINUTE, remainingMs: 25 * MINUTE, workMinutes: 25, breakMinutes: 5 } });
  };
  const page = focusSection();
  await settle();

  const buttons = [...page.find("BUTTON")];
  buttons.find((b) => b.textContent === "Start").fire("click");
  await settle();
  assert.deepEqual(patches[0], { action: "start" });
  assert.ok(page.textContent.includes("Pause"), "the answer from Rust redrew the button");

  const toggle = (label) => page.find(".row")
    .find((row) => row.textContent.includes(label))
    .find("BUTTON")[0];
  toggle("Quiet hours").fire("click");
  await settle();
  assert.deepEqual(patches[1], { quietEnabled: true });
  assert.ok(toggle("Quiet hours").classList.contains("on"), "the new row has the saved switch");

  toggle("Meeting detection").fire("click");
  await settle();
  assert.deepEqual(patches[2], { meetingDetection: true });
  assert.ok(toggle("Meeting detection").classList.contains("on"));
});

test("leaving the page clears the interval it started", async () => {
  const realSet = globalThis.setInterval;
  const realClear = globalThis.clearInterval;
  let started = 0;
  let cleared = 0;
  globalThis.setInterval = (...args) => { started++; return realSet(...args); };
  globalThis.clearInterval = (id) => { cleared++; return realClear(id); };
  try {
    focusSection();
    await settle();
    assert.equal(started, 1, "one tick while the page is mounted");
    disposeFocus();
    assert.equal(cleared, 1, "no timer outlives the page");
    disposeFocus();
    assert.equal(cleared, 1, "disposing twice is harmless");
  } finally {
    globalThis.setInterval = realSet;
    globalThis.clearInterval = realClear;
  }
});
