// Fase 3 — KAI's interactivity. The mouse, emotes, slaps, greeting and state
// transitions all still go through BotEngine; these tests check that KAI's own
// pixels react to the inherited simulation without a second emotion system.

import { test } from "node:test";
import assert from "node:assert/strict";
import { BotEngine, BOT_STATES } from "../src/mochi/engine.ts";
import { createCharacter } from "../src/mochi/character.ts";

const STATES = [
  "idle", "working", "thinking", "searching", "approval", "question",
  "error", "finished", "ratelimit", "sleeping", "dizzy",
];

const EMOTE_EYE = {
  love: "heart", surprised: "dot", proud: "star", wink: "wink",
  yawn: "tired", happy: "happy", annoyed: "line",
};

function fakeContext() {
  const calls = {
    arc: 0, fill: 0, stroke: 0, clip: 0, translate: 0, translateArgs: [],
    createLinearGradient: 0, createRadialGradient: 0,
  };
  const gradient = { addColorStop() {} };
  return new Proxy({}, {
    get(target, prop) {
      if (prop === "calls") return calls;
      if (typeof prop !== "string" || prop in target) return target[prop];
      if (prop === "createLinearGradient" || prop === "createRadialGradient") {
        return () => { calls[prop]++; return gradient; };
      }
      return (...args) => {
        if (prop in calls && prop !== "translateArgs") calls[prop]++;
        if (prop === "translate") calls.translateArgs.push(args);
      };
    },
    set(target, prop, value) {
      target[prop] = value;
      return true;
    },
  });
}

function settle(character, frames = 40) {
  for (let i = 0; i < frames; i++) character.update(1 / 60);
}

test("mouse gaze reaches KAI through yaw and pitch, not a new eye system", () => {
  for (const [lookX, lookY, sign] of [[1, 0.5, 1], [-1, -0.5, -1]]) {
    const c = createCharacter();
    c.nextBlink = Number.POSITIVE_INFINITY;
    c.lookX = lookX;
    c.lookY = lookY;
    settle(c);

    assert.ok(c.yaw * sign > 0.4, `yaw did not follow the pointer: ${c.yaw}`);
    assert.ok(c.pitch * sign > 0.18, `pitch did not follow the pointer: ${c.pitch}`);

    const ctx = fakeContext();
    c.draw(ctx, 120, 60);
    assert.ok(ctx.calls.fill > 0, "KAI did not draw the resulting gaze");
  }
});

test("thinking keeps its own look instead of following the mouse", () => {
  const c = createCharacter();
  c.nextBlink = Number.POSITIVE_INFINITY;
  c.setState("thinking", true);
  c.lookX = -1;
  c.lookY = -1;
  settle(c);
  assert.ok(c.yaw > 0, `the state's look lost to the pointer: ${c.yaw}`);
});

test("mini KAI still wanders and ignores the mouse", () => {
  const c = createCharacter();
  c.isMini = true;
  c.nextBlink = Number.POSITIVE_INFINITY;
  c.lookX = 1;
  c.lookY = 1;
  c.update(1 / 60);
  const target = { ...c.miniLookTarget };
  c.miniLookNextTime = Number.POSITIVE_INFINITY;
  settle(c);

  assert.ok(Math.abs(c.yaw - target.x * 0.62) < 0.02, `mini yaw: ${c.yaw}`);
  assert.ok(Math.abs(c.pitch - target.y * 0.5) < 0.02, `mini pitch: ${c.pitch}`);
});

test("three quick slaps keep the existing onDizzy contract", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const c = createCharacter();
  let dizzy = 0;
  c.onDizzy = () => { dizzy++; c.setState("dizzy"); };

  c.slap();
  c.slap();
  assert.equal(dizzy, 0);
  c.slap();
  assert.equal(dizzy, 1);
  assert.equal(c.state, "dizzy");

  const ctx = fakeContext();
  c.draw(ctx, 120, 60);
  assert.ok(ctx.calls.arc > 0, "the dizzy ring was not drawn");
  t.mock.timers.runAll();
});

