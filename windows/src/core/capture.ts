// Quick capture: one line in, one of three local destinations.
//
// The parser is pure and has no clock of its own: the caller passes `now` so
// a reminder keeps an absolute Unix-ms due date. Nothing is sent, stored or
// polled here.

export type CaptureKind = "note" | "reminder" | "chat";

export interface CapturePlan {
  kind: CaptureKind;
  text: string;
  /** Unix ms, only for reminders. */
  due?: number;
}

/** `10m`, `1h30m` and `45s`; the default is ten minutes from `now`. */
function minutesIn(raw: string): { minutes: number; rest: string } | null {
  const m = /^\s*(?:(\d+)\s*h)?\s*(?:(\d+)\s*m(?:in)?)?\s*(?:(\d+)\s*s(?:ec)?)?\s*[:\-–]?\s*(.*)$/i.exec(raw);
  if (!m) return null;
  const hours = Number(m[1] ?? 0), mins = Number(m[2] ?? 0), secs = Number(m[3] ?? 0);
  if (!hours && !mins && !secs) return null;
  const minutes = Math.max(1, Math.min(24 * 60, Math.round(hours * 60 + mins + secs / 60)));
  return { minutes, rest: m[4].trim() };
}

function prefix(raw: string, names: readonly string[]): string | null {
  for (const name of names) {
    const at = raw.toLowerCase().indexOf(`${name}:`);
    if (at === 0) return raw.slice(name.length + 1).trim();
    // `remind 10m wash the car`: the prefix has no colon before the amount.
    if (!raw.includes(":") && at === 0) return raw.slice(name.length).trim();
  }
  return null;
}

/**
 * Decide where one captured line goes. Explicit prefixes win; otherwise a
 * question goes to the chat and a plain statement becomes a quick note.
 */
export function parseCapture(raw: string, now: number): CapturePlan {
  const text = typeof raw === "string" ? raw.trim() : "";
  if (!text) return { kind: "note", text: "" };

  const note = prefix(text, ["note", "nota", "anote"]);
  if (note != null) return { kind: "note", text: note };

  const chat = prefix(text, ["chat", "ask", "pergunta", "perguntar"]);
  if (chat != null) return { kind: "chat", text: chat };

  for (const name of ["remind", "reminder", "lembre", "lembrar", "lembrete"]) {
    const lower = text.toLowerCase();
    if (!lower.startsWith(name)) continue;
    let body = text.slice(name.length).trim();
    const amount = minutesIn(body);
    let minutes = 10;
    if (amount) {
      minutes = amount.minutes;
      body = amount.rest;
    } else {
      body = body.replace(/^[:–\-]\s*/, "").trim();
    }
    if (!body) return { kind: "reminder", text: "", due: now + minutes * 60_000 };
    return { kind: "reminder", text: body, due: now + minutes * 60_000 };
  }

  if (/\?$/.test(text)) return { kind: "chat", text };
  return { kind: "note", text };
}

/** Overrides the automatic choice from the three buttons in the capture card. */
export function withKind(plan: CapturePlan, kind: CaptureKind, now: number): CapturePlan {
  if (plan.kind === kind) return plan;
  if (kind === "reminder") {
    return { kind, text: plan.text, due: now + 10 * 60_000 };
  }
  return { kind, text: plan.text };
}
