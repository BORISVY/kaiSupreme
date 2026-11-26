// Read-only heads-up (src/island/notice.ts): a Rust note opens the plain note
// card, never an Allow/Deny approval, and never replaces a real approval card.

import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { emit } from "./tauri.mjs";
import { State } from "../src/core/state.ts";
import { registerNoticeHandlers } from "../src/island/notice.ts";

let shown;
let switched;
const host = {
  alert: (view) => shown.push(view),
  setView: (view) => switched.push(view),
};

beforeEach(() => {
  shown = [];
  switched = [];
  State.noteMessage = null;
  State.mode = "hidden";
  State.view = "overview";
  State.pendingApproval = null;
  State.approvalQueue.length = 0;
  registerNoticeHandlers(host);
});

test("a note opens the plain card, without an approval or an answer", () => {
  emit("agent-note", { title: "Mochi", message: "Rebeca perguntou para você qual é a data do aniversário do José" });
  assert.deepEqual(shown, ["note"]);
  assert.deepEqual(switched, []);
  assert.equal(State.noteMessage, "Mochi — Rebeca perguntou para você qual é a data do aniversário do José");
  assert.equal(State.pendingApproval, null);
});

test("a note never takes the place of a waiting permission card", () => {
  State.pendingApproval = { requestId: "agent-1", tool: "Click", command: "OK", pillId: "coucou" };
  emit("agent-note", { title: "Mochi", message: "Rebeca disse que o José faz anos sábado" });
  assert.deepEqual(shown, []);
  assert.equal(State.noteMessage, null);
});

test("an empty note is ignored", () => {
  emit("agent-note", { title: "Mochi", message: "   " });
  assert.deepEqual(shown, []);
  assert.equal(State.noteMessage, null);
});
