// The compact system strip: four numbers beside KAI's face while the island is
// small. It shares the 1 s pull with the card through core/system.ts, gives the
// Spotify strip priority over the same band, and starts no timer of its own.

import { h } from "./dom";
import { State } from "../core/state";
import {
  SYSTEM_ID, System, formatMemory, formatPercent, formatTemp,
} from "../core/system";
import { tl, type Msg } from "../i18n/i18n";

export interface CompactSystemHost {
  el: HTMLElement;
  /** True only while the strip is on screen (the island hides the clock then). */
  readonly visible: boolean;
  /** `blocked` is set by the island while Spotify owns the compact band. */
  sync(blocked?: boolean): void;
  dispose(): void;
}

function cell(label: Msg, value: HTMLElement): HTMLElement {
  return h(
    "div",
    { class: "sys-mini-cell" },
    h("span", { class: "sys-mini-label", text: label }),
    value,
  );
}

export function buildCompactSystem(): CompactSystemHost {
  const cpuValue = h("span", { class: "sys-mini-value" });
  const gpuValue = h("span", { class: "sys-mini-value" });
  const ramValue = h("span", { class: "sys-mini-value" });
  const tempValue = h("span", { class: "sys-mini-value" });
  const cpu = cell(tl("CPU"), cpuValue);
  const gpu = cell(tl("GPU"), gpuValue);
  const ram = cell(tl("RAM"), ramValue);
  const temp = cell(tl("Temp"), tempValue);

  const el = h(
    "div",
    { class: "sys-mini" },
    cpu,
    gpu,
    ram,
    temp,
  );
  let onScreen = false;

  return {
    el,
    get visible() {
      return onScreen;
    },

    sync(blocked = false) {
      const declared = State.settings.activeIntegrations.includes(SYSTEM_ID);
      const show = State.mode === "compact" && declared && !blocked;
      if (show !== onScreen) {
        onScreen = show;
        el.classList.toggle("on", show);
      }
      System.watch("mini", show);
      if (!show) return;

      const stats = System.stats;
      const showCpu = stats?.cpuPercent != null && Number.isFinite(stats.cpuPercent);
      const showGpu = stats?.gpuPercent != null && Number.isFinite(stats.gpuPercent);
      const showRam = stats != null && stats.ramTotalBytes > 0;
      const tempC = stats?.cpuTempC ?? stats?.gpuTempC ?? null;
      const showTemp = tempC != null && Number.isFinite(tempC);

      cpu.style.display = showCpu ? "" : "none";
      gpu.style.display = showGpu ? "" : "none";
      ram.style.display = showRam ? "" : "none";
      temp.style.display = showTemp ? "" : "none";

      if (showCpu) cpuValue.textContent = formatPercent(stats?.cpuPercent ?? null);
      if (showGpu) gpuValue.textContent = formatPercent(stats?.gpuPercent ?? null);
      if (showRam) ramValue.textContent = formatMemory(stats);
      if (showTemp) tempValue.textContent = formatTemp(tempC);
    },

    dispose() {
      onScreen = false;
      System.watch("mini", false);
    },
  };
}
