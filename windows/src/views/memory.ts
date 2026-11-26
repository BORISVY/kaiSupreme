// KAI's editable local memory — a new island tab, not a restyle of the chat's
// existing memory panel. Rust still owns `%APPDATA%\Coucou\kai-memory.json`;
// this card lists it on demand and only writes after a deliberate click.
// The constellation is a second, local view of the same rows: tags and edges
// are computed here, never sent anywhere, and it draws only when opened.

import { h, clear } from "./dom";
import { Bridge, type MemoryEntry } from "../core/bridge";
import { Sound } from "../core/sound";
import { State } from "../core/state";
import { constellationPoints, memoryEdges, sharedTags } from "../core/constellation";
import { reducedMotion, themeDef } from "../core/theme";
import { t, tl } from "../i18n/i18n";
import type { ViewActions, ViewHost } from "./views";

const GW = 500;
const GH = 156;

export function buildMemory(actions: ViewActions): ViewHost {
  let rows: MemoryEntry[] = [];
  let editing: string | null = null;
  let loading = false;
  let mode: "list" | "graph" = "list";
  let selected: string | null = null;

  const list = h("div", { class: "memory-list" });
  const graphCanvas = h("canvas", { class: "memory-graph-canvas", "aria-hidden": "true" }) as HTMLCanvasElement;
  const graphInfo = h("div", { class: "memory-graph-info" });
  const graph = h("div", { class: "memory-graph" }, graphCanvas, graphInfo);
  const listBtn = h("button", { class: "memory-mode on", type: "button" }, h("span", { text: tl("List") }));
  const graphBtn = h("button", { class: "memory-mode", type: "button" }, h("span", { text: tl("Constellation") }));
  const input = h("input", {
    type: "text",
    class: "memory-input",
    placeholder: t("Local memory"),
    spellcheck: "false",
  }) as HTMLInputElement;
  const add = h("button", { class: "memory-save", type: "button" }, h("span", { text: tl("Save") }));

  const el = h(
    "div",
    { class: "view" },
    h(
      "div",
      { class: "card wash memory-card" },
      h(
        "div",
        { class: "memory-head" },
        h("b", { text: tl("Local memory") }),
        h("div", { class: "memory-modes" }, listBtn, graphBtn),
      ),
      list,
      graph,
      h("div", { class: "memory-add" }, input, add),
    ),
  );
  (el.querySelector(".card") as HTMLElement).style.setProperty("--wash", "rgba(167,139,250,0.42)");

  function drawGraph() {
    const ctx = graphCanvas.getContext?.("2d");
    if (!ctx) return;
    const dpr = typeof window === "undefined" ? 1 : Math.min(2, window.devicePixelRatio || 1);
    if (graphCanvas.width !== Math.round(GW * dpr) || graphCanvas.height !== Math.round(GH * dpr)) {
      graphCanvas.width = Math.round(GW * dpr);
      graphCanvas.height = Math.round(GH * dpr);
    }
    graphCanvas.style.width = `${GW}px`;
    graphCanvas.style.height = `${GH}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, GW, GH);

    const palette = themeDef(State.settings.theme).colors;
    const points = constellationPoints(rows, GW, GH);
    const edges = memoryEdges(rows);
    for (const edge of edges) {
      const a = points.find((p) => p.id === edge.a);
      const b = points.find((p) => p.id === edge.b);
      if (!a || !b) continue;
      ctx.save();
      ctx.strokeStyle = `${palette[1]}55`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      ctx.restore();
    }
    for (const p of points) {
      ctx.save();
      ctx.shadowColor = p.id === selected ? palette[0] : palette[2];
      ctx.shadowBlur = p.id === selected ? 16 : reducedMotion() ? 0 : 8;
      ctx.fillStyle = p.id === selected ? palette[0] : palette[2];
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.id === selected ? 8 : 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      ctx.fillStyle = "#E8FBFF";
      ctx.font = '500 10px system-ui, "Segoe UI", sans-serif';
      const label = p.text.length > 26 ? `${p.text.slice(0, 25)}…` : p.text;
      ctx.fillText(label, p.x + 10, p.y + 3);
    }
    const shared = sharedTags(rows);
    const picked = rows.find((r) => r.id === selected);
    graphInfo.textContent = picked
      ? t("Selected memory") + ": " + picked.text
      : shared.length
        ? t("Shared tags") + ": " + shared.slice(0, 4).map((s) => s.tag).join(" ")
        : rows.length
          ? ""
          : t("Memory is empty");
  }

  function setMode(next: "list" | "graph") {
    mode = next;
    listBtn.classList.toggle("on", next === "list");
    graphBtn.classList.toggle("on", next === "graph");
    list.style.display = next === "list" ? "" : "none";
    graph.style.display = next === "graph" ? "" : "none";
    if (next === "graph") drawGraph();
  }

  function draw() {
    clear(list);
    if (!rows.length) {
      list.append(h("div", { class: "memory-empty", text: t("Memory is empty") }));
    } else {
      for (const row of rows) {
        if (editing === row.id) {
          const field = h("input", {
            type: "text",
            class: "memory-edit-input",
            value: row.text,
            spellcheck: "false",
          }) as HTMLInputElement;
          const save = h("button", { class: "memory-edit-save", type: "button" }, h("span", { text: tl("Save") }));
          const cancel = h("button", { class: "memory-edit-cancel", type: "button" }, h("span", { text: tl("Cancel") }));
          const commit = () => {
            const text = field.value.trim();
            editing = null;
            if (!text || text === row.text) {
              draw();
              return;
            }
            void Bridge.kaiMemoryEdit(row.id, text)
              .then((next) => {
                if (next) rows = next;
                else rows = rows.map((r) => (r.id === row.id ? { ...r, text } : r));
                Sound.play("tick");
              })
              .catch(() => Sound.play("error"))
              .finally(draw);
          };
          save.addEventListener("click", commit);
          cancel.addEventListener("click", () => { editing = null; draw(); });
          field.addEventListener("keydown", (e) => {
            const key = (e as KeyboardEvent).key;
            if (key === "Enter") { e.preventDefault(); commit(); }
            else if (key === "Escape") { e.preventDefault(); editing = null; draw(); }
            e.stopPropagation();
          });
          list.append(h("div", { class: "memory-row editing" }, field, save, cancel));
          continue;
        }

        const edit = h("button", { class: "memory-edit", type: "button", title: t("Edit") }, h("span", { text: tl("Edit") }));
        const forget = h("button", { class: "memory-forget", type: "button", title: t("Forget") }, h("span", { text: "×" }));
        edit.addEventListener("click", () => { editing = row.id; actions.keyboard(true); draw(); });
        forget.addEventListener("click", () => {
          void Bridge.kaiMemoryRemove(row.id)
            .then((next) => {
              if (next) rows = next;
              else rows = rows.filter((r) => r.id !== row.id);
              Sound.play("tick");
            })
            .catch(() => Sound.play("error"))
            .finally(draw);
        });
        list.append(h("div", { class: "memory-row" }, h("span", { class: "memory-text", text: row.text }), edit, forget));
      }
    }
    if (mode === "graph") drawGraph();
  }

  async function addRow() {
    const text = input.value.trim();
    if (!text) return;
    input.value = "";
    try {
      const next = await Bridge.kaiMemoryAdd(text);
      if (next) rows = next;
      else rows = [{ id: `local-${Date.now()}`, text, created: Date.now() }, ...rows];
      Sound.play("tick");
    } catch {
      input.value = text;
      Sound.play("error");
    }
    draw();
  }

  listBtn.addEventListener("click", () => setMode("list"));
  graphBtn.addEventListener("click", () => setMode("graph"));
  graphCanvas.addEventListener("click", (event) => {
    const rect = graphCanvas.getBoundingClientRect?.();
    if (!rect || !rect.width) return;
    const x = ((event as MouseEvent).clientX - rect.left) * (GW / rect.width);
    const y = ((event as MouseEvent).clientY - rect.top) * (GH / rect.height);
    const points = constellationPoints(rows, GW, GH);
    const hit = points.find((p) => Math.hypot(p.x - x, p.y - y) <= 16);
    selected = hit?.id ?? null;
    drawGraph();
  });
  add.addEventListener("click", () => void addRow());
  input.addEventListener("keydown", (e) => {
    const key = (e as KeyboardEvent).key;
    if (key === "Enter") { e.preventDefault(); void addRow(); }
    else if (key === "Escape") { e.preventDefault(); input.value = ""; actions.keyboard(false); }
    e.stopPropagation();
  });
  input.addEventListener("focus", () => actions.keyboard(true));
  input.addEventListener("blur", () => { if (!editing) actions.keyboard(false); });

  setMode("list");
  draw();

  return {
    el,
    focus() { input.focus(); },
    show() {
      if (loading) return;
      loading = true;
      void Bridge.kaiMemoryList()
        .then((next) => { if (next) rows = next; })
        .catch(() => {})
        .finally(() => { loading = false; draw(); });
    },
    sync() { draw(); },
  };
}
