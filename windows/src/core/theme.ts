// Cyber Aurora — the KAI theme presets. Pure rules + one DOM application point.
// No new dependency, no timer, no network: the theme lives in settings.json and
// Rust owns that file. Unknown values fall back to the shipped preset.

import { N_ } from "../i18n/i18n";

export const THEME_IDS = ["cyber", "sunset", "matrix", "rainbow"] as const;
export type ThemeId = (typeof THEME_IDS)[number];

export interface ThemeDef {
  id: ThemeId;
  label: string;
  /** Default accent when the user has not picked one. */
  accent: string;
  /** Used by the theme preview chips and the Canvas orbit. */
  colors: readonly [string, string, string];
}

/** Display order is the picker's order; "cyber" is what a fresh install gets. */
export const THEMES: readonly ThemeDef[] = [
  {
    id: "cyber",
    label: N_("Cyber aurora"),
    accent: "#22d3ee",
    colors: ["#22d3ee", "#f472b6", "#a78bfa"],
  },
  {
    id: "sunset",
    label: N_("Sunset neon"),
    accent: "#fb923c",
    colors: ["#fb923c", "#f472b6", "#fbbf24"],
  },
  {
    id: "matrix",
    label: N_("Matrix lime"),
    accent: "#a3e635",
    colors: ["#a3e635", "#22d3ee", "#34d399"],
  },
  {
    id: "rainbow",
    label: N_("Rainbow pulse"),
    accent: "#c084fc",
    colors: ["#22d3ee", "#f472b6", "#a3e635"],
  },
];

export function sanitizeTheme(value: unknown): ThemeId {
  return typeof value === "string" && (THEME_IDS as readonly string[]).includes(value)
    ? (value as ThemeId)
    : "cyber";
}

/** Empty means "use the preset's accent"; a bad value is dropped, never kept. */
export function sanitizeAccent(value: unknown): string {
  if (typeof value !== "string") return "";
  return /^#[0-9a-fA-F]{6}$/.test(value.trim()) ? value.trim().toLowerCase() : "";
}

export function themeDef(id: unknown): ThemeDef {
  const clean = sanitizeTheme(id);
  return THEMES.find((theme) => theme.id === clean) ?? THEMES[0];
}

/** The colour CSS should use for --neon-accent, including a user's override. */
export function accentColor(theme: unknown, accent: unknown): string {
  return sanitizeAccent(accent) || themeDef(sanitizeTheme(theme)).accent;
}

/** `prefers-reduced-motion` is the only motion switch; no settings field for it. */
export function reducedMotion(): boolean {
  return typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches === true;
}

/**
 * The one place that touches the document for a theme. `data-theme` selects the
 * preset's CSS tokens; `--neon-accent` carries the optional user colour.
 */
export function applyTheme(theme: unknown, accent: unknown): void {
  if (typeof document === "undefined" || !document.documentElement) return;
  const id = sanitizeTheme(theme);
  const root = document.documentElement;
  if (root.dataset) root.dataset.theme = id;
  root.style.setProperty("--neon-accent", accentColor(id, accent));
}
