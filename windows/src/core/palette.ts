// Local command matching for Ctrl+/: no package, no network, no process list.
// Accents and case are ignored so "memoria" finds "Memória".

import { N_ } from "../i18n/i18n";

/**
 * The commands Ctrl+/ offers, in their display order. The island supplies the
 * `run` function for each id; the Shortcuts tab shows the same keys, so there
 * is one list to keep in step instead of two.
 */
export const PALETTE_COMMANDS: readonly {
  id: string;
  key: string;
  label: string;
  keywords: readonly string[];
}[] = [
  { id: "today", key: "1", label: N_("Today"), keywords: ["hoje", "day", "agenda", "calendar"] },
  { id: "memory", key: "M", label: N_("Local memory"), keywords: ["memoria", "memory", "lembrar", "forget"] },
  { id: "capture", key: "J", label: N_("Quick capture"), keywords: ["capture", "note", "reminder", "chat", "rapida"] },
  { id: "digest", key: "D", label: N_("Summary"), keywords: ["digest", "resumo", "day"] },
  { id: "focusMode", key: "F", label: N_("Focus mode"), keywords: ["whatsapp", "quiet", "silencio"] },
  { id: "processes", key: "P", label: N_("Busiest processes"), keywords: ["cpu", "system", "processos"] },
  { id: "focusTimer", key: "T", label: N_("Focus timer"), keywords: ["pomodoro", "clock", "cronometro"] },
  { id: "pomodoro", key: "6", label: N_("Pomodoro"), keywords: ["focus", "tab", "timer"] },
  { id: "shortcuts", key: "K", label: N_("Shortcuts"), keywords: ["atalhos", "keys", "hotkeys", "teclas"] },
  { id: "tutorial", key: "?", label: N_("Tutorial"), keywords: ["help", "ajuda", "guide", "intro"] },
  { id: "settings", key: ",", label: N_("Settings"), keywords: ["preferences", "config", "definicoes"] },
  // Appended, never inserted: every key above keeps its place and meaning.
  { id: "orbit", key: "O", label: N_("Orbit"), keywords: ["sessions", "agentes", "constelacao", "orbita"] },
  { id: "theme", key: "C", label: N_("Theme studio"), keywords: ["neon", "cores", "tema", "theme", "aurora"] },
  { id: "games", key: "G", label: N_("Game prices"), keywords: ["steam", "epic", "jogos", "preco", "price"] },
];

/** Last commands used, newest first. Memory only: nothing is written to disk. */
export function rememberCommand(history: readonly string[], id: string, limit = 6): string[] {
  if (!id) return [...history];
  return [id, ...history.filter((entry) => entry !== id)].slice(0, Math.max(0, limit));
}


export function normalizeCommand(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
}

function subsequence(query: string, text: string): number | null {
  let at = 0, gaps = 0;
  for (const char of query) {
    const found = text.indexOf(char, at);
    if (found < 0) return null;
    gaps += found - at;
    at = found + 1;
  }
  return Math.max(1, 40 - gaps);
}

/**
 * Best score of `query` against the label and its keywords, or null when the
 * command does not match. Prefixes outrank substrings, which outrank a loose
 * subsequence, so a short query still puts the obvious action first.
 */
export function commandScore(query: string, label: string, keywords: readonly string[] = []): number | null {
  const q = normalizeCommand(query);
  if (!q) return 0;
  let best: number | null = null;
  for (const field of [label, ...keywords]) {
    const text = normalizeCommand(field);
    if (!text) continue;
    let score: number | null = null;
    if (text.startsWith(q)) score = text === q ? 120 : 100;
    else if (text.split(/\s+/).some((word) => word.startsWith(q))) score = 80;
    else if (text.includes(q)) score = 60;
    else score = subsequence(q, text);
    if (score != null && (best == null || score > best)) best = score;
  }
  return best;
}
