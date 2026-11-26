// The chat view (src/views/chat.ts) on a fake DOM, through the real bridge:
// the model switcher asks for a provider's models only once it is picked and
// has a key, picking saves the settings, and a streamed answer grows in place.

import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { installFakeDom } from "./fakedom.mjs";
import { calls, emit, internals, sent } from "./tauri.mjs";

installFakeDom();
const { buildPrompt } = await import("../src/views/chat.ts");
const { DEFAULT_SETTINGS, State } = await import("../src/core/state.ts");

/** What the mocked Rust side answers, by command. */
let answers;
const plainInvoke = internals.invoke;
internals.invoke = async (cmd, args) => {
  const result = await plainInvoke(cmd, args);
  if (cmd in answers) return typeof answers[cmd] === "function" ? answers[cmd](args) : answers[cmd];
  return result;
};

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

let view;
beforeEach(() => {
  calls.length = 0;
  answers = {};
  State.settings = { ...DEFAULT_SETTINGS, chatModels: {} };
  State.chatHistory = [];
  State.stateOverride = null;
  State.view = "prompt";
  State.droppedFile = null;
  State.clipboardText = null;
  view = buildPrompt(() => {});
  view.sync();
});

const $ = (cls) => view.el.querySelector(cls);
const chips = () => view.el.find(".picker-chip").map((c) => c.textContent);
const models = () => view.el.find(".picker-model").map((m) => m.textContent);

test("the model button shows the active provider's model", () => {
  assert.equal($(".model-name").textContent, "claude-opus-5");
  State.settings = { ...State.settings, chatProvider: "google" };
  view.sync();
  assert.equal($(".model-name").textContent, "gemini-2.0-flash");
  State.settings = { ...State.settings, chatProvider: "ollama" };
  view.sync();
  assert.equal($(".model-name").textContent, "Choose a model");
});

test("a provider without a key is never asked for its models", async () => {
  answers.secret_present = false;
  answers.claude_ready = false;
  $(".model-btn").fire("click");
  await flush();
  assert.ok($(".chat-body").classList.contains("picking"));
  assert.deepEqual(chips(), ["Anthropic", "Google", "OpenAI", "OpenRouter"]);
  assert.equal(sent("claude_ready").length, 1);
  assert.deepEqual(sent("chat_models"), []);
  assert.match($(".picker-status").textContent, /No API key/);
});

test("without a key, Claude Code standing in still lists Claude's models", async () => {
  answers.secret_present = false;
  answers.claude_ready = true;
  answers.chat_models = [{ id: "claude-opus-5", label: "Claude Opus 5" }];
  $(".model-btn").fire("click");
  await flush();
  assert.deepEqual(sent("secret_present"), []);
  assert.deepEqual(sent("chat_models"), [{ provider: "anthropic" }]);
  assert.deepEqual(models(), ["Claude Opus 5"]);
});

test("with a key, the models are listed and picking one saves it", async () => {
  answers.secret_present = true;
  answers.claude_ready = true;
  answers.chat_models = [
    { id: "claude-opus-5", label: "Claude Opus 5" },
    { id: "claude-sonnet-5", label: "Claude Sonnet 5" },
  ];
  $(".model-btn").fire("click");
  await flush();
  assert.deepEqual(sent("chat_models"), [{ provider: "anthropic" }]);
  assert.deepEqual(models(), ["Claude Opus 5", "Claude Sonnet 5"]);
  view.el.find(".picker-model")[1].fire("click");
  assert.equal(State.settings.model, "claude-sonnet-5");
  assert.equal(sent("save_settings").at(-1).settings.model, "claude-sonnet-5");
  assert.ok(!$(".chat-body").classList.contains("picking"));
  assert.equal($(".model-name").textContent, "claude-sonnet-5");
});

test("switching provider saves it and asks the new provider only", async () => {
  answers.secret_present = (args) => args.key === "google-api-key";
  answers.chat_models = (args) => (args.provider === "google" ? [{ id: "gemini-2.5-flash", label: "gemini-2.5-flash" }] : []);
  $(".model-btn").fire("click");
  await flush();
  assert.deepEqual(sent("chat_models"), []);
  view.el.find(".picker-chip")[1].fire("click");
  await flush();
  assert.equal(State.settings.chatProvider, "google");
  assert.deepEqual(sent("chat_models"), [{ provider: "google" }]);
  // The saved model was not offered: the flash one is kept instead, and saved.
  assert.equal(State.settings.chatModels.google, "gemini-2.5-flash");
  assert.equal(sent("save_settings").at(-1).settings.chatModels.google, "gemini-2.5-flash");
  assert.deepEqual(models(), ["gemini-2.5-flash"]);
});

