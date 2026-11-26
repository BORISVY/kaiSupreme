// Quick capture — one line, three local destinations.
//
// `note:` / a plain statement goes to KAI's local memory, `remind 10m:` to the
// Rust-owned reminders file with an absolute due timestamp, and `chat:` / a
// question goes to the existing chat. No timer, network call or hidden service
// is started from this card.

import { h } from "./dom";
import { Bridge } from "../core/bridge";
import { parseCapture, withKind, type CaptureKind } from "../core/capture";
import { Sound } from "../core/sound";
import { t, tl } from "../i18n/i18n";
import type { ViewActions } from "./views";
import type { ViewHost } from "./views";

export function buildCapture(actions: ViewActions): ViewHost {
  const input = h("input", {
    type: "text",
    class: "capture-input",
    placeholder: t("Capture note, reminder or chat"),
    spellcheck: "false",
  }) as HTMLInputElement;
  const preview = h("div", { class: "capture-preview" });
  const status = h("div", { class: "capture-status" });
  let override: CaptureKind | null = null;

  const button = (kind: CaptureKind) => {
    const label = kind === "note" ? tl("Note") : kind === "reminder" ? tl("Reminder") : tl("Chat");
    const el = h("button", { class: `capture-kind capture-${kind}`, type: "button" }, h("span", { text: label }));
    el.addEventListener("click", () => {
      override = kind;
      Sound.play("tick");
      draw();
      input.focus();
    });
    return el;
  };
  const noteBtn = button("note");
  const reminderBtn = button("reminder");
  const chatBtn = button("chat");
  const send = h("button", { class: "capture-send", type: "button" }, h("span", { text: tl("Send") }));
  const cancel = h("button", { class: "capture-cancel", type: "button" }, h("span", { text: tl("Cancel") }));

  const el = h(
    "div",
    { class: "view" },
    h(
      "div",
      { class: "card wash capture-card" },
      h("div", { class: "capture-head" }, h("b", { text: tl("Quick capture") })),
      h("div", { class: "capture-kinds" }, noteBtn, reminderBtn, chatBtn),
      input,
      preview,
      status,
      h("div", { class: "capture-actions" }, cancel, send),
    ),
  );
  (el.querySelector(".card") as HTMLElement).style.setProperty("--wash", "rgba(99,102,241,0.45)");

  function current() {
    const plan = parseCapture(input.value, Date.now());
    return override ? withKind(plan, override, Date.now()) : plan;
  }

  function draw() {
    const plan = current();
    for (const [node, kind] of [[noteBtn, "note"], [reminderBtn, "reminder"], [chatBtn, "chat"]] as const) {
      node.classList.toggle("on", plan.kind === kind);
      node.setAttribute("aria-pressed", String(plan.kind === kind));
    }
    const label = plan.kind === "note" ? t("Note") : plan.kind === "reminder" ? t("Reminder") : t("Chat");
    preview.textContent = plan.text ? `${label} · ${plan.text}` : "";
  }

  async function submit() {
    const plan = current();
    if (!plan.text) return;
    try {
      if (plan.kind === "note") {
        const next = await Bridge.kaiMemoryAdd(plan.text);
        if (!next) throw new Error("note");
      } else if (plan.kind === "reminder") {
        const next = await Bridge.kaiReminderAdd(plan.text, plan.due ?? Date.now() + 600_000);
        if (!next) throw new Error("reminder");
      } else {
        actions.askChat(plan.text);
      }
      status.textContent = t("Done");
      input.value = "";
      override = null;
      Sound.play("tick");
    } catch {
      status.textContent = t("Failed");
      Sound.play("error");
    }
    draw();
  }

  function close() {
    input.value = "";
    override = null;
    status.textContent = "";
    actions.keyboard(false);
    actions.collapse();
    draw();
  }

  send.addEventListener("click", () => void submit());
  cancel.addEventListener("click", close);
  input.addEventListener("input", () => { override = null; status.textContent = ""; draw(); });
  input.addEventListener("keydown", (e) => {
    const key = (e as KeyboardEvent).key;
    if (key === "Enter") { e.preventDefault(); void submit(); }
    else if (key === "Escape") { e.preventDefault(); close(); }
    e.stopPropagation();
  });
  input.addEventListener("focus", () => actions.keyboard(true));
  input.addEventListener("blur", () => actions.keyboard(false));

  draw();

  return {
    el,
    focus() { input.focus(); },
    sync() { draw(); },
    show() { status.textContent = ""; },
  };
}
