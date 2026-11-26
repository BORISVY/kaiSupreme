// The Shortcuts tab: a readable map of every useful key, with the global ones
// editable in place. It reuses the pure recorder from core/shortcuts.ts and the
// same settings.json field the Settings window writes, so a rebind applies at
// once through Rust. Island and palette keys stay read-only here: they belong
// to the open island, not to the global hotkey registry.

import { h, clear } from "./dom";
import { Bridge } from "../core/bridge";
import { PALETTE_COMMANDS } from "../core/palette";
import {
  SHORTCUTS, SHORTCUT_TEXT, ISLAND_SHORTCUTS,
  activeKeys, altGrClashes, displayKeys, duplicates, effective,
  recordPress, setShortcutRecording,
  type Binding, type Bindings, type KeyPress, type ShortcutDef, type ShortcutId,
} from "../core/shortcuts";
import { Sound } from "../core/sound";
import { State } from "../core/state";
import { t, tl } from "../i18n/i18n";
import type { ViewActions, ViewHost } from "./views";

export function buildShortcuts(actions: ViewActions): ViewHost {
  const globalRows = h("div", { class: "shortcuts-rows" });
  const islandRows = h("div", { class: "shortcuts-rows" });
  const paletteRows = h("div", { class: "shortcuts-rows" });
  const statusEl = h("div", { class: "shortcuts-status" });

  let status = "";
  let recording: { id: ShortcutId; finish: () => void } | null = null;

  const stored = (): Bindings => State.settings.shortcuts ?? {};
  const defOf = (id: ShortcutId): ShortcutDef => SHORTCUTS.find((d) => d.id === id) as ShortcutDef;

  async function persist(next: Bindings) {
    State.settings = { ...State.settings, shortcuts: next };
    await Bridge.saveSettings(State.settings);
    State.notify();
  }

  function store(id: ShortcutId, keys: string, enabled: boolean) {
    const next: Bindings = { ...stored() };
    const def = defOf(id);
    const isDefault = keys === def.defaultKeys && enabled === def.enabledByDefault;
    if (isDefault) delete next[id];
    else next[id] = { keys, enabled } satisfies Binding;

    if (keys && duplicates(activeKeys(next)).has(id)) {
      status = t("This combination is already in use");
      draw();
      return;
    }
    status = "";
    void persist(next);
  }

  function record(id: ShortcutId, button: HTMLElement) {
    if (recording) recording.finish();
    status = "";
    setShortcutRecording(true);
    void Bridge.shortcutsSuspend(true);
    const def = defOf(id);
    button.classList.add("recording");
    button.textContent = t("Press a key combination");

    const finish = () => {
      window.removeEventListener("keydown", onKey, true);
      button.classList.remove("recording");
      recording = null;
      setShortcutRecording(false);
      void Bridge.shortcutsSuspend(false);
      draw();
    };
    const onKey = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopImmediatePropagation?.();
      const result = recordPress(event as KeyPress);
      if (result.kind === "pending") return;
      if (result.kind === "cancel") {
        finish();
        return;
      }
      if (result.kind === "clear") {
        store(id, "", effective(def, stored()).enabled);
        finish();
        return;
      }
      if (result.kind === "needsModifier") {
        status = t("Press a key combination");
        draw();
        return;
      }
      if (result.kind === "typesCharacter" || result.kind === "unsupported") {
        status = t("This combination types a character on some keyboards");
        draw();
        return;
      }
      status = altGrClashes(result.keys).length
        ? t("This combination types a character on some keyboards")
        : "";
      store(id, result.keys, true);
      finish();
    };
    recording = { id, finish };
    window.addEventListener("keydown", onKey, true);
    draw();
  }

  function drawGlobals() {
    clear(globalRows);
    const all = stored();
    for (const def of SHORTCUTS) {
      const binding = effective(def, all);
      const row = h("div", { class: `shortcuts-row${binding.enabled ? "" : " off"}` });
      const label = h("span", { class: "shortcuts-name", text: t(SHORTCUT_TEXT[def.id]) });
      const key = h(
        "button",
        { class: "shortcuts-key", type: "button", title: tl("Change") },
        h("span", { text: binding.keys ? displayKeys(binding.keys) : "—" }),
      );
      key.addEventListener("click", () => record(def.id, key));
      const toggle = h("input", { class: "shortcuts-switch", type: "checkbox", title: t(SHORTCUT_TEXT[def.id]) }) as HTMLInputElement;
      toggle.checked = binding.enabled;
      toggle.addEventListener("change", () => store(def.id, binding.keys, toggle.checked));
      const restore = h(
        "button",
        { class: "shortcuts-restore", type: "button", title: tl("Restore"), disabled: all[def.id] ? false : true },
        h("span", { text: t("Restore") }),
      );
      restore.addEventListener("click", () => {
        const next = { ...all };
        delete next[def.id];
        void persist(next);
      });
      row.append(label, key, toggle, restore);
      if (!binding.enabled) row.append(h("span", { class: "shortcuts-off", text: t("Off") }));
      globalRows.append(row);
    }
  }

  function drawReadonly() {
    clear(islandRows);
    for (const row of ISLAND_SHORTCUTS) {
      islandRows.append(
        h("div", { class: "shortcuts-row" },
          h("span", { class: "shortcuts-name", text: t(row.description) }),
          h("span", { class: "shortcuts-key fixed", text: displayKeys(row.keys) })),
      );
    }
    clear(paletteRows);
    for (const command of PALETTE_COMMANDS) {
      paletteRows.append(
        h("div", { class: "shortcuts-row" },
          h("span", { class: "shortcuts-name", text: t(command.label) }),
          h("span", { class: "shortcuts-key fixed", text: command.key })),
      );
    }
  }

  function draw() {
    drawGlobals();
    drawReadonly();
    statusEl.textContent = status;
  }

  const resetAll = h("button", { class: "shortcuts-reset-all", type: "button" }, h("span", { text: t("Restore defaults") }));
  resetAll.addEventListener("click", () => {
    status = "";
    void persist({});
  });
  const openHelp = h("button", { class: "shortcuts-help", type: "button" }, h("span", { text: t("Tutorial") }));
  openHelp.addEventListener("click", () => {
    Sound.play("blip");
    actions.openTutorial();
  });
  const openSettings = h("button", { class: "shortcuts-more", type: "button" }, h("span", { text: t("Open Settings") }));
  openSettings.addEventListener("click", () => actions.openSettingsWindow());

  const el = h(
    "div",
    { class: "view" },
    h(
      "div",
      { class: "card wash shortcuts-card" },
      h("div", { class: "shortcuts-head" }, h("b", { text: tl("Shortcuts") }), statusEl),
      h("div", { class: "shortcuts-grid" },
        h("section", { class: "shortcuts-section" },
          h("b", { text: t("Global shortcuts") }),
          h("div", { class: "shortcuts-hint", text: t("Press a key combination") }),
          globalRows,
          h("div", { class: "shortcuts-footer" }, resetAll, openSettings, openHelp)),
        h("section", { class: "shortcuts-section" },
          h("b", { text: t("Inside the island (fixed)") }),
          islandRows,
          h("b", { class: "shortcuts-sub", text: t("Command palette keys") }),
          paletteRows)),
    ),
  );
  (el.querySelector(".card") as HTMLElement).style.setProperty("--wash", "rgba(99,102,241,0.42)");
  draw();

  return {
    el,
    sync() {
      if (!recording) draw();
    },
    show() {
      if (!recording) draw();
    },
  };
}
