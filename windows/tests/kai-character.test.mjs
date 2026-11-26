// KAI's own pixels (src/mochi/kai/): the new ring/core renderer draws through
// the existing state, emote and wardrobe contracts, without a second engine.

import { test } from "node:test";
import assert from "node:assert/strict";
import { BOT_STATES } from "../src/mochi/engine.ts";
import { createCharacter } from "../src/mochi/character.ts";
import { KaiCharacter } from "../src/mochi/kai/renderer.ts";
import {
  drawKaiEyeShape, drawKaiParticle, kaiRingPattern,
} from "../src/mochi/kai/draw.ts";

const STATES = [
  "idle", "working", "thinking", "searching", "approval", "question",
  "error", "finished", "ratelimit", "sleeping", "dizzy",
];

const EYE_SHAPES = [
  "pill", "wide", "dot", "line", "flat", "happy", "closed",
  "spiral", "heart", "star", "tired", "wink", "cup",
];

function fakeContext() {
  const calls = {
    arc: 0, fill: 0, stroke: 0, ellipse: 0,
    translate: 0, translateArgs: [],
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
        if (prop in calls) {
          calls[prop]++;
          if (prop === "translate") calls.translateArgs.push(args);
        }
      };
    },
    set(target, prop, value) {
      target[prop] = value;
      return true;
    },
  });
}

test("the renderer draws every existing state without Path2D or a DOM canvas", () => {
  for (const state of STATES) {
    const character = createCharacter();
    character.setState(state, true);
    const ctx = fakeContext();
    character.draw(ctx, 120, 60);
    assert.ok(ctx.calls.arc > 0, `no ring/core drawn for ${state}`);
    assert.ok(ctx.calls.fill > 0, `no filled shape for ${state}`);
    assert.ok(ctx.calls.createRadialGradient > 0, `no core gradient for ${state}`);
  }
});

test("states, emotes and colours still come from the existing contracts", () => {
  const character = createCharacter();
  assert.ok(character instanceof KaiCharacter);

  character.setState("error", true);
  assert.equal(character.state, "error");
  assert.deepEqual(character.cfg.color, BOT_STATES.error.color);

  character.triggerEmote("love");
  assert.equal(character.eyeOverride, "heart");
});

test("the wardrobe stays functional: every outfit is a distinct ring pattern", () => {
  const outfits = [
    "none", "partyHat", "beanie", "crown", "sunglasses", "roundGlasses",
    "bow", "scarf", "witchHat", "pumpkin", "santaHat", "bunnyEars",
  ];
  const patterns = new Set(outfits.map((outfit) => JSON.stringify(kaiRingPattern(outfit))));
  assert.equal(patterns.size, outfits.length);
  assert.notDeepEqual(kaiRingPattern("none"), kaiRingPattern("crown"));
});

test("all thirteen existing eye shapes can be drawn by KAI", () => {
  for (const shape of EYE_SHAPES) {
    const ctx = fakeContext();
    drawKaiEyeShape(ctx, shape, 9, 10, 1, "#E8FBFF", 1, 0.5);
    assert.ok(ctx.calls.fill + ctx.calls.stroke > 0, `${shape} was not drawn`);
  }
});

test("particles keep the engine motion, including velocity over age", () => {
  const ctx = fakeContext();
  drawKaiParticle(ctx, {
    type: "spark", x: 0, y: 0, vx: 1, vy: 0,
    age: 0.5, life: 1.5, rot: 0, size: 0.15,
  }, 100, 60, 30);
  const [px] = ctx.calls.translateArgs.at(-1);
  assert.ok(px > 60, `particle did not travel: ${px}`);
});
