// KAI's own agent asks for the computer through the card that already ships:
// before it clicks, types or presses a key, voice/agent.rs puts the action on
// the island and waits. This shows the amber Allow/Deny card the coding agents
// use, names KAI as the asker, and sends the answer back with
// agent_confirm_answer (the requestId carries AGENT_REQUEST_PREFIX, so
// island.ts knows where to route the decision).

import { IS_TAURI, onEvent } from "../core/bridge";
import type { IslandViewName } from "../core/layout";
import { State, type ApprovalInfo } from "../core/state";

/** What voice/agent.rs sends before acting: what it is about to do. */
interface AgentAsk {
  requestId: string;
  /** A short title for the action ("Click", "Type", "Bring a window forward"…). */
  title: string;
  /** The one line the user reads: the click, the text, the keys. */
  detail: string;
}

/** What the card needs from the island (keeps this module's import light). */
interface AgentHost {
  alert(view: IslandViewName): void;
}

export function registerAgentHandlers(island: AgentHost) {
  if (!IS_TAURI) return;
  void onEvent<AgentAsk>("agent-ask", (ask) => {
    if (!ask?.requestId) return;
    const info: ApprovalInfo = {
      requestId: ask.requestId,
      sessionId: "",
      // Not one pill's task: the card is KAI's own ("who" names it), so
      // nothing else in the island is touched when it closes.
      pillId: "coucou",
      tool: ask.title,
      command: ask.detail,
      who: "KAI",
    };
    // Another card is up: this one waits in line and comes up when it is done.
    if (State.pendingApproval) {
      State.approvalQueue.push(info);
      return;
    }
    State.beginApproval(info);
    island.alert("approval");
  });
}
