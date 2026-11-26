// Memory constellation — local, deterministic tags and edges. Nothing is sent
// anywhere: the entries are the ones Rust already keeps in kai-memory.json.

export interface MemoryNodeInput {
  id: string;
  text: string;
  created?: number;
}

export interface MemoryTag {
  tag: string;
  ids: string[];
}

export interface MemoryEdge {
  a: string;
  b: string;
  tags: string[];
}

export interface MemoryPoint {
  id: string;
  text: string;
  tags: string[];
  x: number;
  y: number;
}

const STOP = new Set([
  "a", "de", "da", "do", "e", "o", "the", "and", "para", "que", "com", "um", "uma",
]);

/** Hashtags, links, mails, dates, numbers and the first meaningful word. */
export function memoryTags(text: string): string[] {
  const found = new Set<string>();
  const raw = String(text ?? "");
  for (const m of raw.matchAll(/#([\p{L}\p{N}_-]+)/gu)) found.add(`#${m[1].toLowerCase()}`);
  if (/https?:\/\/|www\./i.test(raw)) found.add("#link");
  if (/[^\s@]+@[^\s@]+\.[^\s@]+/.test(raw)) found.add("#mail");
  if (/\b\d{1,2}[/-]\d{1,2}([/-]\d{2,4})?\b/.test(raw)) found.add("#date");
  if (/\b\d+\b/.test(raw)) found.add("#number");
  const words = raw.toLowerCase().match(/[\p{L}]{4,}/gu) ?? [];
  const first = words.find((w) => !STOP.has(w));
  if (first) found.add(`#${first}`);
  return [...found].slice(0, 5);
}

/** Two memories are linked when they share a tag, with at most 2 shown. */
export function memoryEdges(nodes: readonly MemoryNodeInput[]): MemoryEdge[] {
  const tags = nodes.map((n) => memoryTags(n.text));
  const edges: MemoryEdge[] = [];
  for (let a = 0; a < nodes.length; a++) {
    for (let b = a + 1; b < nodes.length; b++) {
      const shared = tags[a].filter((tag) => tags[b].includes(tag)).slice(0, 2);
      if (shared.length) edges.push({ a: nodes[a].id, b: nodes[b].id, tags: shared });
    }
  }
  return edges;
}

/** Stable positions on a ring, so a redraw never reshuffles the constellation. */
export function constellationPoints(
  nodes: readonly MemoryNodeInput[],
  w: number,
  h: number,
): MemoryPoint[] {
  if (!nodes.length || w <= 0 || h <= 0) return [];
  const cx = w / 2;
  const cy = h / 2;
  const rx = Math.min(w * 0.34, 170);
  const ry = Math.min(h * 0.34, 70);
  const step = (Math.PI * 2) / nodes.length;
  return nodes.map((n, i) => {
    const angle = -Math.PI / 2 + i * step + orbitSeed(n.id) * 0.3;
    return {
      id: n.id,
      text: n.text,
      tags: memoryTags(n.text),
      x: cx + Math.cos(angle) * rx,
      y: cy + Math.sin(angle) * ry,
    };
  });
}

function orbitSeed(id: string): number {
  let hash = 2166136261;
  for (let i = 0; i < id.length; i++) hash = Math.imul(hash ^ id.charCodeAt(i), 16777619);
  return (hash >>> 0) / 0xffffffff;
}

/** Tags with more than one entry, in first-seen order: the visible "shared tags". */
export function sharedTags(nodes: readonly MemoryNodeInput[]): MemoryTag[] {
  const map = new Map<string, string[]>();
  for (const node of nodes) {
    for (const tag of memoryTags(node.text)) {
      const ids = map.get(tag) ?? [];
      if (!ids.includes(node.id)) ids.push(node.id);
      map.set(tag, ids);
    }
  }
  return [...map]
    .filter(([, ids]) => ids.length > 1)
    .map(([tag, ids]) => ({ tag, ids }));
}
