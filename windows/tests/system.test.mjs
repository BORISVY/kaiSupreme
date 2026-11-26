// KAI's system monitor: the native command, the visible-only 1 s pull, the
// numbers-only card and strip, and the reactive energy ring. Nothing in these
// tests may start a poll that outlives the surface that showed it.

import { afterEach, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Bridge } from "../src/core/bridge.ts";
import { State } from "../src/core/state.ts";
import {
  SYSTEM_ID, System, formatClosed, formatMemory, formatPercent, formatTemp, systemLoad,
} from "../src/core/system.ts";
import { buildSystemCard } from "../src/views/system.ts";
import { buildCompactSystem } from "../src/views/system-mini.ts";
import { kaiRingMotion } from "../src/mochi/kai/draw.ts";
import { createCharacter } from "../src/mochi/character.ts";
import { installFakeDom } from "./fakedom.mjs";
import { calls, sent } from "./tauri.mjs";

installFakeDom();

const source = (relative) => readFileSync(fileURLToPath(new URL(`../src/${relative}`, import.meta.url)), "utf8");

const GIB = 1024 * 1024 * 1024;
const STATS = {
  cpuPercent: 42.6,
  gpuPercent: 78.2,
  ramUsedBytes: 8 * GIB,
  ramTotalBytes: 16 * GIB,
  cpuTempC: 51.4,
  gpuTempC: null,
};
const originalSystemStats = Bridge.systemStats;
const originalSystemProcesses = Bridge.systemProcesses;

beforeEach(() => {
  System.dispose();
  System.stats = null;
  System.load = 0;
  System.history = { cpu: [], gpu: [], ram: [] };
  System.processes = [];
  State.mode = "expanded";
  State.view = "overview";
  State.tasks = [];
  State.focusId = null;
  State.settings.activeIntegrations = [];
  calls.length = 0;
});

afterEach(() => {
  System.dispose();
  Bridge.systemStats = originalSystemStats;
  Bridge.systemProcesses = originalSystemProcesses;
});

test("the bridge exposes one system_stats command with no arguments", async () => {
  await Bridge.systemStats();
  assert.deepEqual(sent("system_stats"), [{}]);
});

test("formatting stays numbers-only, with n/d when the sensor is absent", () => {
  assert.equal(formatPercent(null), "n/d");
  assert.equal(formatPercent(42.6), "43%");
  assert.equal(formatPercent(140), "100%");
  assert.equal(formatMemory(null), "n/d");
  assert.equal(formatMemory(STATS), "8.0G/16G");
  assert.equal(formatTemp(null), "n/d");
  assert.equal(formatTemp(51.4), "51°");
});

test("the closed island shows only the numbers that exist", () => {
  assert.equal(
    formatClosed(STATS),
    "CPU 43% · GPU 78% · RAM 8.0G/16G",
  );
  assert.equal(formatClosed(null, { cpu: "CPU", gpu: "GPU", ram: "RAM" }), "");
  assert.equal(
    formatClosed({ ...STATS, gpuPercent: null, ramTotalBytes: 0, cpuTempC: null, gpuTempC: null }),
    "CPU 43%",
  );
  assert.ok(!/pergunt|aviso|mensagem|n\/d/i.test(formatClosed(STATS)));
});

test("ring load is the busiest pressure, clamped to 0…1", () => {
  assert.equal(systemLoad(null), 0);
  assert.equal(systemLoad(STATS), 0.782);
  assert.equal(systemLoad({ ...STATS, cpuPercent: null, gpuPercent: null, ramUsedBytes: 20 * GIB }), 1);
  assert.equal(systemLoad({ ...STATS, ramTotalBytes: 0 }), 0.782);
});

