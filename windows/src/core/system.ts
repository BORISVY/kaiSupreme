// KAI — live system stats, pulled from the OS only while something shows them.
//
// One shared store feeds the overview card, the compact strip, the closed
// island and the energy ring. The Rust command is deliberately pull-only: no
// background poller, no event, and no OS work unless a surface is visible
// (the closed island counts while the System pill is declared). A 1 s interval
// starts on the first visible watcher and stops when the last one goes away.

import { clamp } from "./anim";
import { Bridge } from "./bridge";
import { State } from "./state";

export const SYSTEM_ID = "integration_system";

/** Mirrors SystemStats in src-tauri/src/system.rs (camelCase on the wire). */
export interface SystemStats {
  cpuPercent: number | null;
  gpuPercent: number | null;
  ramUsedBytes: number;
  ramTotalBytes: number;
  cpuTempC: number | null;
  gpuTempC: number | null;
}

/** One row of the card's optional "busiest processes" view. */
export interface ProcessStat {
  pid: number;
  name: string;
  cpuPercent: number;
  ramBytes: number;
}

/** Last minute of numbers, oldest first — for the card's silent sparklines. */
export interface SystemHistory {
  cpu: number[];
  gpu: number[];
  ram: number[];
}

const HISTORY = 60;

/** 0…1 pressure for the existing ring: the busiest of CPU, GPU and RAM. */
export function systemLoad(stats: SystemStats | null): number {
  if (!stats) return 0;
  const cpu = stats.cpuPercent ?? 0;
  const gpu = stats.gpuPercent ?? 0;
  const total = stats.ramTotalBytes > 0 ? stats.ramTotalBytes : 0;
  const ram = total > 0 ? (clamp(stats.ramUsedBytes, 0, total) / total) * 100 : 0;
  return clamp(Math.max(cpu, gpu, ram) / 100, 0, 1);
}

export function formatPercent(value: number | null): string {
  return value == null || !Number.isFinite(value) ? "n/d" : `${Math.round(clamp(value, 0, 100))}%`;
}

export function formatBytes(bytes: number): string {
  const value = Math.max(0, bytes) / (1024 * 1024 * 1024);
  return `${value >= 10 ? value.toFixed(0) : value.toFixed(1)}G`;
}

export function formatMemory(stats: SystemStats | null): string {
  if (!stats || stats.ramTotalBytes <= 0) return "n/d";
  return `${formatBytes(stats.ramUsedBytes)}/${formatBytes(stats.ramTotalBytes)}`;
}

/** Windows has no stable public GPU thermal API; `n/d` is honest about that. */
export function formatTemp(celsius: number | null): string {
  return celsius == null || !Number.isFinite(celsius) ? "n/d" : `${Math.round(celsius)}°`;
}

/**
 * The closed island's one line: three numbers, no prose. Labels are passed in
 * so the caller can translate them; the defaults keep the formatter testable.
 */
export function formatClosed(
  stats: SystemStats | null,
  labels: { cpu: string; gpu: string; ram: string } = { cpu: "CPU", gpu: "GPU", ram: "RAM" },
): string {
  const parts: string[] = [];
  if (stats?.cpuPercent != null && Number.isFinite(stats.cpuPercent)) {
    parts.push(`${labels.cpu} ${formatPercent(stats.cpuPercent)}`);
  }
  if (stats?.gpuPercent != null && Number.isFinite(stats.gpuPercent)) {
    parts.push(`${labels.gpu} ${formatPercent(stats.gpuPercent)}`);
  }
  if (stats != null && stats.ramTotalBytes > 0) {
    parts.push(`${labels.ram} ${formatMemory(stats)}`);
  }
  return parts.join(" · ");
}

class SystemMonitor {
  stats: SystemStats | null = null;
  load = 0;
  history: SystemHistory = { cpu: [], gpu: [], ram: [] };
  processes: ProcessStat[] = [];

  private watchers = new Set<string>();
  private timer: number | null = null;
  private pending = false;

  private pushHistory(next: SystemStats): boolean {
    const total = next.ramTotalBytes > 0 ? next.ramTotalBytes : 0;
    const series: Array<[keyof SystemHistory, number]> = [
      ["cpu", clamp(next.cpuPercent ?? 0, 0, 100)],
      ["gpu", clamp(next.gpuPercent ?? 0, 0, 100)],
      ["ram", total > 0 ? (clamp(next.ramUsedBytes, 0, total) / total) * 100 : 0],
    ];
    const changed = this.history.cpu.length < HISTORY
      || series.some(([key, value]) => this.history[key][this.history[key].length - 1] !== value);
    for (const [key, value] of series) {
      this.history[key].push(value);
      if (this.history[key].length > HISTORY) this.history[key].shift();
    }
    return changed;
  }

  get watching(): boolean {
    return this.watchers.size > 0;
  }

  /**
   * `source` is the card or the compact strip. Each one owns its own flag, so
   * the last visible surface keeps the 1 s tick alive and the first hidden one
   * never stops a tick another surface still needs.
   */
  watch(source: string, visible: boolean) {
    if (visible) this.watchers.add(source);
    else this.watchers.delete(source);

    if (this.watchers.size > 0) {
      if (this.timer != null) return;
      this.timer = window.setInterval(() => { void this.refresh(); }, 1000);
      void this.refresh();
    } else if (this.timer != null) {
      window.clearInterval(this.timer);
      this.timer = null;
    }
  }

  async refresh() {
    if (this.pending) return;
    this.pending = true;
    try {
      const next = await Bridge.systemStats();
      if (!next) return;
      const changed =
        this.stats == null ||
        this.stats.cpuPercent !== next.cpuPercent ||
        this.stats.gpuPercent !== next.gpuPercent ||
        this.stats.ramUsedBytes !== next.ramUsedBytes ||
        this.stats.ramTotalBytes !== next.ramTotalBytes ||
        this.stats.cpuTempC !== next.cpuTempC ||
        this.stats.gpuTempC !== next.gpuTempC;
      const historyChanged = this.pushHistory(next);
      this.stats = next;
      this.load = systemLoad(next);
      if (changed || historyChanged) State.notify();
    } finally {
      this.pending = false;
    }
  }

  /** Called only by the expanded card while its process view is showing. */
  async refreshProcesses() {
    try {
      const next = await Bridge.systemProcesses();
      if (!next) return;
      this.processes = next;
      State.notify();
    } catch {
      // Keep the last list: a failed read is not a reason to blank the card.
    }
  }

  dispose() {
    if (this.timer != null) window.clearInterval(this.timer);
    this.timer = null;
    this.watchers.clear();
  }
}

export const System = new SystemMonitor();
