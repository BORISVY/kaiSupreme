// KAI's original assets: the generated icon set and the 29 generated WAVs.
// These checks keep the reserved Coucou/Mochi assets out of the Windows bundle.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { inflateSync } from "node:zlib";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { SOUND_NAMES } from "../src/core/sound.ts";

const ROOT = new URL("..", import.meta.url);
const file = (relative) => fileURLToPath(new URL(relative, ROOT));
const ICONS = file("src-tauri/icons");
const SOUNDS = file("sounds");
const DIST_SOUNDS = file("dist/sounds");

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function checkWav(path) {
  const b = readFileSync(path);
  assert.ok(b.length > 44, `${path} is empty`);
  assert.equal(b.toString("ascii", 0, 4), "RIFF");
  assert.equal(b.toString("ascii", 8, 12), "WAVE");
  assert.equal(b.toString("ascii", 12, 16), "fmt ");
  assert.equal(b.readUInt16LE(20), 1, "PCM");
  assert.equal(b.readUInt16LE(22), 1, "mono");
  assert.equal(b.readUInt32LE(24), 22050);
  assert.equal(b.readUInt16LE(34), 16, "16-bit");
  assert.equal(b.toString("ascii", 36, 40), "data");
  assert.equal(b.readUInt32LE(40), b.length - 44);

  let peak = 0;
  for (let i = 44; i < b.length - 1; i += 2) peak = Math.max(peak, Math.abs(b.readInt16LE(i)));
  assert.ok(peak > 1000, `${path} is silent (peak ${peak})`);
}

function pngPixels(path) {
  const b = readFileSync(path);
  const w = b.readUInt32BE(16);
  const h = b.readUInt32BE(20);
  let pos = 8;
  const parts = [];
  while (pos < b.length) {
    const len = b.readUInt32BE(pos);
    const type = b.toString("ascii", pos + 4, pos + 8);
    if (type === "IDAT") parts.push(b.subarray(pos + 8, pos + 8 + len));
    pos += 12 + len;
  }
  const raw = inflateSync(Buffer.concat(parts));
  const pixels = new Uint8Array(w * h * 4);
  const stride = w * 4 + 1;
  for (let y = 0; y < h; y++) {
    assert.equal(raw[y * stride], 0, "PNG rows must use filter 0");
    pixels.set(raw.subarray(y * stride + 1, y * stride + 1 + w * 4), y * w * 4);
  }
  return { w, h, pixels };
}

function checkPng(path, size) {
  const b = readFileSync(path);
  assert.deepEqual(b.subarray(0, 8), PNG_MAGIC);
  assert.equal(b.toString("ascii", 12, 16), "IHDR");
  assert.equal(b.readUInt32BE(16), size);
  assert.equal(b.readUInt32BE(20), size);
  assert.equal(b[24], 8, "8-bit");
  assert.equal(b[25], 6, "RGBA");

  const { w, h, pixels } = pngPixels(path);
  let visible = 0;
  for (let i = 3; i < pixels.length; i += 4) if (pixels[i] > 0) visible++;
  assert.ok(visible > w * h * 0.1, `${path} is nearly empty (${visible} pixels)`);

  const center = ((Math.floor(h / 2) * w) + Math.floor(w / 2)) * 4;
  assert.ok(pixels[center + 3] > 200, "the core must be opaque at the centre");
  assert.ok(pixels[center + 2] > pixels[center], "the core must be KAI blue, not Mochi cream");
}

test("the 29 generated WAVs are valid, audible and copied into dist", () => {
  assert.equal(SOUND_NAMES.length, 29);
  const script = readFileSync(file("scripts/gen-sounds.mjs"), "utf8");
  const list = script.match(/const NAMES = \[([\s\S]*?)\];/)[1];
  const generated = [...list.matchAll(/"([a-zA-Z]+)"/g)].map((m) => m[1]);
  assert.deepEqual(generated, [...SOUND_NAMES]);

  const source = readdirSync(SOUNDS).filter((n) => n.endsWith(".wav")).sort();
  const shipped = readdirSync(DIST_SOUNDS).filter((n) => n.endsWith(".wav")).sort();
  assert.deepEqual(source, SOUND_NAMES.map((n) => `${n}.wav`).sort());
  assert.deepEqual(shipped, source);

  for (const name of SOUND_NAMES) {
    checkWav(join(SOUNDS, `${name}.wav`));
    checkWav(join(DIST_SOUNDS, `${name}.wav`));
  }
});

test("Vite serves KAI's own sounds, not the reserved macOS files", () => {
  const config = readFileSync(file("vite.config.ts"), "utf8");
  assert.match(config, /resolve\(__dirname, "sounds"\)/);
  assert.doesNotMatch(config, /NotchBuddy\/Resources\/sounds/);
});

test("the Tauri icon set is KAI-generated PNG/ICO, at the configured sizes", () => {
  for (const [name, size] of [
    ["32x32.png", 32], ["128x128.png", 128], ["128x128@2x.png", 256], ["icon.png", 512],
  ]) checkPng(join(ICONS, name), size);

  const ico = readFileSync(join(ICONS, "icon.ico"));
  assert.equal(ico.readUInt16LE(0), 0);
  assert.equal(ico.readUInt16LE(2), 1);
  assert.equal(ico.readUInt16LE(4), 7);
  for (let i = 0; i < 7; i++) {
    const offset = ico.readUInt32LE(6 + 16 * i + 12);
    assert.deepEqual(ico.subarray(offset, offset + 8), PNG_MAGIC);
  }

  const conf = JSON.parse(readFileSync(file("src-tauri/tauri.conf.json"), "utf8"));
  assert.deepEqual(conf.bundle.icon, [
    "icons/32x32.png", "icons/128x128.png", "icons/128x128@2x.png", "icons/icon.ico",
  ]);
  assert.equal(conf.bundle.copyright, "© 2026 João");
});