test("the card and the compact strip show only CPU, GPU, RAM and temperatures", () => {
  System.stats = STATS;
  const card = buildSystemCard();
  card.sync();
  for (const value of ["43%", "78%", "8.0G/16G", "CPU 51°"]) {
    assert.ok(card.el.textContent.includes(value), `card is missing ${value}`);
  }
  assert.ok(!card.el.textContent.includes("n/d"), "unread sensors are hidden, not shown as n/d");

  State.mode = "compact";
  State.settings.activeIntegrations = [SYSTEM_ID];
  const strip = buildCompactSystem();
  strip.sync();
  assert.ok(strip.visible);
  assert.ok(strip.el.classList.contains("on"));
  for (const value of ["43%", "78%", "8.0G/16G", "51°"]) {
    assert.ok(strip.el.textContent.includes(value), `strip is missing ${value}`);
  }

  System.stats = { ...STATS, cpuPercent: null, gpuPercent: null, ramTotalBytes: 0, cpuTempC: null, gpuTempC: null };
  card.sync();
  assert.equal(card.el.textContent.includes("n/d"), false, "card hides every unread metric");
  for (const cell of card.el.find(".sys-cell")) {
    assert.equal(cell.style.display, "none", "no unmeasured metric stays on the card");
  }
  strip.sync();
  for (const cell of strip.el.find(".sys-mini-cell")) {
    assert.equal(cell.style.display, "none", "no unmeasured metric stays on the strip");
  }
  System.stats = STATS;

  // Spotify owns the same band while it plays; the strip steps aside.
  strip.sync(true);
  assert.ok(!strip.visible, "Spotify wins the compact band");
  assert.ok(!System.watching, "no visible surface means no 1 s pull");
  strip.dispose();
});

test("the OS is read once on show and every second only while visible", async (t) => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  let reads = 0;
  Bridge.systemStats = async () => {
    reads += 1;
    return STATS;
  };

  try {
    System.watch("test", true);
    await Promise.resolve();
    assert.equal(reads, 1, "showing a surface asks for one snapshot at once");
    assert.deepEqual(System.stats, STATS);

    t.mock.timers.tick(1000);
    await Promise.resolve();
    assert.equal(reads, 2, "one tick, one snapshot");

    System.watch("test", false);
    t.mock.timers.tick(5000);
    await Promise.resolve();
    assert.equal(reads, 2, "nothing is read once the island hides it");
    assert.ok(!System.watching);
  } finally {
    System.dispose();
  }
});

test("two visible surfaces share the same tick until both are hidden", async (t) => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  let reads = 0;
  Bridge.systemStats = async () => {
    reads += 1;
    return STATS;
  };

  try {
    System.watch("card", true);
    System.watch("mini", true);
    await Promise.resolve();
    assert.equal(reads, 1, "two surfaces never double the OS work");

    System.watch("card", false);
    t.mock.timers.tick(1000);
    await Promise.resolve();
    assert.equal(reads, 2, "the strip keeps the tick alive alone");

    System.watch("mini", false);
    t.mock.timers.tick(3000);
    await Promise.resolve();
    assert.equal(reads, 2);
  } finally {
    System.dispose();
  }
});

test("load modulates the existing ring without adding a state or extra canvas work", () => {
  const idle = kaiRingMotion("idle", 1);
  const loaded = kaiRingMotion("idle", 1, 0.8);
  assert.ok(loaded.spin > idle.spin, "a busy machine spins the same ring faster");
  assert.ok(loaded.alpha > idle.alpha, "and brightens it");
  assert.equal(loaded.broken, idle.broken);
  assert.equal(loaded.burst, idle.burst);
  assert.deepEqual(kaiRingMotion("idle", 1, null), idle);

  const character = createCharacter();
  character.setState("working", true);
  character.update(1 / 60);
  const ctx = new Proxy({}, {
    get(target, prop) {
      if (typeof prop !== "string" || prop in target) return target[prop];
      if (prop === "createLinearGradient" || prop === "createRadialGradient") {
        return () => ({ addColorStop() {} });
      }
      return () => {};
    },
    set(target, prop, value) {
      target[prop] = value;
      return true;
    },
  });
  character.draw(ctx, 60, 100, 0.8);
});

test("a visible monitor keeps the frame loop awake, but never by itself when hidden", () => {
  const island = source("island/island.ts");
  assert.match(island, /System\.watch\("closed", systemOn\)/);
  assert.match(island, /const monitorVisible = System\.watching;/);

  const from = island.indexOf("const busy = State.mode === \"hidden\"");
  const to = island.indexOf("if (busy)", from);
  assert.ok(from > 0 && to > from, "the frame loop's busy condition is intact");
  const condition = island.slice(from, to);
  // The closed monitor is the only surface allowed to wake a hidden island;
  // the old sparse blink/look path stays as it was.
  const hiddenBranch = condition.slice(0, condition.indexOf(": settling"));
  assert.match(hiddenBranch, /monitorVisible/);
  assert.doesNotMatch(hiddenBranch, /engine\.busy/);
  assert.match(condition.slice(condition.indexOf(": settling")), /monitorVisible/);
});

