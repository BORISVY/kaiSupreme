// Settings → Integrations → Telegram. The token from @BotFather is typed here,
// sent to Rust once and kept in the OS credential store: never returned, never
// written to settings.json. KAI uses the official Bot API — no third-party
// gateway — and only answers new messages after this switch is on.

import { Bridge, onEvent } from "../core/bridge";
import { h } from "../views/dom";
import { t } from "../i18n/i18n";
import type { TgSettingsView } from "../core/telegram";

type Toggle = (on: boolean, onChange: (v: boolean) => void) => HTMLElement;

export interface TelegramSettingsHost {
  toggle: Toggle;
  pillActive(): boolean;
  setPill(on: boolean): void;
  maxPills: number;
}

const BLUE = "#26A5E4";
const hintStyle = (color: string) => `color:${color}`;

export function telegramSection(host: TelegramSettingsHost): HTMLElement {
  let view: TgSettingsView | null = null;
  let testing = false;
  let testResult = "";
  let tokenDirty = false;

  const enableSwitch = host.toggle(false, (on) => void setEnabled(on));
  const modeSwitch = host.toggle(false, (on) => void Bridge.telegramSetMode(on).then(() => undefined));
  const suggestSwitch = host.toggle(false, (on) => void Bridge.telegramSetSuggest(on).then(() => undefined));
  const saveSwitch = host.toggle(false, (on) => void Bridge.telegramSetSaveReplies(on).then(() => undefined));
  const muteSwitch = host.toggle(true, (on) => void setOptions(on));
  const tokenInput = h("input", {
    type: "password", placeholder: "123456789:AA…", autocomplete: "off", spellcheck: "false",
    style: "flex:1 1 auto;min-width:0",
  }) as HTMLInputElement;
  const saveBtn = h("button", { class: "primary", text: t("Save token") });
  const removeBtn = h("button", { class: "danger", text: t("Remove") });
  const testBtn = h("button", { text: t("Test connection") });
  const tokenNote = h("div", { class: "hint" });
  const body = h("div", { style: "display:flex;flex-direction:column;gap:10px" });
  const ignoredList = h("div", { style: "display:flex;flex-direction:column;gap:4px" });
  const historyList = h("div", { style: "display:flex;flex-direction:column;gap:4px" });

  const switchState = (el: HTMLElement, on: boolean) => {
    el.classList.toggle("on", on);
    el.setAttribute("aria-pressed", String(on));
  };

  async function setOptions(muteGroups: boolean) {
    const p = view?.prefs;
    if (!p) return;
    try {
      await Bridge.telegramSetOptions(p.enabled, muteGroups);
    } catch {
      // The next report puts the switch back as it is.
    }
  }

  async function setEnabled(on: boolean) {
    try {
      await Bridge.telegramSetOptions(on, view?.prefs.muteGroups ?? true);
    } catch {
      // The next report puts the switch back.
    }
    host.setPill(on);
  }

  async function saveToken(): Promise<boolean> {
    const typed = tokenInput.value.trim();
    tokenNote.replaceChildren();
    try {
      await Bridge.telegramSaveToken(typed);
      tokenInput.value = "";
      tokenDirty = false;
      return true;
    } catch (err) {
      tokenNote.append(h("div", { class: "notice err", text: t("Could not save: {error}", { error: String(err) }) }));
      return false;
    }
  }

  tokenInput.addEventListener("input", () => { tokenDirty = true; });
  saveBtn.addEventListener("click", () => void saveToken());
  removeBtn.addEventListener("click", () => {
    tokenInput.value = "";
    void Bridge.telegramSaveToken("");
  });
  testBtn.addEventListener("click", async () => {
    if (tokenDirty && !(await saveToken())) return;
    testing = true;
    testResult = "";
    draw();
    const result = await Bridge.telegramTest();
    testing = false;
    testResult = result ? (result.ok ? result.message : `⚠ ${result.message}`) : "";
    draw();
  });

  async function loadHistory() {
    if (!view?.prefs.saveReplies) {
      historyList.replaceChildren();
      return;
    }
    const rows = (await Bridge.telegramHistory()) ?? [];
    historyList.replaceChildren(...rows.slice(0, 20).map((r) => h("div", { class: "row", style: "gap:8px" },
      h("span", { class: "hint", style: "flex:0 0 110px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap", text: r.chat }),
      h("span", { style: "flex:1 1 auto;overflow:hidden;text-overflow:ellipsis;white-space:nowrap", text: r.text }),
    )));
  }

  function draw() {
    const v = view;
    if (!v) return;
    switchState(enableSwitch, v.prefs.enabled);
    switchState(modeSwitch, v.prefs.autoReply);
    switchState(suggestSwitch, v.prefs.suggestOnly);
    switchState(saveSwitch, v.prefs.saveReplies);
    switchState(muteSwitch, v.prefs.muteGroups);
    body.style.display = v.prefs.enabled ? "" : "none";
    if (!tokenDirty) {
      tokenInput.placeholder = v.hasToken ? `••••••••  ${t("(stored)")}` : "123456789:AA…";
    }
    removeBtn.style.display = v.hasToken ? "" : "none";
    testBtn.disabled = testing;
    tokenNote.textContent = testing ? "…" : (testResult || v.error || "");

    const parts: HTMLElement[] = [];
    if (v.prefs.enabled && !v.pillActive) {
      parts.push(h("div", { class: "hint", style: hintStyle("#F4505E"), text: t("Turn off another pill to make room for Telegram ({max} at most).", { max: host.maxPills }) }));
    }
    if (v.prefs.enabled && !v.hasToken) {
      parts.push(h("div", { class: "hint", style: hintStyle("#F5B83D"), text: t("Save a bot token from @BotFather to connect Telegram.") }));
    } else if (v.botName) {
      parts.push(h("div", { class: "row", style: "gap:8px" },
        h("i", { class: "dot", style: `background:${BLUE}` }),
        h("span", { style: "font-size:12.5px", text: t("Connected as {name}", { name: v.botName }) }),
      ));
    }
    bodyFirst.replaceChildren(...parts);
    void loadHistory();
    ignoredList.replaceChildren(...v.prefs.ignored.map((id) => h("div", { class: "row", style: "gap:8px" },
      h("span", { style: "font-size:12.5px", text: id }),
      h("span", { class: "spacer" }),
      h("button", { text: t("Remove"), onclick: () => void Bridge.telegramSetIgnored(id, false) }),
    )));
  }

  const bodyFirst = h("div", {});
  body.append(
    bodyFirst,
    h("div", { class: "row" }, h("label", { text: t("Bot token") }), tokenInput),
    h("div", { class: "hint", text: t("Ask @BotFather on Telegram for a token. It stays in your OS credential store and is never shown again.") }),
    h("div", { class: "row" }, saveBtn, testBtn, removeBtn),
    tokenNote,
    h("div", { class: "row" }, h("label", { text: t("Auto-reply") }), modeSwitch),
    h("div", { class: "hint", text: t("KAI answers as KAI, your personal AI assistant, in Brazilian Portuguese. In groups, only when mentioned. KAI introduces itself on the first reply of each conversation.") }),
    h("div", { class: "row" }, h("label", { text: t("Suggest before sending") }), suggestSwitch),
    h("div", { class: "hint", text: t("Show the reply on the island and wait for your click before sending it.") }),
    h("div", { class: "row" }, h("label", { text: t("Keep a local copy of sent replies") }), saveSwitch),
    h("div", { class: "hint", text: t("Saved on this computer only, never uploaded. Incoming messages are never stored.") }),
    historyList,
    h("div", { class: "row" }, h("button", { text: t("Clear"), onclick: () => void Bridge.telegramClearHistory().then(() => loadHistory()) })),
    h("div", { class: "row" }, h("label", { text: t("Mute groups (unless I’m mentioned)") }), muteSwitch),
    h("div", { class: "subhead", text: t("Ignored chats") }),
    ignoredList,
    h("div", { class: "hint", text: t("KAI talks directly to Telegram's official Bot API. Only new messages are seen: nothing from before you turned it on is read or answered. Messages stay in memory and are never logged or saved.") }),
  );

  const section = h(
    "section",
    {},
    h("h2", {}, h("i", { class: "dot", style: `background:${BLUE}` }), h("span", { text: t("Telegram") })),
    h("div", { class: "row" }, h("label", { text: t("Show my Telegram messages") }), enableSwitch),
    body,
  );
  body.style.display = "none";

  const apply = (v: TgSettingsView | null) => {
    if (!v) return;
    view = v;
    draw();
  };
  void Bridge.telegramSettings().then(apply);
  let off: (() => void) | null = null;
  void onEvent<TgSettingsView>("telegram-settings", (v) => {
    if (!section.isConnected && view) {
      off?.();
      return;
    }
    apply(v);
  }).then((unlisten) => {
    off = unlisten;
  });
  return section;
}
