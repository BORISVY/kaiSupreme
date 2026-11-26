// First-run / on-demand tour of the island. Pure step data: the island owns
// the overlay and only changes views when the user presses Next or Back.
// The steps are visible only while the tutorial is open — no timer, no polling.

import { N_ } from "../i18n/i18n";
import type { IslandViewName } from "./layout";

export interface TutorialStep {
  /** Stable id, used by tests and by the highlight element. */
  id: string;
  title: string;
  body: string;
  view: IslandViewName;
  /** An overlay opened after the view is shown, never on a timer. */
  overlay?: "palette" | "focus";
  /** CSS class/id inside the island outlined while the step is showing. */
  target: string;
}

/**
 * Ordered walkthrough: the island, its tabs, every newer screen, the two
 * overlays, the global keys and the header buttons. The Settings window is
 * described from the gear rather than opened, so the tour never loses focus.
 */
export const TUTORIAL_STEPS: readonly TutorialStep[] = [
  {
    id: "welcome",
    title: N_("Welcome to KAI"),
    body: N_("This is your island. It follows your agents and integrations without getting in the way."),
    view: "overview",
    target: "#views",
  },
  {
    id: "tabs",
    title: N_("Tabs and pills"),
    body: N_("The tabs open every screen. Pills show agent sessions; Ctrl+← and Ctrl+→ move between them."),
    view: "overview",
    target: ".tabs",
  },
  {
    id: "today",
    title: N_("Today"),
    body: N_("Today brings calls, reminders, permissions, focus and mentions together."),
    view: "hoje",
    target: ".hoje-card",
  },
  {
    id: "chat",
    title: N_("Chat and history"),
    body: N_("Ask KAI here; Ctrl+Enter sends. History keeps earlier conversations."),
    view: "prompt",
    target: "#views",
  },
  {
    id: "drop",
    title: N_("Drop and launch"),
    body: N_("Drop a file or window here, or start a new coding session in one click."),
    view: "upload",
    target: "#views",
  },
  {
    id: "memory",
    title: N_("Local memory"),
    body: N_("Local memory stores notes you can add, edit or forget."),
    view: "memory",
    target: ".memory-card",
  },
  {
    id: "pomodoro",
    title: N_("Pomodoro"),
    body: N_("The Pomodoro timer keeps focus and break times. Agent requests still break through."),
    view: "pomodoro",
    target: ".pomodoro-card",
  },
  {
    id: "keys",
    title: N_("Shortcuts"),
    body: N_("Every useful key is listed here. Click Change to rebind a global shortcut."),
    view: "shortcuts",
    target: ".shortcuts-card",
  },
  {
    id: "capture",
    title: N_("Quick capture"),
    body: N_("Ctrl+Alt+J opens quick capture: a note, a reminder or a question."),
    view: "capture",
    target: ".capture-card",
  },
  {
    id: "palette",
    title: N_("Command palette"),
    body: N_("Ctrl+/ opens the command palette. Filter, then press a key to jump anywhere."),
    view: "shortcuts",
    overlay: "palette",
    target: ".kai-palette",
  },
  {
    id: "focus",
    title: N_("Focus timer"),
    body: N_("Ctrl+/ then T opens the focus timer; quiet hours never silence agent requests."),
    view: "shortcuts",
    overlay: "focus",
    target: ".kai-focus",
  },
  {
    id: "header",
    title: N_("Settings"),
    body: N_("The gear opens Settings; mute, close and this help button live in the header."),
    view: "overview",
    target: ".header-actions",
  },
  {
    id: "done",
    title: N_("You're ready"),
    body: N_("You're ready. Replay the tutorial from the ? button any time."),
    view: "overview",
    target: "#header",
  },
];

export function tutorialStep(index: number): TutorialStep | null {
  return TUTORIAL_STEPS[index] ?? null;
}

/** Next/Back stay inside the tour; the last Next is what finishes it. */
export function tutorialAdvance(index: number, delta: 1 | -1): number {
  return Math.max(0, Math.min(TUTORIAL_STEPS.length - 1, index + delta));
}