test("a slap interrupts the greeting wave", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const c = createCharacter();
  c.greet();
  assert.ok(c.waveUntil > 0);
  assert.equal(c.eyeOverride, "happy");

  c.slap();
  assert.equal(c.waveUntil, 0);
  assert.equal(c.waveStart, 0);
  const ctx = fakeContext();
  c.draw(ctx, 120, 60);
  assert.ok(ctx.calls.fill > 0);
  t.mock.timers.runAll();
});

test("all seven emotes use the existing eye contract and still render on KAI", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  for (const [emote, eye] of Object.entries(EMOTE_EYE)) {
    const c = createCharacter();
    c.triggerEmote(emote, 0.5);
    assert.equal(c.eyeOverride, eye, `${emote} changed the eye contract`);
    const ctx = fakeContext();
    c.draw(ctx, 120, 60);
    assert.ok(ctx.calls.fill + ctx.calls.stroke > 0, `${emote} was not drawn`);
  }
  t.mock.timers.runAll();
});

test("a permanent wink keeps its periodic contract when a temporary emote expires", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const clock = { ms: 1000 };
  t.mock.method(performance, "now", () => clock.ms);
  const c = createCharacter();
  c.nextBlink = Number.POSITIVE_INFINITY;

  c.setPermanentEmote("wink");
  assert.equal(c.permanentEmote, "wink");
  assert.equal(c.permanentEye, null, "wink is periodic, not a static eye shape");

  c.triggerEmote("love", 0.2);
  assert.equal(c.eyeOverride, "heart");
  clock.ms += 300;
  c.update(1 / 60);
  assert.equal(c.eyeOverride, null, "the expired emote restored a stale eye");
  assert.equal(c.permanentEmote, "wink");
  assert.ok(c.miniNextBehavior > clock.ms / 1000, "the next wink was not scheduled");

  c.isMini = true;
  c.miniNextBehavior = clock.ms / 1000 - 0.01;
  c.update(1 / 60);
  assert.equal(c.eyeOverride, "wink", "the periodic wink did not come back");
  t.mock.timers.runAll();
});

test("state transitions come from the existing table and drive KAI's ring", () => {
  const c = createCharacter();
  c.nextBlink = Number.POSITIVE_INFINITY;
  for (const state of STATES) {
    c.setState(state, true);
    c.update(1 / 60);
    assert.strictEqual(c.cfg, BOT_STATES[state]);
    const ctx = fakeContext();
    c.draw(ctx, 120, 60);
    assert.ok(ctx.calls.arc > 0, `no ring for ${state}`);
    assert.ok(ctx.calls.fill > 0, `no core for ${state}`);
  }
});

test("the mouth slot follows gulp/morph through KAI's clipped slot", () => {
  const c = createCharacter();
  c.nextBlink = Number.POSITIVE_INFINITY;
  c.morph = 1;
  c.slotHTarget = 0.42;
  settle(c, 10);
  assert.ok(c.slotH > 0, `slot spring did not move: ${c.slotH}`);

  const ctx = fakeContext();
  c.draw(ctx, 120, 60);
  assert.ok(ctx.calls.clip > 0, "KAI did not clip the core for the slot");
  assert.ok(ctx.calls.stroke > 0, "the slot rim/eyes were not drawn");
});

test("dancing still animates, with KAI's own pivot", () => {
  const kai = createCharacter();
  const plain = new BotEngine();
  for (const c of [kai, plain]) {
    c.nextBlink = Number.POSITIVE_INFINITY;
    c.setDancing(true);
    settle(c);
  }
  const kctx = fakeContext();
  const pctx = fakeContext();
  kai.applyDance(kctx, 120, 60);
  plain.applyDance(pctx, 120, 60);

  // Both engines call translate first; KAI pivots at coreRadius (0.66R),
  // the base engine at 0.88R, so KAI's target sits higher in the panel.
  const [kaiPx, kaiPy] = kctx.calls.translateArgs[0];
  const [, plainPy] = pctx.calls.translateArgs[0];
  assert.ok(Number.isFinite(kaiPx), "KAI's dance transform did not run");
  assert.ok(kaiPy < plainPy, `pivot not KAI's: ${kaiPy} < ${plainPy}`);
});
