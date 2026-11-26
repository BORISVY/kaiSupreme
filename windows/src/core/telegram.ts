/** The page's copy of Rust's Telegram state (src-tauri/src/telegram/mod.rs). */

export interface TgMessage {
  id: number;
  sender: string;
  text: string;
  at: number;
  fromMe: boolean;
}

export interface TgChat {
  id: string;
  name: string;
  group: boolean;
  unread: number;
  lastAt: number;
  preview: string;
  messages: TgMessage[];
}

export interface TgIslandView {
  on: boolean;
  connected: boolean;
  botName: string;
  chats: TgChat[];
  unread: number;
  autoReply: boolean;
  sending: boolean;
  error: string | null;
}

export interface TgPrefs {
  enabled: boolean;
  autoReply: boolean;
  suggestOnly: boolean;
  saveReplies: boolean;
  muteGroups: boolean;
  ignored: string[];
  noReply: string[];
}

export interface TgSettingsView {
  prefs: TgPrefs;
  hasToken: boolean;
  botName: string;
  pillActive: boolean;
  error: string | null;
}

export interface TgReply {
  chat: string;
  text: string;
  at: number;
}

export interface TgTestResult {
  ok: boolean;
  message: string;
}

export interface TgPillEvent {
  name: string;
  unread: number;
  quiet: boolean;
}

export const IDLE_TELEGRAM: TgIslandView = {
  on: false,
  connected: false,
  botName: "",
  chats: [],
  unread: 0,
  autoReply: false,
  sending: false,
  error: null,
};

/** Shared with the island handler, like `WhatsApp` in core/whatsapp.ts. */
export const Telegram = {
  view: { ...IDLE_TELEGRAM } as TgIslandView,
};

export const TELEGRAM_ID = "integration_telegram";

/** Initials for a chat with no avatar, like the WA card. */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return "#";
  return (words[0][0] ?? "#") + (words[1]?.[0] ?? "");
}

/** The time beside a message, in the island's short style. */
export function shortTime(at: number): string {
  if (!at) return "";
  const d = new Date(at);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}
