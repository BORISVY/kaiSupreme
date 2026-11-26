// Theme Studio — four local presets and an optional accent colour. Everything
// is saved through the same Bridge.saveSettings path as the other preferences,
// so Rust remains the owner of settings.json. No font is downloaded: the neon
// type is CSS on the system font stack.

import { h, clear } from "./dom";
import { THEMES, sanitizeAccent, sanitizeTheme } from "../core/theme";
import { State } from "../core/state";
import { t, tl } from "../i18n/i18n";
import type { ViewActions, ViewHost } from "./views";

export function buildTheme(actions: ViewActions): ViewHost {
  const grid = h("div", { class: "theme-grid" });
  const accent = h("input", {
    class: "theme-accent",
    type: "color",
    title: tl("Accent color"),
    "aria-label": tl("Accent color"),
  }) as HTMLInputElement;
  const status = h("div", { class: "theme-status" });
  const reset = h(
    "button",
    { class: "theme-reset", type: "button", onclick: () => actions.setTheme("cyber", "") },
    h("span", { text: tl("Restore defaults") }),
  );
  const cards = new Map<string, { button: HTMLButtonElement; dots: HTMLElement[] }>();

  for (const def of THEMES) {
    const dots = def.colors.map(() => h("span", { class: "theme-dot" }));
    dots.forEach((dot, i) => dot.style.setProperty("--dot", def.colors[i]));
    const button = h(
      "button",
      {
        class: "theme-card",
        type: "button",
        title: tl(def.label),
        onclick: () => actions.setTheme(def.id, State.settings.themeAccent),
      },
      h("span", { class: "theme-swatch" }, ...dots),
      h("b", { text: tl(def.label) }),
    );
    cards.set(def.id, { button, dots });
    grid.append(button);
  }

  accent.addEventListener("input", () => {
    const value = sanitizeAccent(accent.value);
    if (value) actions.setTheme(State.settings.theme, value);
  });

  const el = h(
    "div",
    { class: "view theme-studio" },
    h(
      "div",
      { class: "card wash theme-panel" },
      h("div", { class: "theme-head" }, h("b", { text: tl("Theme studio") }), status),
      grid,
      h("div", { class: "theme-foot" }, h("span", { text: tl("Accent color") }), accent, reset),
    ),
  );
  (el.querySelector(".card") as HTMLElement).style.setProperty("--wash", "rgba(192,132,252,0.4)");

  return {
    el,
    sync() {
      const id = sanitizeTheme(State.settings.theme);
      for (const [key, card] of cards) card.button.classList.toggle("on", key === id);
      const chosen = sanitizeAccent(State.settings.themeAccent);
      if (accent.value !== chosen) accent.value = chosen || THEMES.find((x) => x.id === id)!.accent;
      clear(status);
      status.append(h("span", { text: t("Neon · {theme}", { theme: t(THEMES.find((x) => x.id === id)!.label) }) }));
    },
  };
}
