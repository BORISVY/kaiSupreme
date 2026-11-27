// The full-screen desktop: a roomier, modern dashboard that gathers the
// island's everyday views in one place. It is a new view only — every shipped
// card keeps its own layout in views.ts. Session-only: leaving returns to the
// bubble at the top of the screen.

import { h, svg, clear } from "./dom";
import { ICONS } from "./icons";
import { State } from "../core/state";
import { dominantPct, planColor } from "../core/plan";
import { t, tl, type Msg } from "../i18n/i18n";
import type { ViewActions, ViewHost } from "./views";
import type { IslandViewName } from "../core/layout";

/** A tile that leaves the desktop and opens one of the ordinary island views. */
function tile(icon: string, label: Msg, view: IslandViewName, actions: ViewActions): HTMLElement {
  const node = h(
    "button",
    {
      class: "desk-tile",
      onclick: () => {
        actions.blip();
        actions.leaveFullscreenTo(view);
      },
    },
    svg(icon, 22, { stroke: 1.6 }),
    h("span", { text: label }),
  );
  return node;
}

export function buildDesktop(actions: ViewActions): ViewHost {
  const sessionsBody = h("div", { class: "desk-sessions-list" });
  const chatHistoryEl = h("div", { class: "desk-chat-history" });
  const chatInput = h("input", {
    class: "desk-chat-input",
    type: "text",
    placeholder: tl("Ask KAI anything…"),
    "aria-label": tl("Ask KAI anything…"),
    maxlength: 4000,
  });
  const statSessions = h("b", { text: "0" });
  const statWaiting = h("b", { text: "0" });
  const statPlan = h("b", { text: "—" });
  const chatPreview = h("span", { class: "desk-chat-preview", text: tl("No conversation yet.") });

  const hero = h(
    "section",
    { class: "desk-hero" },
    h("div", { class: "desk-kai-slot" }, h("span", { class: "desk-kai-ring" })),
    h(
      "div",
      { class: "desk-hero-copy" },
      h("div", { class: "desk-eyebrow", text: tl("Full-screen desktop") }),
      h("h1", { class: "desk-title", text: tl("Everything, at a glance.") }),
      h("p", { class: "desk-sub", text: tl("Your sessions, your chat and the little things KAI keeps for you.") }),
      h(
        "div",
        { class: "desk-hero-actions" },
        h(
          "button",
          {
            class: "desk-primary",
            onclick: () => {
              actions.blip();
              actions.leaveFullscreenTo("prompt");
            },
          },
          svg(ICONS.bubbleRound, 17),
          h("span", { text: tl("Ask KAI") }),
        ),
        h(
          "button",
          {
            class: "desk-ghost",
            onclick: () => {
              actions.blip();
              actions.toggleFullscreen();
            },
          },
          svg(ICONS.collapse, 17, { stroke: 1.7 }),
          h("span", { text: tl("Back to bubble") }),
        ),
      ),
    ),
  );

  const stats = h(
    "section",
    { class: "desk-stats" },
    h("div", { class: "desk-stat" }, h("span", { text: tl("Active sessions") }), statSessions),
    h("div", { class: "desk-stat" }, h("span", { text: tl("Waiting for you") }), statWaiting),
    h("div", { class: "desk-stat" }, h("span", { text: tl("Claude usage") }), statPlan),
  );

  const sessionsPanel = h(
    "section",
    { class: "desk-panel desk-sessions" },
    h(
      "div",
      { class: "desk-panel-head" },
      h("h2", { text: tl("Sessions") }),
      h("button", { class: "desk-more", title: tl("Overview"), onclick: () => actions.leaveFullscreenTo("overview") }, h("span", { text: tl("Open") })),
    ),
    sessionsBody,
  );

  const chatForm = h(
    "form",
    { class: "desk-chat-form", onsubmit: (e) => {
      e.preventDefault();
      const text = chatInput.value.trim();
      if (!text) return;
      chatInput.value = "";
      actions.askChat(text);
    } },
    chatInput,
    h("button", { class: "desk-send", type: "submit", title: tl("Send") }, svg(ICONS.arrowUp, 18)),
  );
  const chatPanel = h(
    "section",
    { class: "desk-panel desk-chat" },
    h(
      "div",
      { class: "desk-panel-head" },
      h("h2", { text: tl("Chat") }),
      h("button", { class: "desk-more", title: tl("History"), onclick: () => actions.leaveFullscreenTo("history") }, h("span", { text: tl("History") })),
    ),
    chatHistoryEl,
    chatPreview,
    chatForm,
  );

  const shortcutsPanel = h(
    "section",
    { class: "desk-panel desk-shortcuts" },
    h("div", { class: "desk-panel-head" }, h("h2", { text: tl("Go to") })),
    h(
      "div",
      { class: "desk-tiles" },
      tile(ICONS.house, tl("Overview"), "overview", actions),
      tile(ICONS.star, tl("Today"), "hoje", actions),
      tile(ICONS.stack, tl("Local memory"), "memory", actions),
      tile(ICONS.plus, tl("Drop"), "upload", actions),
      tile(ICONS.terminal, tl("New Claude Code session"), "launch", actions),
      tile(ICONS.timer, tl("Pomodoro"), "pomodoro", actions),
      tile(ICONS.keyboardLine, tl("Shortcuts"), "shortcuts", actions),
      tile(ICONS.paletteLine, tl("Change theme"), "theme", actions),
    ),
  );

  const el = h("div", { class: "view desktop" }, hero, stats, h("div", { class: "desk-grid" }, sessionsPanel, chatPanel, shortcutsPanel));

  return {
    el,
    sync() {
      const tasks = State.tasks;
      statSessions.textContent = String(tasks.length);
      statWaiting.textContent = String(State.pendingApproval ? 1 : State.approvalQueue.length);
      const pct = dominantPct(State.planUsage);
      statPlan.textContent = pct == null ? "—" : `${Math.round(pct)}%`;
      statPlan.style.color = pct == null ? "" : planColor(pct);

      clear(sessionsBody);
      if (tasks.length === 0) {
        sessionsBody.append(h("p", { class: "desk-empty", text: tl("No sessions yet.") }));
      } else {
        for (const task of tasks) {
          const step = task.steps[task.steps.length - 1];
          sessionsBody.append(
            h(
              "div",
              {
                class: "desk-session",
                onclick: () => {
                  actions.setFocus(task.id);
                  actions.blip();
                },
              },
              h("span", { class: "desk-session-dot", style: `background:${task.color}` }),
              h(
                "div",
                { class: "desk-session-copy" },
                h("b", { text: task.name }),
                h("span", { text: step ? t(step) : t(task.state) }),
              ),
              h("span", { class: `desk-state desk-state-${task.state}`, text: t(task.state) }),
            ),
          );
        }
      }

      clear(chatHistoryEl);
      const turns = State.chatHistory.slice(-3);
      if (turns.length === 0) {
        chatPreview.textContent = t("No conversation yet.");
      } else {
        for (const msg of turns) {
          chatHistoryEl.append(
            h("div", { class: `desk-turn ${msg.role}` }, h("span", { text: msg.content })),
          );
        }
        chatPreview.textContent = "";
      }
    },
    focus() {
      chatInput.focus();
    },
  };
}
