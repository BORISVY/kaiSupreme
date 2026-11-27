// Fase 5 — performance and responsiveness. No layout table, DPR cap, body
// radius or frame-loop condition may drift while KAI's pixels change.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { botPosition, islandSize, VIEW_LAYOUTS } from "../src/core/layout.ts";
import { createCharacter } from "../src/mochi/character.ts";

const source = (relative) => readFileSync(fileURLToPath(new URL(`../src/${relative}`, import.meta.url)), "utf8");

function fakeContext() {
  const calls = { fill: 0, arc: 0 };
  const gradient = { addColorStop() {} };
  return new Proxy({}, {
    get(target, prop) {
      if (prop === "calls") return calls;
      if (typeof prop !== "string" || prop in target) return target[prop];
      if (prop === "createLinearGradient" || prop === "createRadialGradient") {
        return () => gradient;
      }
      return () => { if (prop in calls) calls[prop]++; };
    },
    set(target, prop, value) {
      target[prop] = value;
      return true;
    },
  });
}

test("every canvas that sizes a bitmap caps DPR at 2", () => {
  const files = [
    "upload/canvas.ts", "mochi/minibots.ts", "views/recap.ts", "hub/hero.ts",
    "desktop/main.ts", "views/wardrobe.ts", "pill/main.ts", "island/island.ts",
  ];
  for (const file of files) {
    assert.match(source(file), /Math\.min\(2, window\.devicePixelRatio \|\| 1\)/, file);
  }
});

test("the body radius stays R = W * 0.3 in both the engine and KAI", () => {
  for (const file of ["mochi/engine.ts", "mochi/kai/renderer.ts"]) {
    assert.match(source(file), /const R = W \* 0\.3;/, file);
  }
  for (const file of [
    "mochi/kai/renderer.ts", "mochi/kai/draw.ts", "mochi/character.ts",
    "upload/canvas.ts", "mochi/greeting.ts",
  ]) {
    assert.doesNotMatch(source(file), /new Path2D/, file);
  }
});

test("local memory and the digest are read on demand, never polled", () => {
  const bridge = source("core/bridge.ts");
  assert.match(bridge, /kaiMemoryList: \(\) => call<MemoryEntry\[\]>\("kai_memory_list"\)/);
  assert.match(bridge, /kaiDigest: \(\) => call<DigestView>\("kai_digest"\)/);
  const chat = source("views/chat.ts");
  assert.doesNotMatch(chat, /setInterval\(/, "the memory panel has no timer of its own");
  assert.equal((chat.match(/Bridge\.kaiMemoryList\(/g) ?? []).length, 1, "read once when opened");
  const island = source("island/island.ts");
  assert.equal((island.match(/Bridge\.kaiDigest\(/g) ?? []).length, 1, "read once when Ctrl+D opens it");
});

test("the existing island geometry is untouched; new tabs only add rows", () => {
  // `desktop` is the session-only full-screen dashboard; the 32 shipped cards
  // keep their geometry, and this count only grows with genuinely new views.
  assert.equal(Object.keys(VIEW_LAYOUTS).length, 33);
  assert.deepEqual(VIEW_LAYOUTS.pomodoro, {
    height: 232, botX: 62, botY: null, botDiameter: 46, agentMode: "none",
  });
  for (const name of ["hoje", "memory", "capture", "shortcuts"]) {
    assert.deepEqual(VIEW_LAYOUTS[name], {
      height: { hoje: 300, memory: 288, capture: 260, shortcuts: 300 }[name],
      botX: 62, botY: null, botDiameter: 46, agentMode: "none",
    });
  }
  assert.deepEqual(VIEW_LAYOUTS.upload, {
    height: 176, botX: 140, botY: 104, botDiameter: 62, agentMode: "column",
  });
  assert.deepEqual(VIEW_LAYOUTS.greeting, {
    height: 150, botX: 320, botY: 90, botDiameter: 0, agentMode: "none",
  });
  assert.deepEqual(islandSize("compact", "greeting"), { w: 288, h: 32 });
  assert.deepEqual(islandSize("expanded", "prompt", 2), { w: 640, h: 300 });
  assert.deepEqual(botPosition("hidden", "overview", 0), {
    cx: 46, cy: 16, diameter: 6, opacity: 0,
  });
  assert.deepEqual(botPosition("compact", "overview", 32), {
    cx: 40, cy: 16, diameter: 20, opacity: 1,
  });
});

test("KAI draws at every real island, pill and desktop size", () => {
  // 22/0.6 is the dictation pill / mini-bot contract; 96 is the desktop panel.
  const sizes = [20, 22 / 0.6, 44, 46, 50, 52, 56, 58, 62, 66, 96, 120];
  for (const size of sizes) {
    const c = createCharacter();
    c.isMini = size <= 40;
    c.setState("working", true);
    c.update(1 / 60);
    const ctx = fakeContext();
    c.draw(ctx, size, size + 40);
    assert.ok(ctx.calls.fill > 0, `no draw at ${size}px`);
    assert.ok(ctx.calls.arc > 0, `no ring at ${size}px`);
  }
});

test("KAI's frame loop can go idle and each frame stays bounded", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const c = createCharacter();
  c.nextBlink = Number.POSITIVE_INFINITY;
  assert.equal(c.busy, false, "a fresh idle KAI must not keep the RAF loop alive");

  c.lookX = 0.5;
  c.update(1 / 60);
  assert.equal(c.busy, true, "gaze motion must request frames");

  c.lookX = 0;
  for (let i = 0; i < 200; i++) c.update(1 / 60);
  assert.equal(c.busy, false, "KAI never settled back to 0 % CPU");

  c.setState("working", true);
  const ctx = fakeContext();
  const start = performance.now();
  for (let i = 0; i < 300; i++) {
    c.update(1 / 60);
    c.draw(ctx, 120, 60);
  }
  assert.ok(performance.now() - start < 2000, "300 KAI frames took too long");
  assert.ok(ctx.calls.fill < 300 * 12, "a KAI frame grew unbounded canvas work");
  t.mock.timers.runAll();
});
