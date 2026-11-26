// Orbit view layout — pure geometry for sessions revolving around KAI. A hash of
// the stable session id keeps a pill in the same place between draws; `phase`
// only turns the whole ring. No timers live here.

export interface OrbitSession {
  id: string;
  name: string;
  color: string;
  state: string;
}

export interface OrbitNode extends OrbitSession {
  x: number;
  y: number;
  radius: number;
  /** Where the little dot sits on the ellipse, in radians. */
  angle: number;
}

/** djb2, small and deterministic; a session never jumps when another arrives. */
export function orbitSeed(id: string): number {
  let hash = 5381;
  for (let i = 0; i < id.length; i++) hash = ((hash << 5) + hash + id.charCodeAt(i)) | 0;
  return (hash >>> 0) / 0xffffffff;
}

/**
 * Positions in a canvas of `w × h`, with KAI left of centre so the labels have
 * room on the right. The first session starts near the top and the rest are
 * evenly spread; `phase` is seconds, so the caller controls when it moves.
 */
export function orbitNodes(
  sessions: readonly OrbitSession[],
  w: number,
  h: number,
  phase = 0,
): OrbitNode[] {
  if (!sessions.length || w <= 0 || h <= 0) return [];
  const cx = w * 0.62;
  const cy = h * 0.5;
  const rx = Math.min(w * 0.28, 150);
  const ry = Math.min(h * 0.32, 82);
  const step = (Math.PI * 2) / sessions.length;
  return sessions.map((s, i) => {
    const angle = -Math.PI / 2 + i * step + orbitSeed(s.id) * 0.24 + phase * 0.18;
    return {
      ...s,
      x: cx + Math.cos(angle) * rx,
      y: cy + Math.sin(angle) * ry,
      radius: s.state === "approval" || s.state === "error" ? 11 : 9,
      angle,
    };
  });
}

/** Only the sessions that can be drawn inside the card, in their given order. */
export function visibleSessions(sessions: readonly OrbitSession[], limit = 8): OrbitSession[] {
  return sessions.slice(0, Math.max(0, limit));
}
