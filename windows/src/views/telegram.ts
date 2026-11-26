// Telegram card: the list of new conversations, and one conversation at a time.
// Built once and synced in place so the reply field keeps its draft and focus.

import { h, svg, clear, dot } from "./dom";
import { ICONS } from "./icons";
import { Bridge } from "../core/bridge";
import { State } from "../core/state";
import { Telegram, TELEGRAM_ID, initials, shortTime, type TgChat, type TgMessage } from "../core/telegram";
import { language, t } from "../i18n/i18n";

const BLUE = "#26A5E4";

export interface TelegramCardHost {
  openSettings(): void;
  keyboard(on: boolean): void;
  holdOpen(on: boolean): void;
}

export interface TelegramCard {
  el: HTMLElement;
  sync(): void;
}

function avatar(name: string, group: boolean, size = 16): HTMLElement {
  const el = h("span", { class: "wa-avatar", style: `width:${size}px;height:${size}px;font-size:${size * 0.42}px` });
  if (group) el.append(svg(ICONS.stack, size * 0.6, { fill: BLUE }));
  else el.textContent = initials(name);
  return el;
}

function bubble(m: TgMessage, group: boolean): HTMLElement {
  const box = h("div", { class: m.fromMe ? "wa-bubble mine" : "wa-bubble" });
  if (group && !m.fromMe && m.sender) box.append(h("div", { class: "wa-sender", text: m.sender }));
  box.append(h("div", { class: "wa-text", text: m.text }));
  if (m.at) box.append(h("div", { class: "tg-time", text: shortTime(m.at) }));
  return h("div", { class: m.fromMe ? "wa-line mine" : "wa-line" }, box);
}

