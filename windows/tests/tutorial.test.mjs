// The first-run / on-demand walkthrough: pure step data, the way it is wired
// at boot, and the overlay's rules. Nothing here starts a timer: the tour only
// advances when a person presses Next, Back, Skip or Escape.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { TUTORIAL_STEPS, tutorialAdvance, tutorialStep } from "../src/core/tutorial.ts";
import { DEFAULT_SETTINGS } from "../src/core/state.ts";

const source = (name) => readFileSync(new URL(`../src/${name}`, import.meta.url), "utf8");

test("the walkthrough visits every screen, in a fixed order, without a timer", () => {
  assert.deepEqual(TUTORIAL_STEPS.map((s) => s.id), [
    "welcome", "tabs", "today", "chat", "drop", "memory", "pomodoro", "keys",
    "capture", "palette", "focus", "header", "done",
  ]);
  assert.equal(new Set(TUTORIAL_STEPS.map((s) => s.id)).size, TUTORIAL_STEPS.length);
  for (const step of TUTORIAL_STEPS) {
    assert.ok(step.title && step.body, `${step.id} needs both a title and a description`);
    assert.match(step.target, /^[.#][\w-]+$/, `${step.id} target must be a class or id`);
    assert.ok(!step.overlay || ["palette", "focus"].includes(step.overlay));
  }
  const views = new Set(TUTORIAL_STEPS.map((s) => s.view));
  for (const view of ["overview", "hoje", "prompt", "upload", "memory", "pomodoro", "shortcuts", "capture"]) {
    assert.ok(views.has(view), `the tour never shows ${view}`);
  }
  assert.deepEqual(TUTORIAL_STEPS.filter((s) => s.overlay).map((s) => s.overlay), ["palette", "focus"]);
  const code = source("core/tutorial.ts");
  assert.doesNotMatch(code, /setInterval|setTimeout/);
});

test("Next and Back stay inside the tour; the last step is not a loop", () => {
  const last = TUTORIAL_STEPS.length - 1;
  assert.equal(tutorialStep(0)?.id, "welcome");
  assert.equal(tutorialStep(last)?.id, "done");
  assert.equal(tutorialStep(last + 1), null);
  assert.equal(tutorialAdvance(0, -1), 0);
  assert.equal(tutorialAdvance(last, 1), last);
  assert.equal(tutorialAdvance(4, 1), 5);
  assert.equal(tutorialAdvance(4, -1), 3);
});

test("first run is remembered by Rust and never jumps ahead of a permission", () => {
  assert.equal(DEFAULT_SETTINGS.tutorialDone, false);
  const rust = readFileSync(new URL("../src-tauri/src/settings.rs", import.meta.url), "utf8");
  assert.match(rust, /pub tutorial_done: bool,/);
  assert.match(rust, /tutorial_done: false,/);
  assert.match(rust, /"tutorialDone": true,/);
  assert.match(rust, /"tutorialDone",/);
  const main = source("main.ts");
  assert.match(main, /!State\.settings\.tutorialDone/);
  assert.match(main, /State\.pendingApproval/);
  assert.match(main, /island\.onWake/);
  assert.match(main, /island\.openTutorial\(\)/);
  // The release card keeps its own, untouched file and its own rules.
  assert.doesNotMatch(main, /whats-new\.json/);
});

test("the overlay sits above the other overlays and closes with the island", () => {
  const island = source("island/island.ts");
  const css = source("style.css");
  assert.match(css, /\.kai-tutorial\.on/);
  assert.match(css, /\.kai-tutorial-hl/);
  assert.match(css, /\.kai-tutorial\s*\{[^}]*z-index: 23;/);
  assert.match(island, /if \(this\.tutorialOpen\) \{[\s\S]*?closeTutorial\(true\)/);
  assert.match(island, /this\.closeTutorial\(false\);[\s\S]*?\/\/ A waiting card is only ever folded/);
  assert.match(island, /this\.closeTutorial\(false\);[\s\S]*?Nothing is asked of Windows/);
  assert.match(island, /if \(this\.fsm\.state === "coucou"\) this\.fsm\.forceHome\(\)/);
  assert.match(island, /this\.tutorialSkipBtn\.textContent = t\("Skip"\)/);
  assert.match(island, /State\.isPinned \|\| this\.tutorialOpen \|\| dueAt == null/);
  assert.match(island, /Bridge\.saveSettings\(State\.settings\)/);
  // The tour describes the gear; it never opens a second window and steals focus.
  assert.doesNotMatch(source("core/tutorial.ts"), /openSettingsWindow/);
});
