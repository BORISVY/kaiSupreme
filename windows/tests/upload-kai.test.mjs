// The upload scene draws KAI too. The sequence's geometry (including mouthRect,
// which clips the document being swallowed) is untouched — only the pixels of
// the character changed, from the reserved cream body to KAI's dark core.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { installFakeDom } from "./fakedom.mjs";
import { UploadCanvas } from "../src/upload/canvas.ts";
import { UploadSeq } from "../src/upload/sequence.ts";

const file = (relative) => fileURLToPath(new URL(relative, import.meta.url));

function fakeContext() {
  const calls = {
    arc: 0, fill: 0, stroke: 0, clip: 0,
    createLinearGradient: 0, createRadialGradient: 0,
  };
  const gradient = { addColorStop() {} };
  return new Proxy({}, {
    get(target, prop) {
      if (prop === "calls") return calls;
      if (typeof prop !== "string" || prop in target) return target[prop];
      if (prop === "measureText") return (s) => ({ width: String(s).length * 7 });
      if (prop === "createLinearGradient" || prop === "createRadialGradient") {
        return () => { calls[prop]++; return gradient; };
      }
      return (...args) => {
        if (prop in calls) calls[prop]++;
        if (prop === "fillStyle" || prop === "strokeStyle") target[prop] = args[0];
      };
    },
    set(target, prop, value) {
      target[prop] = value;
      return true;
    },
  });
}

function withCanvas(fn) {
  installFakeDom();
  const ctx = fakeContext();
  const create = document.createElement;
  document.createElement = (tag) => {
    const el = create(tag);
    if (tag === "canvas") el.getContext = () => ctx;
    return el;
  };
  const canvas = new UploadCanvas({ ask() {}, cancel() {} });
  return fn(canvas, ctx);
}

test("the drop scene renders KAI without a DOM canvas or the old character", () => {
  withCanvas((canvas, ctx) => {
    const frame = UploadSeq.frame();
    canvas.draw(frame, 1.25);
    assert.ok(ctx.calls.arc > 0, "the energy ring was not drawn");
    assert.ok(ctx.calls.createRadialGradient >= 2, "the core gradient and reflection were not drawn");
    assert.ok(ctx.calls.fill > 0, "the core was not filled");
  });
});

test("the file-suction frame still draws the morph, slot and gaze", () => {
  withCanvas((canvas, ctx) => {
    const frame = {
      ...UploadSeq.frame(),
      morph: 1, mouth: 0.5, suck: 0.6, eye: "cup",
      lookX: 0.4, lookY: -0.3,
    };
    canvas.draw(frame, 2.1);
    assert.ok(ctx.calls.fill > 0);
    assert.ok(ctx.calls.stroke > 0, "the slot rim and eyes were not drawn");
    assert.ok(ctx.calls.clip > 0, "the core was not used as a clip");
  });
});

test("the reserved Mochi palette is gone; KAI's primitives are used", () => {
  const src = readFileSync(file("../src/upload/canvas.ts"), "utf8");
  assert.doesNotMatch(src, /#EDEDEF|#C4C5CA|#0E0F12|drawMochi|bodyPath/);
  for (const primitive of ["drawKaiRing", "drawKaiEyeShape", "kaiCorePath", "rgba("]) {
    assert.match(src, new RegExp(primitive.replace("(", "\\(")), primitive);
  }
});

test("the mouth geometry still matches the sequence's suction rectangle", () => {
  const canvasSrc = readFileSync(file("../src/upload/canvas.ts"), "utf8");
  const sequenceSrc = readFileSync(file("../src/upload/sequence.ts"), "utf8");
  for (const expr of ["f.mouth * R * mc", "0.24 * R", "-ry + 0.1 * R", "1.04 - 0.04 * mc", "0.97 - 0.03 * mc"]) {
    assert.ok(canvasSrc.includes(expr), `canvas lost ${expr}`);
    assert.ok(sequenceSrc.includes(expr), `sequence lost ${expr}`);
  }
});