test("the card fits the expanded view and the closed readout has room beside KAI", () => {
  const css = source("style.css");
  const block = (selector) => {
    const at = css.indexOf(`${selector} {`);
    assert.notEqual(at, -1, `missing ${selector}`);
    return css.slice(at, css.indexOf("}", at));
  };
  const num = (selector, pattern) => {
    const match = block(selector).match(pattern);
    assert.ok(match, `missing ${pattern} in ${selector}`);
    return Number(match[1]);
  };

  assert.match(block(".sys-value"), /font: 600 14px\/17px var\(--font\);/);
  assert.match(block(".sys-grid"), /grid-template-columns: 1fr 1fr 1\.45fr;/);

  const cardTop = num(".sys-card", /padding: (\d+)px/);
  const head = num(".sys-head b", /font: 600 \d+px\/(\d+)px/);
  const gridTop = num(".sys-grid", /margin-top: (\d+)px/);
  const gridGap = num(".sys-grid", /gap: (\d+)px/);
  const cellPad = num(".sys-cell", /padding: (\d+)px/);
  const cellGap = num(".sys-cell", /gap: (\d+)px/);
  const label = num(".sys-label", /font: 600 \d+px\/(\d+)px/);
  const value = num(".sys-value", /font: 600 \d+px\/(\d+)px/);
  const wideValue = num(".sys-cell-wide .sys-value", /font: 500 \d+px\/(\d+)px/);
  const content = cardTop + head + gridTop
    + (cellPad * 2 + label + cellGap + value)
    + gridGap
    + (cellPad * 2 + Math.max(label, wideValue));
  assert.ok(content <= 108, `card content ${content}px overflows the 108px view`);

  const procTop = num(".sys-proc", /margin-top: (\d+)px/);
  const procGap = num(".sys-proc", /gap: (\d+)px/);
  const procPad = num(".sys-proc-row", /padding: (\d+)px/);
  const procName = num(".sys-proc-name", /font: 500 \d+px\/(\d+)px/);
  const procValue = num(".sys-proc-value", /font: 600 \d+px\/(\d+)px/);
  const procContent = cardTop + head + procTop
    + 3 * (procPad * 2 + Math.max(procName, procValue)) + 2 * procGap;
  assert.ok(procContent <= 108, `process view ${procContent}px overflows the 108px view`);
  assert.match(css, /#island-closed\.system \{\s*justify-content: flex-start;\s*padding: 0 10px 0 34px;/);
});

test("the card keeps a minute of silent sparkline samples", async (t) => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  let tick = 0;
  Bridge.systemStats = async () => ({ ...STATS, cpuPercent: tick++ === 0 ? 42.6 : 20 });

  try {
    System.watch("test", true);
    await Promise.resolve();
    assert.equal(System.history.cpu.length, 1);
    t.mock.timers.tick(1000);
    await Promise.resolve();
    assert.equal(System.history.cpu.length, 2);
    assert.deepEqual(System.history.cpu, [42.6, 20]);

    const card = buildSystemCard();
    card.sync();
    const spark = card.el.querySelector(".sys-spark");
    assert.match(spark.style.backgroundImage, /^url\("data:image\/svg\+xml,/);
    assert.ok(!card.el.textContent.includes("data:image"), "the sparkline stays out of the text");
  } finally {
    System.dispose();
  }
});

test("the process view reads Rust only while the card is visible", async () => {
  let reads = 0;
  Bridge.systemProcesses = async () => {
    reads += 1;
    return [{ pid: 4242, name: "code.exe", cpuPercent: 12.6, ramBytes: 2 * GIB }];
  };
  System.processes = [{ pid: 4242, name: "code.exe", cpuPercent: 12.6, ramBytes: 2 * GIB }];

  const card = buildSystemCard();
  card.sync(false);
  assert.equal(reads, 0, "the numbers view never asks for processes");
  card.el.querySelector(".sys-more").fire("click");
  card.sync(false);
  assert.ok(card.el.classList.contains("processes"));
  assert.ok(card.el.textContent.includes("code.exe"));
  assert.equal(reads, 0, "a hidden card never reads processes");

  card.sync(true);
  await Promise.resolve();
  assert.equal(reads, 1, "showing the process view asks once");
  assert.ok(card.el.textContent.includes("13%"), "CPU is shown as a number");
  card.sync(true);
  assert.equal(reads, 1, "repeated syncs inside a second reuse the read");
});
