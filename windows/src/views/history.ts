// The island's History tab (Windows and Linux): the chats already had, kept on
// this computer by Rust (chat_store.rs). A row reopens its conversation in the
// chat view, where it can be read again and carried on; the ✕ forgets it.
//
// The list is only asked for when the tab comes up (the island's `show` hook),
// and after a delete, so it always shows what the store really holds.

import { h, svg, clear } from "./dom";
import { ICONS } from "./icons";
import { Bridge, type ChatSummary, type StoredTurn } from "../core/bridge";
import { Sound } from "../core/sound";
import { washRGBA } from "../core/layout";
import type { ChatMessage } from "../core/state";
import type { ViewActions, ViewHost } from "./views";
import { N_, t, tl, dayMonth } from "../i18n/i18n";

const STRINGS = {
  empty: N_("No past chats yet"),
  delete: N_("Delete"),
};

/** Milliseconds since 1970 → "Sep 28", with the year when it is not this one. */
function dateOf(ms: number): string {
  const date = new Date(ms);
  const label = dayMonth(date.getMonth(), date.getDate());
  return date.getFullYear() === new Date().getFullYear() ? label : `${label}, ${date.getFullYear()}`;
}

export function buildHistory(actions: ViewActions): ViewHost {
  const list = h("div", { class: "history-list" });
  const empty = h("div", { class: "history-empty", text: tl(STRINGS.empty) });
  const body = h("div", { class: "history-body" }, list, empty);
  const card = h("div", { class: "card wash history-card" }, body);
  card.style.setProperty("--wash", washRGBA("indigo"));
  const el = h("div", { class: "view" }, card);

  let rows: ChatSummary[] = [];
  let loading = false;

  function draw() {
    clear(list);
    empty.style.display = rows.length === 0 ? "" : "none";
    list.style.display = rows.length === 0 ? "none" : "";
    for (const row of rows) list.append(rowEl(row));
  }

  function rowEl(row: ChatSummary): HTMLElement {
    const title = h("span", { class: "history-title", text: row.title || t("History") });
    const date = h("span", { class: "history-date", text: dateOf(row.updated) });
    const main = h("div", { class: "history-main" }, title, date);
    const del = h("button", { class: "history-del", title: tl(STRINGS.delete) }, svg(ICONS.xmark, 12));
    del.addEventListener("click", (e) => {
      e.stopPropagation();
      void remove(row.id);
    });
    const el = h("div", { class: "history-row" }, main, del);
    el.addEventListener("click", () => void open(row.id));
    return el;
  }

  async function reload() {
    if (loading) return;
    loading = true;
    try {
      rows = await Bridge.chatHistory();
    } catch {
      rows = [];
    }
    loading = false;
    draw();
  }

  async function remove(id: string) {
    try {
      await Bridge.chatDelete(id);
      Sound.play("blip");
    } catch {
      // Keep the row: nothing was forgotten.
      return;
    }
    await reload();
  }

  async function open(id: string) {
    let turns: StoredTurn[] | null = null;
    try {
      turns = await Bridge.chatOpen(id);
    } catch {
      turns = null;
    }
    if (!turns) return;
    Sound.play("blip");
    const messages: ChatMessage[] = turns.map((turn, i) => ({
      id: i + 1,
      role: turn.role === "assistant" ? "assistant" : "user",
      content: turn.content,
    }));
    actions.openChat(messages);
  }

  return {
    el,
    sync() {},
    // The tab came up: the store may have grown since it was last drawn.
    show() {
      void reload();
    },
  };
}