export function buildTelegramCard(host: TelegramCardHost): TelegramCard {
  const unreadTag = h("span", { class: "wa-unread" });
  const modeBtn = h("button", { class: "wa-mode", title: t("Auto-reply"), text: t("AUTO") });
  const head = h("div", { class: "int-head" }, dot(BLUE, 7), h("b", { text: t("Telegram") }), unreadTag, modeBtn);
  const listBody = h("div", {});
  const listView = h("div", { class: "wa-list" }, head, listBody);

  const back = h("button", { class: "int-back wa-back", title: t("Back") }, svg(ICONS.chevronLeft, 10, { stroke: 2.4 }));
  const convoAvatar = h("span", {});
  const convoName = h("b", { class: "wa-name" });
  const convoHead = h("div", { class: "wa-head" }, back, convoAvatar, convoName);
  const messages = h("div", { class: "wa-messages" });
  const field = h("textarea", { class: "wa-field", rows: "1", spellcheck: "true" }) as HTMLTextAreaElement;
  const sendBtn = h("button", { class: "wa-send", title: t("Send") }, svg(ICONS.arrowUp, 12, { fill: "#0B0C0E" }));
  const reply = h("div", { class: "wa-reply" }, field, sendBtn);
  const note = h("div", { class: "wa-note" });
  const convoView = h("div", { class: "wa-convo" }, convoHead, messages, reply, note);

  const el = h("div", { class: "int-card wa-card" }, listView, convoView);

  let openChat: string | null = null;
  let listKey = "";
  let convoKey = "";

  const current = (): TgChat | undefined =>
    openChat ? Telegram.view.chats.find((c) => c.id === openChat) : undefined;

  function open(id: string) {
    openChat = id;
    field.value = "";
    convoKey = "";
    host.keyboard(true);
    window.setTimeout(() => field.focus(), 120);
    sync();
  }

  function close() {
    if (openChat == null) return;
    openChat = null;
    field.value = "";
    host.holdOpen(false);
    host.keyboard(false);
    listKey = "";
    sync();
  }

  async function send() {
    const chat = openChat;
    const text = field.value.trim();
    if (!chat || !text || Telegram.view.sending) return;
    const sent = await Bridge.telegramSend(chat, text);
    if (sent && openChat === chat && field.value.trim() === text) {
      field.value = "";
      host.holdOpen(false);
      sync();
    }
    field.focus();
  }

  async function toggleMode() {
    const next = !Telegram.view.autoReply;
    Telegram.view.autoReply = next;
    sync();
    await Bridge.telegramSetMode(next);
  }

  back.addEventListener("click", close);
  modeBtn.addEventListener("click", () => void toggleMode());
  sendBtn.addEventListener("click", () => void send());
  field.addEventListener("input", () => {
    host.holdOpen(field.value.trim().length > 0);
    syncSendButton();
  });
  field.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void send();
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      close();
    }
  });

  State.subscribe(() => {
    if (openChat == null) return;
    if (State.mode !== "expanded" || State.view !== "overview" || State.focusTask?.id !== TELEGRAM_ID || !Telegram.view.on) {
      close();
    }
  });

  function syncSendButton() {
    const ok = field.value.trim().length > 0 && !Telegram.view.sending;
    sendBtn.classList.toggle("ready", ok);
    sendBtn.disabled = !ok;
    field.disabled = Telegram.view.sending;
  }

  function row(c: TgChat): HTMLElement {
    const unread = c.unread > 0;
    const r = h("button", { class: unread ? "int-row wa-row unread" : "int-row wa-row" },
      avatar(c.name, c.group),
      h("span", { class: "int-name wa-row-name", text: c.name }),
      h("span", { class: "int-ago", text: shortTime(c.lastAt) }),
    );
    r.append(h("span", { class: "int-sub wa-preview", text: c.preview }));
    r.append(h("span", { class: "wa-spacer" }));
    if (unread) r.append(h("span", { class: "wa-count", text: c.unread > 99 ? "99+" : String(c.unread) }));
    r.addEventListener("click", () => open(c.id));
    r.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      void Bridge.telegramSetIgnored(c.id, true);
    });
    return r;
  }

  function syncList() {
    const v = Telegram.view;
    const key = [
      language(), v.connected, v.error, v.unread, v.autoReply,
      ...v.chats.map((c) => `${c.id}|${c.name}|${c.unread}|${c.lastAt}|${c.messages[c.messages.length - 1]?.id ?? ""}`),
    ].join("~");
    if (key === listKey) return;
    listKey = key;
    unreadTag.textContent = v.unread > 0 ? t("{0} unread", { 0: v.unread }) : "";
    unreadTag.style.display = v.unread > 0 ? "" : "none";
    modeBtn.classList.toggle("on", v.autoReply);
    modeBtn.setAttribute("aria-pressed", String(v.autoReply));
    clear(listBody);
    if (!v.connected) {
      listBody.append(
        h("div", { class: "int-status" }, dot(BLUE, 5), h("span", { class: "wa-status-text", text: v.error ?? t("Not connected") })),
        h("div", { class: "int-actions" }, h("button", {
          class: "link-btn wa-settings", text: t("Settings…"), onclick: () => host.openSettings(),
        })),
      );
    } else if (v.chats.length === 0) {
      listBody.append(h("div", { class: "wa-empty", text: t("No new messages") }));
    } else {
      listBody.append(h("div", { class: "int-rows wa-rows" }, ...v.chats.map(row)));
    }
  }

  function syncConversation(c: TgChat) {
    const shown = c.messages.slice(-10);
    const key = [language(), c.id, c.name, ...shown.map((m) => m.id)].join("~");
    if (key !== convoKey) {
      const wasAtBottom = messages.scrollHeight - messages.scrollTop - messages.clientHeight < 24;
      const first = convoKey === "";
      convoKey = key;
      clear(convoAvatar);
      convoAvatar.append(avatar(c.name, c.group));
      convoName.textContent = c.name;
      clear(messages);
      for (const m of shown) messages.append(bubble(m, c.group));
      if (first || wasAtBottom) messages.scrollTop = messages.scrollHeight;
    }
    field.placeholder = t("Reply…  (Shift+Enter: new line)");
    note.className = "wa-note";
    if (Telegram.view.error) {
      note.textContent = Telegram.view.error;
      note.classList.add("warn");
    } else {
      note.textContent = "";
    }
    syncSendButton();
  }

  function sync() {
    const c = current();
    if (openChat != null && (!c || !Telegram.view.on)) {
      close();
      return;
    }
    listView.style.display = c ? "none" : "";
    convoView.style.display = c ? "" : "none";
    if (c) syncConversation(c);
    else syncList();
  }

  return { el, sync };
}
