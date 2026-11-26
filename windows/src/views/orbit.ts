// Orbit view — the new "wow" tab. Sessions revolve around KAI on a Canvas 2D
// ellipse, using the same task data as the Overview pills. The island's own
// frame loop drives `tick`; there is no timer of its own and, like every other
// animation here, it stops as soon as the island folds.

import { h } from "./dom";
import { reducedMotion, themeDef } from "../core/theme";
import { orbitNodes, visibleSessions } from "../core/orbit";
import { State } from "../core/state";
import { t, tl } from "../i18n/i18n";
import type { ViewHost } from "./views";

const W = 500;
const H = 214;

export function buildOrbit(): ViewHost {
  const canvas = h("canvas", { class: "orbit-canvas", "aria-hidden": "true" }) as HTMLCanvasElement;
  const count = h("span", { class: "orbit-count" });
  const empty = h("div", { class: "orbit-empty", text: tl("No sessions yet") });
  const el = h(
    "div",
    { class: "view orbit" },
    h(
      "div",
      { class: "card wash orbit-card" },
      h("div", { class: "orbit-head" }, h("b", { text: tl("Orbit") }), count),
      h("div", { class: "orbit-stage" }, canvas, empty),
    ),
  );
  (el.querySelector(".card") as HTMLElement).style.setProperty("--wash", "rgba(34,211,238,0.34)");

  let phase = 0;

  function sizeCanvas(ctx: CanvasRenderingContext2D): number {
    const dpr = typeof window === "undefined" ? 1 : Math.min(2, window.devicePixelRatio || 1);
    if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) {
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
    }
    canvas.style.width = `${W}px`;
    canvas.style.height = `${H}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return dpr;
  }

  function draw() {
    const ctx = canvas.getContext?.("2d");
    if (!ctx) return;
    sizeCanvas(ctx);
    ctx.clearRect(0, 0, W, H);

    const sessions = visibleSessions(State.tasks.map((task) => ({
      id: task.id,
      name: task.name,
      color: task.color,
      state: task.state,
    })));
    count.textContent = t("Orbit · {count} sessions", { count: sessions.length });
    empty.style.display = sessions.length ? "none" : "";
    if (!sessions.length) return;

    const palette = themeDef(State.settings.theme).colors;
    const nodes = orbitNodes(sessions, W, H, phase);

    // The tether makes it clear these are KAI's sessions, not free-floating dots.
    ctx.save();
    ctx.lineWidth = 1;
    ctx.strokeStyle = `${palette[0]}44`;
    for (const node of nodes) {
      ctx.beginPath();
      ctx.moveTo(16, H / 2);
      ctx.lineTo(node.x, node.y);
      ctx.stroke();
    }
    ctx.restore();

    ctx.save();
    ctx.lineWidth = 1.4;
    ctx.strokeStyle = `${palette[0]}88`;
    ctx.beginPath();
    ctx.ellipse(W * 0.62, H / 2, Math.min(W * 0.28, 150), Math.min(H * 0.32, 82), 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    for (const node of nodes) {
      ctx.save();
      ctx.shadowColor = node.color;
      ctx.shadowBlur = node.state === "approval" || node.state === "error" ? 16 : 9;
      ctx.fillStyle = node.color;
      ctx.beginPath();
      ctx.arc(node.x, node.y, node.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      ctx.fillStyle = "#E8FBFF";
      ctx.font = '600 11px system-ui, "Segoe UI", sans-serif';
      const label = node.name.length > 20 ? `${node.name.slice(0, 19)}…` : node.name;
      ctx.fillText(label, node.x + 14, node.y + 4);
    }
  }

  return {
    el,
    show() { draw(); },
    sync() { draw(); },
    tick(nowMs: number) {
      // State.view may still be "orbit" while the island is folded: returning
      // false there is what keeps the frame loop at 0 % CPU.
      if (State.mode !== "expanded" || State.view !== "orbit" || reducedMotion()) return false;
      if (!State.tasks.length) return false;
      phase = nowMs / 1000;
      draw();
      return true;
    },
  };
}
