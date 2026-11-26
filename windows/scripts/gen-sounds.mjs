// Generates KAI's 29 original WAVs with plain Node — no samples, no dependencies.
// Filenames are a stable contract (src/core/sound.ts); only the audio changes.
//
//   npm run sounds

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const OUT = join(dirname(fileURLToPath(import.meta.url)), "..", "sounds");
const SAMPLE_RATE = 22050;
const TAU = Math.PI * 2;

const NAMES = [
  "peek", "open", "close", "hover", "blip", "slap", "annoyed", "dizzy", "greet",
  "work", "finish", "error", "approval", "question", "approve", "gulp", "tick",
  "send", "love", "pop", "proud", "wink", "yawn", "attach", "think", "search",
  "rate", "sleep", "greeting",
];

/**
 * `f` → `f1` sweeps across the tone's own duration `d`. `a`/`r` are the attack
 * and release fractions; `g` is gain; `delay` lets notes form a small phrase.
 */
const SOUNDS = {
  peek:     { d: 0.075, tones: [{ f: 880, f1: 1240, g: 0.55 }] },
  open:     { d: 0.115, tones: [{ f: 520, f1: 820, g: 0.5, wave: "triangle" }] },
  close:    { d: 0.115, tones: [{ f: 760, f1: 460, g: 0.5, wave: "triangle" }] },
  hover:    { d: 0.035, tones: [{ f: 1320, g: 0.32 }] },
  blip:     { d: 0.065, tones: [{ f: 660, g: 0.42, wave: "soft" }] },
  slap:     { d: 0.095, tones: [{ f: 190, f1: 90, g: 0.6, wave: "triangle" }], noise: { g: 0.3, decay: 45 } },
  annoyed:  { d: 0.155, tones: [{ f: 330, f1: 220, g: 0.5, wave: "soft" }] },
  dizzy:    { d: 0.28, tones: [{ f: 520, f1: 520, g: 0.45, wobble: 120, rate: 11 }] },
  greet:    { d: 0.26, tones: [
    { f: 660, d: 0.09, g: 0.4 }, { f: 880, d: 0.09, g: 0.4, delay: 0.085 },
    { f: 1100, d: 0.11, g: 0.36, delay: 0.17 },
  ] },
  work:     { d: 0.095, tones: [{ f: 470, g: 0.38, wave: "triangle" }] },
  finish:   { d: 0.24, tones: [
    { f: 660, f1: 990, d: 0.13, g: 0.4 }, { f: 1320, d: 0.12, g: 0.3, delay: 0.13 },
  ] },
  error:    { d: 0.19, tones: [{ f: 210, f1: 165, g: 0.5, wave: "soft" }], noise: { g: 0.12, decay: 18 } },
  approval: { d: 0.175, tones: [
    { f: 880, d: 0.09, g: 0.38 }, { f: 1170, d: 0.1, g: 0.34, delay: 0.08 },
  ] },
  question: { d: 0.17, tones: [{ f: 700, f1: 940, g: 0.4, wobble: 28, rate: 15 }] },
  approve:  { d: 0.11, tones: [{ f: 990, g: 0.46 }] },
  gulp:     { d: 0.19, tones: [{ f: 250, f1: 120, g: 0.5, wave: "triangle" }], noise: { g: 0.1, decay: 25 } },
  tick:     { d: 0.028, tones: [{ f: 1480, g: 0.3 }] },
  send:     { d: 0.13, tones: [{ f: 540, f1: 1080, g: 0.44 }] },
  love:     { d: 0.22, tones: [
    { f: 880, g: 0.3 }, { f: 1320, g: 0.22, delay: 0.06 },
  ] },
  pop:      { d: 0.095, tones: [{ f: 940, f1: 300, g: 0.5 }] },
  proud:    { d: 0.28, tones: [
    { f: 660, d: 0.09, g: 0.34 }, { f: 990, d: 0.09, g: 0.34, delay: 0.09 },
    { f: 1320, d: 0.12, g: 0.32, delay: 0.18 },
  ] },
  wink:     { d: 0.095, tones: [{ f: 1240, f1: 760, g: 0.4 }] },
  yawn:     { d: 0.34, tones: [{ f: 390, f1: 180, g: 0.38, wave: "triangle", a: 0.18, r: 0.4 }] },
  attach:   { d: 0.15, tones: [
    { f: 1100, d: 0.03, g: 0.28 }, { f: 620, f1: 920, d: 0.11, g: 0.36, delay: 0.035 },
  ] },
  think:    { d: 0.24, tones: [
    { f: 520, d: 0.055, g: 0.3 }, { f: 620, d: 0.055, g: 0.3, delay: 0.08 },
    { f: 740, d: 0.07, g: 0.28, delay: 0.16 },
  ] },
  search:   { d: 0.26, tones: [{ f: 420, f1: 1560, g: 0.36, a: 0.12, r: 0.3 }] },
  rate:     { d: 0.21, tones: [
    { f: 280, d: 0.08, g: 0.42, wave: "soft" }, { f: 240, d: 0.09, g: 0.4, wave: "soft", delay: 0.11 },
  ] },
  sleep:    { d: 0.32, tones: [{ f: 520, f1: 190, g: 0.32, wave: "triangle", a: 0.15, r: 0.45 }] },
  greeting: { d: 0.4, tones: [
    { f: 523, d: 0.09, g: 0.32 }, { f: 659, d: 0.09, g: 0.32, delay: 0.09 },
    { f: 784, d: 0.09, g: 0.32, delay: 0.18 }, { f: 1047, d: 0.14, g: 0.3, delay: 0.27 },
  ] },
};

