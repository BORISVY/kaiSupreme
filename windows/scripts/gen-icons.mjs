// Draws KAI into the PNG/ICO set Tauri needs. No dependencies: the icons are
// rasterised here and encoded with node:zlib, so the app icon stays "drawn in
// code" like the character itself.
//
//   npm run icons

import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const OUT = join(dirname(fileURLToPath(import.meta.url)), "..", "src-tauri", "icons");

// ── KAI palette ───────────────────────────────────────────────────────────────

const CORE_TOP = [27, 42, 68];      // #1B2A44
const CORE_BOTTOM = [14, 22, 38];   // #0E1626
const RING = [61, 214, 245];        // #3DD6F5
const RING_HALO = [8, 14, 28];      // contrast on light and dark backgrounds
const INK = [232, 251, 255];        // #E8FBFF
const REFLECTION = [125, 211, 252]; // #7DD3FC
const FIN = [42, 74, 118];

const SS = 4; // supersampling factor
const TAU = Math.PI * 2;

const clamp = (v, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));
const mix = (a, b, t) => a.map((c, i) => c + (b[i] - c) * t);
const smoothstep = (a, b, v) => {
  const t = clamp((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const mod = (v, n) => ((v % n) + n) % n;

// ── Tiny software rasteriser ──────────────────────────────────────────────────

function blend(buf, S, x, y, color, alpha) {
  if (alpha <= 0 || x < 0 || y < 0 || x >= S || y >= S) return;
  const o = (y * S + x) * 4;
  const a = clamp(alpha);
  for (let c = 0; c < 3; c++) buf[o + c] = buf[o + c] * (1 - a) + color[c] * a;
  buf[o + 3] = buf[o + 3] * (1 - a) + a;
}

function disc(buf, S, cx, cy, r, color, alpha = 1) {
  for (let y = Math.floor(cy - r - 2); y <= Math.ceil(cy + r + 2); y++) {
    for (let x = Math.floor(cx - r - 2); x <= Math.ceil(cx + r + 2); x++) {
      const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
      const a = 1 - smoothstep(r - 1.2, r + 1.2, d);
      if (a > 0) blend(buf, S, x, y, color, alpha * a);
    }
  }
}

/** Gradiented core: lighter top-left, darker bottom-right, like the Canvas draw. */
function coreDisc(buf, S, cx, cy, r) {
  for (let y = Math.floor(cy - r - 2); y <= Math.ceil(cy + r + 2); y++) {
    for (let x = Math.floor(cx - r - 2); x <= Math.ceil(cx + r + 2); x++) {
      const px = x + 0.5 - cx;
      const py = y + 0.5 - cy;
      const d = Math.hypot(px, py);
      const a = 1 - smoothstep(r - 1.2, r + 1.2, d);
      if (a <= 0) continue;
      const g = clamp(((px + py) / (2 * r)) + 0.5);
      blend(buf, S, x, y, mix(CORE_TOP, CORE_BOTTOM, g), a);
    }
  }
}

function ring(buf, S, cx, cy, r, halfWidth, color, alpha, segments = 1, dash = 1, rotation = 0) {
  const reach = r + halfWidth + 2;
  for (let y = Math.floor(cy - reach); y <= Math.ceil(cy + reach); y++) {
    for (let x = Math.floor(cx - reach); x <= Math.ceil(cx + reach); x++) {
      const px = x + 0.5 - cx;
      const py = y + 0.5 - cy;
      const radial = 1 - smoothstep(halfWidth - 1.2, halfWidth + 1.2, Math.abs(Math.hypot(px, py) - r));
      if (radial <= 0) continue;

      let angular = 1;
      if (segments > 1 && dash < 1) {
        const phase = mod(((Math.atan2(py, px) - rotation) * segments) / TAU, 1);
        const soft = 0.03;
        angular = smoothstep(0, soft, phase) * (1 - smoothstep(dash - soft, dash + soft, phase));
      }
      if (angular > 0) blend(buf, S, x, y, color, alpha * radial * angular);
    }
  }
}

function ellipse(buf, S, cx, cy, rx, ry, rot, color, alpha = 1) {
  const cos = Math.cos(rot);
  const sin = Math.sin(rot);
  const reach = Math.max(rx, ry) + 2;
  const edge = 1 / Math.min(rx, ry);
  for (let y = Math.floor(cy - reach); y <= Math.ceil(cy + reach); y++) {
    for (let x = Math.floor(cx - reach); x <= Math.ceil(cx + reach); x++) {
      const px = x + 0.5 - cx;
      const py = y + 0.5 - cy;
      const lx = cos * px + sin * py;
      const ly = -sin * px + cos * py;
      const q = Math.hypot(lx / rx, ly / ry);
      const a = 1 - smoothstep(1 - edge, 1 + edge, q);
      if (a > 0) blend(buf, S, x, y, color, alpha * a);
    }
  }
}

function pill(buf, S, cx, cy, w, h, r, color, alpha = 1) {
  const rx = w / 2 - r;
  const ry = h / 2 - r;
  const reach = Math.max(w, h) / 2 + 2;
  for (let y = Math.floor(cy - reach); y <= Math.ceil(cy + reach); y++) {
    for (let x = Math.floor(cx - reach); x <= Math.ceil(cx + reach); x++) {
      const px = Math.abs(x + 0.5 - cx) - rx;
      const py = Math.abs(y + 0.5 - cy) - ry;
      const d = Math.hypot(Math.max(px, 0), Math.max(py, 0)) + Math.min(Math.max(px, py), 0) - r;
      const a = 1 - smoothstep(-1.2, 1.2, d);
      if (a > 0) blend(buf, S, x, y, color, alpha * a);
    }
  }
}

function renderKai(size) {
  const S = size * SS;
  const hi = new Float32Array(S * S * 4);
  const c = S / 2;

  // Fins sit behind the ring and core.
  ellipse(hi, S, c - c * 0.35, c + c * 0.04, c * 0.085, c * 0.045, -0.55, FIN, 0.95);
  ellipse(hi, S, c + c * 0.35, c + c * 0.04, c * 0.085, c * 0.045, 0.55, FIN, 0.95);

  // The ring is the identity: a dark halo keeps it readable on any tray theme.
  ring(hi, S, c, c, c * 0.345, c * 0.05, RING_HALO, 0.95);
  ring(hi, S, c, c, c * 0.345, c * 0.032, RING, 1, 4, 0.46, -Math.PI / 2);

  // Core, reflection, then the existing two-eye silhouette in KAI ink.
  coreDisc(hi, S, c, c + c * 0.012, c * 0.245);
  ellipse(hi, S, c - c * 0.075, c - c * 0.085, c * 0.085, c * 0.045, -0.6, REFLECTION, 0.22);
  for (const side of [-1, 1]) {
    pill(hi, S, c + side * c * 0.095, c + c * 0.01, c * 0.055, c * 0.072, c * 0.026, INK, 0.96);
  }

  // Box-filter the supersampled buffer into the final PNG pixels.
  const px = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let sumA = 0;
      const sumC = [0, 0, 0];
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const o = ((y * SS + sy) * S + x * SS + sx) * 4;
          const a = hi[o + 3];
          sumA += a;
          for (let ch = 0; ch < 3; ch++) sumC[ch] += hi[o + ch] * a;
        }
      }
      const o = (y * size + x) * 4;
      if (sumA <= 0) continue;
      for (let ch = 0; ch < 3; ch++) px[o + ch] = Math.round(clamp(sumC[ch] / sumA, 0, 255));
      px[o + 3] = Math.round(clamp(sumA / (SS * SS)) * 255);
    }
  }
  return px;
}

