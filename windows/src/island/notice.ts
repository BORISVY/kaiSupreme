// Read-only heads-up from Rust (WhatsApp notes and other one-line notices).
// It uses the plain note card that already ships: no Allow/Deny buttons, no
// pinning, no request id, nothing to answer. The note has already been saved and
// sent by the time this card appears; it is only here so the user sees it.

import { IS_TAURI, onEvent } from "../core/bridge";
import type { VivoEvent } from "../core/kai-vivo";
import type { IslandViewName } from "../core/layout";
import { State } from "../core/state";

interface AgentNote {
  title: string;
  message: string;
}

interface NoticeHost {
  alert(view: IslandViewName): void;
  setView(view: IslandViewName): void;
  /** Optional in tests: KAI's visible reaction to the note. */
  vivo?(event: VivoEvent): void;
}

/** Long enough to read one line, short enough not to sit in the notch all day. */
const SHOW_FOR_MS = 6000;

export function registerNoticeHandlers(island: NoticeHost) {
  if (!IS_TAURI) return;
  let timer: number | undefined;
  void onEvent<AgentNote>("agent-note", (note) => {
    const message = note?.message?.trim();
    if (!message) return;
    // A real approval card must never be replaced by a notice.
    if (State.pendingApproval || State.approvalQueue.length) return;
    const title = note.title?.trim();
    State.noteMessage = title ? `${title} — ${message}` : message;
    island.alert("note");
    island.vivo?.("reminder");
    if (timer !== undefined) window.clearTimeout(timer);
    const next = window.setTimeout(() => {
      if (State.mode === "expanded" && State.view === "note") island.setView(State.defaultView());
      State.noteMessage = null;
    }, SHOW_FOR_MS) as unknown as { unref?: () => void };
    next.unref?.(); // the tests run in Node: this timer must not keep them alive
    timer = next as unknown as number;
  });
}
