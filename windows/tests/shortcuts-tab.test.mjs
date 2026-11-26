// The Shortcuts tab: the editable global bindings and the read-only island /
// palette keys. Recording drives the same pure recorder and the same bridge as
// the rest of the app, against the Tauri stand-in.

import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { calls, sent } from "./tauri.mjs";
import { installFakeDom } from "./fakedom.mjs";
import { buildShortcuts } from "../src/views/shortcuts.ts";
import { ISLAND_SHORTCUTS, SHORTCUTS } from "../src/core/shortcuts.ts";
import { PALETTE_COMMANDS } from "../src/core/palette.ts";
import { DEFAULT_SETTINGS, State } from "../src/core/state.ts";

installFakeDom();

const listeners = [];
globalThis.addEventListener = (type, fn, capture) => listeners.push({ type, fn, capture });
globalThis.removeEventListener = (type, fn) => {
  const at = listeners.findIndex((l) => l.type === type && l.fn === fn);
  if (at >= 0) listeners.splice(at, 1);
};

let opened;
const actions = {
  openTutorial: () => opened.push("tutorial"),
  openSettingsWindow: () => opened.push("settings"),
};

beforeEach(() => {
  opened = [];
  calls.length = 0;
  listeners.length = 0;
  State.settings = { ...DEFAULT_SETTINGS };
});

const press = (key, code) => ({
  key, code, ctrlKey: true, altKey: true, shiftKey: false, metaKey: false,
  preventDefault() {}, stopImmediatePropagation() {},
});

function typeCombination(key, code) {
  for (const l of listeners.filter((l) => l.type === "keydown")) l.fn(press(key, code));
}

test("the tab lists every global, island and palette key without mixing them up", () => {
  const view = buildShortcuts(actions);
  assert.equal(view.el.find(".shortcuts-card").length, 1);
  assert.equal(view.el.find(".shortcuts-section").length, 2);
  assert.equal(
    view.el.find(".shortcuts-row").length,
    SHORTCUTS.length + ISLAND_SHORTCUTS.length + PALETTE_COMMANDS.length,
  );
  assert.equal(view.el.find(".shortcuts-key").filter((el) => !el.classList.contains("fixed")).length, SHORTCUTS.length);
  assert.equal(
    view.el.find(".shortcuts-key").filter((el) => el.classList.contains("fixed")).length,
    ISLAND_SHORTCUTS.length + PALETTE_COMMANDS.length,
  );
  assert.equal(view.el.find(".shortcuts-switch").length, SHORTCUTS.length);
  assert.equal(view.el.find(".shortcuts-restore").length, SHORTCUTS.length);
});

test("recording suspends hotkeys, saves one binding, and restores it", () => {
  const view = buildShortcuts(actions);
  const row = SHORTCUTS.findIndex((d) => d.id === "openToday");
  const keys = view.el.find(".shortcuts-key")[row];
  assert.ok(keys);

  keys.fire("click");
  assert.equal(keys.textContent, "Press a key combination");
  assert.deepEqual(sent("shortcuts_suspend"), [{ suspended: true }]);

  typeCombination("y", "KeyY");
  assert.deepEqual(sent("shortcuts_suspend").at(-1), { suspended: false });
  assert.deepEqual(sent("save_settings").at(-1).settings.shortcuts.openToday, {
    keys: "Ctrl+Alt+Y", enabled: true,
  });

  const restore = view.el.find(".shortcuts-restore")[row];
  restore.fire("click");
  assert.equal(sent("save_settings").at(-1).settings.shortcuts.openToday, undefined);
});

test("a combination already taken by another action is refused and explained", () => {
  const view = buildShortcuts(actions);
  const row = SHORTCUTS.findIndex((d) => d.id === "openShortcuts");
  const before = sent("save_settings").length;

  view.el.find(".shortcuts-key")[row].fire("click");
  typeCombination("j", "KeyJ"); // quick capture's default
  assert.equal(view.el.querySelector(".shortcuts-status").textContent, "This combination is already in use");
  assert.equal(sent("save_settings").length, before);
  assert.deepEqual(sent("shortcuts_suspend").at(-1), { suspended: false });
});

test("the tab reaches the tutorial and Settings, and resets every binding", () => {
  const view = buildShortcuts(actions);
  State.settings = { ...DEFAULT_SETTINGS, shortcuts: { openToday: { keys: "Ctrl+Alt+Y", enabled: true } } };
  view.el.querySelector(".shortcuts-help").fire("click");
  view.el.querySelector(".shortcuts-more").fire("click");
  assert.deepEqual(opened, ["tutorial", "settings"]);

  view.el.querySelector(".shortcuts-reset-all").fire("click");
  assert.deepEqual(sent("save_settings").at(-1).settings.shortcuts, {});
});