// ── PNG ───────────────────────────────────────────────────────────────────────

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

function encodePNG(size, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0; // filter: none
    Buffer.from(rgba.buffer, y * size * 4, size * 4).copy(raw, y * (size * 4 + 1) + 1);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

// ── ICO (PNG-in-ICO, Vista and later) ─────────────────────────────────────────

function encodeICO(entries) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(entries.length, 4);
  const dir = Buffer.alloc(16 * entries.length);
  let offset = header.length + dir.length;
  entries.forEach((e, i) => {
    const o = i * 16;
    dir[o] = e.size >= 256 ? 0 : e.size;
    dir[o + 1] = e.size >= 256 ? 0 : e.size;
    dir[o + 2] = 0;
    dir[o + 3] = 0;
    dir.writeUInt16LE(1, o + 4);
    dir.writeUInt16LE(32, o + 6);
    dir.writeUInt32LE(e.png.length, o + 8);
    dir.writeUInt32LE(offset, o + 12);
    offset += e.png.length;
  });
  return Buffer.concat([header, dir, ...entries.map((e) => e.png)]);
}

// ── Go ────────────────────────────────────────────────────────────────────────

mkdirSync(OUT, { recursive: true });

const png = (size) => encodePNG(size, renderKai(size));

const files = {
  "32x32.png": png(32),
  "128x128.png": png(128),
  "128x128@2x.png": png(256),
  "icon.png": png(512),
};
for (const [name, data] of Object.entries(files)) {
  writeFileSync(join(OUT, name), data);
  console.log(`${name} — ${data.length} bytes`);
}

const ico = encodeICO([16, 24, 32, 48, 64, 128, 256].map((size) => ({ size, png: png(size) })));
writeFileSync(join(OUT, "icon.ico"), ico);
console.log(`icon.ico — ${ico.length} bytes`);