const wave = (phase, type) => {
  switch (type) {
    case "triangle": return (2 / Math.PI) * Math.asin(Math.sin(phase));
    case "soft": return Math.tanh(2.5 * Math.sin(phase));
    case "square": return Math.tanh(6 * Math.sin(phase));
    case "saw": return 2 * ((((phase / TAU) % 1) + 1) % 1) - 1;
    case "sine":
    default: return Math.sin(phase);
  }
};

const hash = (text) => {
  let h = 2166136261;
  for (const ch of text) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  return h || 1;
};

function render(name, def) {
  const count = Math.ceil(def.d * SAMPLE_RATE);
  const samples = new Int16Array(count);
  const phases = def.tones.map(() => 0);
  let seed = hash(name);
  const rand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed / 0xffffffff) * 2 - 1;
  };

  for (let i = 0; i < count; i++) {
    const t = i / SAMPLE_RATE;
    let v = 0;

    def.tones.forEach((tone, j) => {
      const local = (t - (tone.delay ?? 0)) / (tone.d ?? def.d);
      if (local < 0 || local > 1) return;
      const sweep = (tone.f1 ?? tone.f) - tone.f;
      const wobble = tone.wobble ? Math.sin(t * TAU * (tone.rate ?? 8)) * tone.wobble : 0;
      const freq = Math.max(40, tone.f + sweep * local + wobble);
      phases[j] += (TAU * freq) / SAMPLE_RATE;
      const attack = tone.a ?? 0.08;
      const release = tone.r ?? 0.25;
      const env = Math.max(0, Math.min(1, local / attack, (1 - local) / release));
      v += wave(phases[j], tone.wave) * (tone.g ?? 0.45) * env;
    });

    if (def.noise) {
      v += rand() * def.noise.g * Math.exp(-t * def.noise.decay);
    }

    samples[i] = Math.round(Math.tanh(v * 1.25) * 0.82 * 32767);
  }
  return samples;
}

function wav(samples) {
  const dataLen = samples.length * 2;
  const buf = Buffer.alloc(44 + dataLen);
  buf.write("RIFF", 0);
  buf.writeUInt32LE(36 + dataLen, 4);
  buf.write("WAVE", 8);
  buf.write("fmt ", 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(1, 22); // mono
  buf.writeUInt32LE(SAMPLE_RATE, 24);
  buf.writeUInt32LE(SAMPLE_RATE * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36);
  buf.writeUInt32LE(dataLen, 40);
  for (let i = 0; i < samples.length; i++) buf.writeInt16LE(samples[i], 44 + i * 2);
  return buf;
}

mkdirSync(OUT, { recursive: true });
for (const name of NAMES) {
  const data = wav(render(name, SOUNDS[name]));
  writeFileSync(join(OUT, `${name}.wav`), data);
  console.log(`${name}.wav — ${data.length} bytes`);
}
