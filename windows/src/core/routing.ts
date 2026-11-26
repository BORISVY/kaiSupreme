/** Decisions from src-tauri/src/routing.rs, for the Settings panel. */
export interface RoutingDecision {
  task: string;
  taskLabel: string;
  provider: string;
  model: string;
  reason: string;
  at: number;
}

export interface RoutingRule {
  provider: string;
  model: string;
}

export const ROUTING_TASKS = ["chat", "agent", "voice", "whatsapp", "telegram"] as const;
export type RoutingTask = (typeof ROUTING_TASKS)[number];

export const TASK_LABELS: Record<RoutingTask, string> = {
  chat: "Chat",
  agent: "Agent",
  voice: "Voice",
  whatsapp: "WhatsApp",
  telegram: "Telegram",
};

/** An unset rule keeps the chat's provider and model. */
export const EMPTY_RULE: RoutingRule = { provider: "", model: "" };
