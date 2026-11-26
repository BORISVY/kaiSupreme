// Cyber Aurora: the visual layer, KAI Vivo, Orbit and the memory constellation.
// Everything here is local and pure except the two views, which are built
// against the same fake DOM as the rest of the island tests. No timer starts.

import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { installFakeDom } from "./fakedom.mjs";

installFakeDom();

const { DEFAULT_SETTINGS, State } = await import("../src/core/state.ts");
const { PALETTE_COMMANDS, rememberCommand } = await import("../src/core/palette.ts");
const { accentColor, sanitizeAccent, sanitizeTheme, themeDef } = await import("../src/core/theme.ts");
const { decayGlow, vivoReaction } = await import("../src/core/kai-vivo.ts");
const { orbitNodes, visibleSessions } = await import("../src/core/orbit.ts");
const { constellationPoints, memoryEdges, memoryTags, sharedTags } = await import("../src/core/constellation.ts");
const { buildHeader, buildViews } = await import("../src/views/views.ts");
const { buildOrbit } = await import("../src/views/orbit.ts");
const { buildTheme } = await import("../src/views/theme.ts");
const { buildMemory } = await import("../src/views/memory.ts");

beforeEach(() => {
  State.settings = { ...DEFAULT_SETTINGS };
  State.mode = "hidden";
  State.view = "overview";
  State.tasks = [];
  State.focusId = null;
});

test("the theme is a closed set and an accent is either a hex colour or nothing", () => {
  for (const id of [
    "cyber", "sunset", "matrix", "rainbow", "ocean", "forest", "ember", "violet", "frost", "gold",
  ]) assert.equal(sanitizeTheme(id), id);
  assert.equal(sanitizeTheme("disco"), "cyber");
  assert.equal(sanitizeTheme(null), "cyber");
  assert.equal(sanitizeAccent("#22D3EE"), "#22d3ee");
  for (const bad of ["#fff", "22d3ee", "#gggggg", "#22d3ee;red", "  "]) {
    assert.equal(sanitizeAccent(bad), "", `bad accent kept: ${bad}`);
  }
  assert.equal(accentColor("matrix", "#ABCDEF"), "#abcdef");
  assert.equal(accentColor("matrix", "junk"), themeDef("matrix").accent);
  assert.equal(themeDef("nope").id, "cyber");
});

test("KAI Vivo never emotes over a permission and always fades to zero", () => {
  const permission = vivoReaction("permission");
  assert.equal(permission.emote, null);
  assert.ok(permission.glow > 0);
  assert.equal(vivoReaction("finished").emote, "proud");
  assert.equal(vivoReaction("error").emote, "annoyed");
  assert.ok(Math.abs(decayGlow(0.8, 0.5, 1000) - 0.3) < 1e-9);
  assert.equal(decayGlow(0.8, 2, 1000), 0);
  assert.equal(decayGlow(0, 16, 1000), 0);
});

test("sessions orbit in the same place until the phase moves", () => {
  const sessions = [
    { id: "claude", name: "Claude", color: "#22d3ee", state: "working" },
    { id: "codex", name: "Codex", color: "#a78bfa", state: "approval" },
  ];
  const a = orbitNodes(sessions, 500, 214, 0);
  const b = orbitNodes(sessions, 500, 214, 0);
  const moved = orbitNodes(sessions, 500, 214, 1);
  assert.deepEqual(a, b);
  assert.notEqual(a[0].x, moved[0].x);
  assert.equal(a[1].radius, 11, "a waiting request reads bigger");
  assert.equal(visibleSessions([...sessions, ...sessions], 2).length, 2);
  assert.deepEqual(orbitNodes([], 500, 214), []);
});

test("the memory constellation links local tags without sending anything", () => {
  const notes = [
    { id: "1", text: "#KAI meeting https://example.test" },
    { id: "2", text: "#KAI notes on 12/03" },
    { id: "3", text: "unrelated thought" },
  ];
  assert.ok(memoryTags(notes[0].text).includes("#kai"));
  assert.ok(memoryTags(notes[0].text).includes("#link"));
  assert.ok(memoryTags(notes[2].text).length > 0, "a plain note still gets a word tag");
  assert.deepEqual(memoryEdges(notes).map((e) => [e.a, e.b]), [["1", "2"]]);
  assert.deepEqual(sharedTags(notes).map((t) => t.tag), ["#kai"]);
  const points = constellationPoints(notes, 500, 156);
  assert.equal(points.length, 3);
  assert.deepEqual(points, constellationPoints(notes, 500, 156));
  assert.deepEqual(constellationPoints([], 500, 156), []);
});

