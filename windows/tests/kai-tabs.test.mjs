// The three new tabs' pure rules: a capture keeps an absolute due date, the
// palette matches without accents, and focus totals stay local to this week.

import { test } from "node:test";
import assert from "node:assert/strict";
import { parseCapture, withKind } from "../src/core/capture.ts";
import { commandScore, normalizeCommand } from "../src/core/palette.ts";
import { focusMinutesThisWeek, weekStart } from "../src/core/focus.ts";
import { installFakeDom } from "./fakedom.mjs";

installFakeDom();

const NOW = new Date(2026, 10, 25, 12, 0).getTime(); // Wednesday, local time

test("a capture chooses a destination and keeps an absolute due date", () => {
  assert.deepEqual(parseCapture("  note: ligar ao João ", NOW), { kind: "note", text: "ligar ao João" });
  assert.deepEqual(parseCapture("chat: como vai?", NOW), { kind: "chat", text: "como vai?" });
  assert.deepEqual(parseCapture("remind 10m ligar", NOW), {
    kind: "reminder", text: "ligar", due: NOW + 10 * 60_000,
  });
  assert.equal(parseCapture("remind 1h30m ligar", NOW).due, NOW + 90 * 60_000);
  assert.equal(parseCapture("remind 9999m ligar", NOW).due, NOW + 24 * 60 * 60_000);
  assert.equal(parseCapture("What's new?", NOW).kind, "chat");
  assert.equal(parseCapture("uma nota simples", NOW).kind, "note");
  // A card built before an input has a value still draws safely.
  assert.deepEqual(parseCapture(undefined, NOW), { kind: "note", text: "" });
});

test("switching a capture to a reminder never uses a relative timestamp", () => {
  const plan = parseCapture("ligar ao João", NOW);
  assert.deepEqual(withKind(plan, "reminder", NOW), {
    kind: "reminder", text: "ligar ao João", due: NOW + 10 * 60_000,
  });
  assert.deepEqual(withKind(plan, "chat", NOW), { kind: "chat", text: "ligar ao João" });
});

test("the palette ignores accents and ranks a direct hit first", () => {
  assert.equal(normalizeCommand("Memória"), "memoria");
  assert.equal(commandScore("", "Today"), 0);
  assert.equal(commandScore("xyzq", "Today"), null);
  const memory = commandScore("memoria", "Memória", ["memory"]);
  assert.ok(memory != null);
  assert.ok(memory > commandScore("memoria", "Busiest processes", ["cpu"]));
  assert.ok(commandScore("rapida", "Quick capture", ["rapida"]) != null);
});

test("the weekly focus total is Monday-to-now, local, and capped", () => {
  const monday = weekStart(NOW);
  assert.equal(new Date(monday).getDay(), 1);
  const sessions = [
    { endedAt: monday - 60_000, minutes: 25 },       // last week
    { endedAt: monday + 60 * 60_000, minutes: 25 },   // this week
    { endedAt: monday + 2 * 60 * 60_000, minutes: 30 },
    { endedAt: NOW + 60 * 60_000, minutes: 25 },      // not yet finished
    { endedAt: NOW - 60_000, minutes: 999 },          // capped
  ];
  assert.equal(focusMinutesThisWeek(sessions, NOW), 25 + 30 + 120);
  assert.equal(focusMinutesThisWeek(undefined, NOW), 0);
});