test("a local answer streams into one reply, then the finished text replaces it", async () => {
  let finish;
  answers.chat_send = () => new Promise((resolve) => (finish = resolve));
  const input = $(".chat-input");
  input.value = "hello";
  $(".send-btn").fire("click");
  await flush();
  view.sync(); // what State.notify() does in the island
  assert.ok($(".model-btn").disabled, "no switching mid-answer");
  assert.ok($(".typing"), "dots until the first visible text");

  emit("chat-delta", ""); // still thinking
  assert.ok($(".typing"));
  emit("chat-delta", "Hel");
  emit("chat-delta", "Hello **there**");
  view.sync(); // another view update mid-stream must not wipe the live answer
  assert.equal($(".typing"), null);
  const replies = view.el.find(".reply");
  assert.equal(replies.length, 1);
  assert.equal(replies[0].find("STRONG")[0].textContent, "there");

  finish({ text: "Hello **there**!" });
  await flush();
  view.sync();
  assert.equal(view.el.find(".reply").length, 1);
  assert.equal(view.el.find(".reply")[0].textContent, "Hello there!");
  assert.deepEqual(State.chatHistory.map((m) => m.role), ["user", "assistant"]);
  assert.ok(!$(".model-btn").disabled);
});

test("once the answer is in, the field takes the focus back, enabled", async () => {
  let finish;
  answers.chat_send = () => new Promise((resolve) => (finish = resolve));
  const input = $(".chat-input");
  const focused = [];
  input.focus = () => focused.push(input.disabled ? "disabled" : "enabled");
  input.value = "hello";
  $(".send-btn").fire("click");
  await flush();
  view.sync(); // mid-answer: the field is disabled
  assert.ok(input.disabled);

  finish({ text: "Hi!" });
  await flush(); // no sync yet: in the island it runs on the next frame
  assert.equal(input.disabled, false);
  assert.deepEqual(focused, ["enabled"]);
});

test("a failed answer leaves the chat for the note without taking the focus", async () => {
  answers.chat_send = () => Promise.reject(new Error("no key"));
  const input = $(".chat-input");
  const focused = [];
  input.focus = () => focused.push(true);
  input.value = "hello";
  $(".send-btn").fire("click");
  await flush();
  await flush();
  assert.equal(State.view, "note");
  assert.deepEqual(focused, []);
});

test("KAI's local memory is a chat-only panel, read on open and written only by a click", async () => {
  State.mode = "expanded";
  State.view = "prompt";
  view.sync();
  const panel = $(".kai-memory");
  assert.ok(panel, "the panel is mounted with the chat");
  assert.deepEqual($(".chat-log").find(".kai-memory"), [], "a sibling of the log, which is redrawn");
  assert.equal(sent("kai_memory_list").length, 0, "no polling while the panel is closed");

  $(".kai-memory-btn").fire("click");
  assert.equal(sent("kai_memory_list").length, 1);
  await flush();
  assert.ok(panel.classList.contains("on"));

  answers.kai_memory_add = [{ id: "note-1", text: "Ligar ao João", created: 1 }];
  const input = $(".kai-memory-input");
  input.value = "Ligar ao João";
  $(".kai-memory-save").fire("click");
  await flush();
  assert.deepEqual(sent("kai_memory_add"), [{ text: "Ligar ao João" }]);
  assert.match($(".kai-memory-list").textContent, /Ligar ao João/);

  answers.kai_memory_remove = [];
  $(".kai-memory-remove").fire("click");
  await flush();
  assert.deepEqual(sent("kai_memory_remove"), [{ id: "note-1" }]);
  assert.match($(".kai-memory-list").textContent, /Nothing saved yet/);

  State.view = "overview";
  view.sync();
  assert.equal(panel.classList.contains("on"), false, "it closes when the chat is left");
});

test("the clipboard chip reads only on click and sends the text with the first question", async () => {
  State.mode = "expanded";
  State.view = "prompt";
  view.sync();
  assert.equal(sent("kai_clipboard_text").length, 0, "nothing is read on load");

  answers.kai_clipboard_text = "  const R = W * 0.3;  ";
  $(".kai-clip-btn").fire("click");
  await flush();
  assert.deepEqual(sent("kai_clipboard_text"), [{}]);
  assert.equal(State.clipboardText, "  const R = W * 0.3;  ");
  view.sync();
  assert.match($(".chip-row").textContent, /Copied text/);

  answers.chat_send = { text: "ok" };
  const input = $(".chat-input");
  input.value = "Explain this";
  $(".send-btn").fire("click");
  await flush();
  await flush();
  assert.deepEqual(sent("chat_send")[0].context, { kind: "text", text: "  const R = W * 0.3;  " });
  assert.equal(State.clipboardText, null, "the note does not ride into the next turn");
});

test("the converter button opens the card and reads no file on its own", () => {
  let opened = 0;
  const other = buildPrompt(() => {}, () => { opened++; });
  other.el.querySelector(".kai-convert-btn").fire("click");
  assert.equal(opened, 1);
  assert.equal(sent("kai_convert_pick").length, 0);
  assert.equal(sent("kai_convert_run").length, 0);
});
