// KAI's system card — numbers only, in its own .sys-* classes.
//
// Nothing here talks to the OS or starts a timer: the shared store in
// core/system.ts is watched by the overview while this card is on screen, and
// the same store feeds the compact strip and the energy ring. The little
// sparklines reuse the samples that store already keeps; the busiest-process
// view asks for a separate read only while this card is really visible.

import { dot, h } from "./dom";
import {
  System, formatBytes, formatMemory, formatPercent, formatTemp,
  type ProcessStat,
} from "../core/system";
import { t, tl, type Msg } from "../i18n/i18n";

export interface SystemCardHost {
  el: HTMLElement;
  sync(visible?: boolean): void;
  /** Ctrl+/ → Processes: open the top-process rows without a second poller. */
  showProcesses(): void;
}

interface Metric {
  el: HTMLElement;
  value: HTMLElement;
  spark: HTMLElement | null;
}

function clamp(value: number): number {
  return Math.max(0, Math.min(100, Number.isFinite(value) ? value : 0));
}

/** A silent, data-URI polyline: no canvas, no library, no text. */
function sparkline(values: number[]): string {
  if (values.length < 2) return "none";
  const points = values
    .map((value, i) => `${((i * 100) / (values.length - 1)).toFixed(1)},${(19 - clamp(value) * 0.18).toFixed(1)}`)
    .join(" ")
    .replace(/ /g, "%20");
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 20' `
    + `preserveAspectRatio='none'><polyline points='${points}' fill='none' `
    + `stroke='%2338BDF8' stroke-width='1.5' vector-effect='non-scaling-stroke' `
    + `opacity='0.55'/></svg>`;
  return `url("data:image/svg+xml,${svg}")`;
}

function metric(label: Msg, className = "", withSpark = true): Metric {
  const value = h("span", { class: "sys-value" });
  const spark = withSpark ? h("span", { class: "sys-spark", "aria-hidden": "true" }) : null;
  const el = h(
    "div",
    { class: className ? `sys-cell ${className}` : "sys-cell" },
    h("span", { class: "sys-label", text: label }),
    value,
    ...(spark ? [spark] : []),
  );
  return { el, value, spark };
}

function processRow(): { el: HTMLElement; name: HTMLElement; cpu: HTMLElement; ram: HTMLElement } {
  const name = h("span", { class: "sys-proc-name" });
  const cpu = h("span", { class: "sys-proc-value" });
  const ram = h("span", { class: "sys-proc-value" });
  return {
    el: h("div", { class: "sys-proc-row" }, name, cpu, ram),
    name,
    cpu,
    ram,
  };
}

export function buildSystemCard(): SystemCardHost {
  const cpu = metric(tl("CPU"));
  const gpu = metric(tl("GPU"));
  const ram = metric(tl("RAM"));
  const temp = metric(tl("Temp"), "sys-cell-wide", false);
  const rows = [processRow(), processRow(), processRow()];

  let showProcesses = false;
  let lastProcessRead = 0;

  const more = h("button", {
    class: "sys-more",
    type: "button",
    text: "⋯",
    onclick: () => {
      showProcesses = !showProcesses;
      lastProcessRead = 0;
    },
  });

  const el = h(
    "div",
    { class: "sys-card" },
    h(
      "div",
      { class: "sys-head" },
      dot("#38BDF8", 7),
      h("b", { text: tl("System") }),
      h("span", { class: "sys-sub", text: tl("Integration") }),
      more,
    ),
    h("div", { class: "sys-grid" }, cpu.el, gpu.el, ram.el, temp.el),
    h("div", { class: "sys-proc" }, ...rows.map((row) => row.el)),
  );

  function fillRows(list: ProcessStat[]) {
    rows.forEach((row, i) => {
      const stat = list[i];
      row.name.textContent = stat ? stat.name : "—";
      row.cpu.textContent = stat ? formatPercent(stat.cpuPercent) : "—";
      row.ram.textContent = stat ? formatBytes(stat.ramBytes) : "—";
    });
  }

  return {
    el,
    showProcesses() {
      showProcesses = true;
      lastProcessRead = 0;
      el.classList.add("processes");
    },
    sync(visible = true) {
      const stats = System.stats;
      el.classList.toggle("processes", showProcesses);

      const showCpu = stats?.cpuPercent != null && Number.isFinite(stats.cpuPercent);
      const showGpu = stats?.gpuPercent != null && Number.isFinite(stats.gpuPercent);
      const showRam = stats != null && stats.ramTotalBytes > 0;
      const cpuTemp = stats?.cpuTempC != null && Number.isFinite(stats.cpuTempC) ? stats.cpuTempC : null;
      const gpuTemp = stats?.gpuTempC != null && Number.isFinite(stats.gpuTempC) ? stats.gpuTempC : null;
      const showTemp = cpuTemp != null || gpuTemp != null;

      cpu.el.style.display = showCpu ? "" : "none";
      gpu.el.style.display = showGpu ? "" : "none";
      ram.el.style.display = showRam ? "" : "none";
      temp.el.style.display = showTemp ? "" : "none";
      const metricCount = [showCpu, showGpu, showRam].filter(Boolean).length;
      (el.querySelector(".sys-grid") as HTMLElement).style.gridTemplateColumns =
        metricCount > 0 ? `repeat(${metricCount}, minmax(0, 1fr))` : "";

      if (showCpu) cpu.value.textContent = formatPercent(stats?.cpuPercent ?? null);
      if (showGpu) gpu.value.textContent = formatPercent(stats?.gpuPercent ?? null);
      if (showRam) ram.value.textContent = formatMemory(stats);
      if (showTemp) {
        const parts: string[] = [];
        if (cpuTemp != null) parts.push(`${t("CPU")} ${formatTemp(cpuTemp)}`);
        if (gpuTemp != null) parts.push(`${t("GPU")} ${formatTemp(gpuTemp)}`);
        temp.value.textContent = parts.join(" · ");
      }

      if (cpu.spark) cpu.spark.style.backgroundImage = sparkline(System.history.cpu);
      if (gpu.spark) gpu.spark.style.backgroundImage = sparkline(System.history.gpu);
      if (ram.spark) ram.spark.style.backgroundImage = sparkline(System.history.ram);

      if (!showProcesses) return;
      fillRows(System.processes);
      const now = Date.now();
      if (visible && now - lastProcessRead >= 1000) {
        lastProcessRead = now;
        void System.refreshProcesses();
      }
    },
  };
}