test("the recent macros are appended after the shipped palette keys", () => {
  assert.deepEqual(PALETTE_COMMANDS.slice(0, 11).map((c) => c.key), ["1", "M", "J", "D", "F", "P", "T", "6", "K", "?", ","]);
  assert.deepEqual(PALETTE_COMMANDS.slice(-3).map((c) => c.id), ["orbit", "theme", "games"]);
  assert.deepEqual(rememberCommand(["theme", "orbit"], "orbit"), ["orbit", "theme"]);
  assert.deepEqual(rememberCommand(["orbit"], "orbit"), ["orbit"]);
  assert.deepEqual(rememberCommand(["orbit"], ""), ["orbit"]);
});

test("Orbit only ticks while its view is open, so a folded island stays at 0% CPU", () => {
  const orbit = buildOrbit();
  assert.ok(orbit.el.classList.contains("orbit"));
  assert.equal(orbit.tick(1000), false, "an empty orbit draws nothing");
  State.tasks = [{ id: "claude", name: "Claude", color: "#22d3ee", state: "working", stepIndex: 0, steps: [], source: "claudeCode", isIntegration: false }];
  State.mode = "hidden";
  State.view = "orbit";
  assert.equal(orbit.tick(1000), false, "the island is folded");
  State.mode = "expanded";
  assert.equal(orbit.tick(1000), true);
});

test("Theme Studio saves through the shared action and marks the preset", () => {
  const saved = [];
  const view = buildTheme({ setTheme: (...args) => saved.push(args) });
  const cards = view.el.find(".theme-card");
  assert.equal(cards.length, 10);
  cards[2].fire("click"); // "matrix"
  cards[4].fire("click"); // "ocean", one of the six new presets
  assert.deepEqual(saved, [["matrix", ""], ["ocean", ""]]);
  State.settings.theme = "ocean";
  view.sync();
  assert.equal(cards[4].classList.contains("on"), true);
  assert.equal(cards[0].classList.contains("on"), false);
  State.settings.theme = "bad";
  view.sync();
  assert.equal(cards[0].classList.contains("on"), true, "a bad value falls back to cyber");
});

test("local memory has an explicit constellation toggle beside its list", () => {
  const view = buildMemory({ keyboard() {} });
  const [list, graph] = view.el.find(".memory-mode");
  const canvas = view.el.querySelector(".memory-graph");
  assert.equal(list.classList.contains("on"), true);
  assert.equal(canvas.style.display, "none");
  graph.fire("click");
  assert.equal(graph.classList.contains("on"), true);
  assert.equal(canvas.style.display, "");
  list.fire("click");
  assert.equal(canvas.style.display, "none");
});

test("the header exposes Orbit, Game prices and theme after Shortcuts, and Settings links to the studio", () => {
  const opened = [];
  const actions = {
    blip() {},
    collapse() {},
    openTutorial() {},
    setView: (v) => opened.push(v),
    toggleSound() {},
  };
  const header = buildHeader(actions);
  header.sync();
  const tabs = header.el.querySelector(".tabs").children;
  assert.equal(tabs.length, 11);
  assert.equal(tabs[8].getAttribute("title"), "Shortcuts");
  assert.equal(tabs[9].getAttribute("title"), "Orbit");
  assert.equal(tabs[10].getAttribute("title"), "Game prices");
  tabs[9].fire("click");
  tabs[10].fire("click");
  const themeButton = header.el.querySelector(".theme-check");
  assert.ok(themeButton, "the main screen has a Change theme button");
  assert.equal(themeButton.getAttribute("title"), "Change theme · Cyber aurora");
  State.settings.theme = "ocean";
  header.sync();
  assert.equal(themeButton.getAttribute("title"), "Change theme · Ocean blue");
  assert.equal(themeButton.getAttribute("aria-label"), "Change theme · Ocean blue");
  State.settings.theme = "cyber";
  themeButton.fire("click");
  assert.deepEqual(opened, ["orbit", "games", "theme"]);

  window.addEventListener = () => {}; // the overview's Escape listener is webview-only
  const views = buildViews({ ...actions, askChat() {}, setFocus() {} }, () => {});
  assert.ok(views.has("orbit"));
  assert.ok(views.has("theme"));
  assert.ok(views.has("games"));
  views.get("settings").el.querySelector(".theme-link").fire("click");
  assert.deepEqual(opened, ["orbit", "games", "theme", "theme"]);
});
