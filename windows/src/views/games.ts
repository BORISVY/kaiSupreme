// Steam / Epic price view. Every store request is an explicit click: Search,
// Add, Check now, or the interval the user can see next to the switch. Rust owns
// the file, the four switches and the sleeping task; this view only shows what
// it sends back, with an absolute timestamp and the store's own currency.

import { clear, h } from "./dom";
import { State } from "../core/state";
import { Bridge } from "../core/bridge";
import { Sound } from "../core/sound";
import { language, t, tl } from "../i18n/i18n";
import {
  absoluteStamp, cleanCountry, cleanInterval, detectStoreUrl, money,
  type GameSearchHit, type PriceWatchState,
} from "../core/game-prices";
import type { ViewActions, ViewHost } from "./views";

export function buildGames(actions: ViewActions): ViewHost {
  let hits: GameSearchHit[] = [];
  let status = "";
  let busy = false;

  const store = h("select", { class: "games-store", title: tl("Game prices") }) as HTMLSelectElement;
  store.append(
    h("option", { value: "steam", text: "Steam" }),
    h("option", { value: "epic", text: "Epic Games" }),
  );
  const query = h("input", {
    type: "text", class: "games-query", placeholder: t("Search"), spellcheck: "false",
  }) as HTMLInputElement;
  const searchBtn = h("button", { class: "games-search", type: "button" }, h("span", { text: tl("Search") }));
  const link = h("input", {
    type: "text", class: "games-link", placeholder: t("Steam or Epic store link"), spellcheck: "false",
  }) as HTMLInputElement;
  const linkBtn = h("button", { class: "games-add-link", type: "button" }, h("span", { text: tl("Add by link") }));
  const results = h("div", { class: "games-results" });
  const list = h("div", { class: "games-list" });

  const autoBtn = h("button", { class: "games-toggle", type: "button", title: tl("Automatic checks") }, h("span", { text: "✓" }));
  const interval = h("input", {
    type: "number", class: "games-interval", min: "5", max: "1440", step: "1",
    title: tl("Automatic checks"),
  }) as HTMLInputElement;
  const country = h("input", {
    type: "text", class: "games-country", maxlength: "2", placeholder: t("Store country"), spellcheck: "false",
  }) as HTMLInputElement;
  const whatsappBtn = h(
    "button", { class: "games-toggle", type: "button", title: tl("Price alerts on WhatsApp") },
    h("span", { text: "✓" }),
  );
  const checkBtn = h("button", { class: "games-check", type: "button" }, h("span", { text: tl("Check now") }));
  const statusEl = h("div", { class: "games-status" });

  const el = h(
    "div",
    { class: "view games" },
    h(
      "div",
      { class: "card wash games-card" },
      h(
        "div",
        { class: "games-head" },
        h("b", { text: tl("Game prices") }),
        statusEl,
        checkBtn,
      ),
      h("div", { class: "games-find" }, store, query, searchBtn),
      h("div", { class: "games-find" }, link, linkBtn),
      results,
      list,
      h(
        "div",
        { class: "games-controls" },
        autoBtn,
        interval,
        h("span", { class: "games-unit", text: tl("min") }),
        country,
        whatsappBtn,
      ),
      h("div", { class: "games-note", text: tl("No accounts or API keys — prices come from the store.") }),
    ),
  );
  (el.querySelector(".card") as HTMLElement).style.setProperty("--wash", "rgba(34,211,238,0.34)");

  function adopt(next: PriceWatchState | null | undefined) {
    if (!next) return;
    const previous = State.priceWatch;
    State.priceWatch = next;
    if (
      previous.enabled !== next.enabled || previous.intervalMinutes !== next.intervalMinutes
      || previous.whatsapp !== next.whatsapp || previous.country !== next.country
    ) {
      State.settings = {
        ...State.settings,
        gamePricesEnabled: next.enabled,
        gamePricesInterval: next.intervalMinutes,
        gamePricesWhatsapp: next.whatsapp,
        gamePricesCountry: next.country,
      };
    }
    draw();
  }

  function fail(message: string) {
    status = message;
    Sound.play("error");
    draw();
  }

  async function search() {
    const text = query.value.trim();
    if (!text || busy) return;
    busy = true;
    status = t("Searching…");
    draw();
    try {
      const found = await Bridge.gamePricesSearch(store.value, text, cleanCountry(country.value));
      hits = found ?? [];
      status = hits.length ? "" : t("No games found");
    } catch (error) {
      hits = [];
      status = error instanceof Error ? error.message : t("Could not reach the store");
    } finally {
      busy = false;
      draw();
    }
  }

  async function addHit(hit: GameSearchHit) {
    if (busy) return;
    busy = true;
    draw();
    try {
      const next = await Bridge.gamePricesAdd(hit.store, hit.id, cleanCountry(country.value));
      // A null answer means Rust could not fetch the game. Keep the row and
      // say so: dropping it here looked like the click did nothing at all.
      if (!next) throw new Error(t("Could not reach the store"));
      adopt(next);
      hits = hits.filter((row) => row.id !== hit.id);
      status = "";
      Sound.play("tick");
    } catch (error) {
      status = error instanceof Error ? error.message : t("Could not reach the store");
      Sound.play("error");
    } finally {
      busy = false;
      draw();
    }
  }

  async function addLink() {
    const raw = link.value.trim();
    if (!raw || busy) return;
    const hint = detectStoreUrl(raw);
    if (!hint) {
      status = t("Paste a Steam or Epic store link.");
      draw();
      return;
    }
    busy = true;
    draw();
    try {
      const next = await Bridge.gamePricesAddUrl(raw, cleanCountry(country.value));
      if (!next) throw new Error(t("Could not reach the store"));
      adopt(next);
      link.value = "";
      status = "";
      Sound.play("tick");
    } catch (error) {
      status = error instanceof Error ? error.message : t("Could not reach the store");
      Sound.play("error");
    } finally {
      busy = false;
      draw();
    }
  }

  async function setOptions(patch: Partial<{ enabled: boolean; whatsapp: boolean; intervalMinutes: number; country: string }>) {
    const watch = State.priceWatch;
    const options = {
      enabled: patch.enabled ?? watch.enabled,
      intervalMinutes: cleanInterval(patch.intervalMinutes ?? watch.intervalMinutes),
      whatsapp: patch.whatsapp ?? watch.whatsapp,
      country: cleanCountry(patch.country ?? watch.country),
    };
    interval.value = String(options.intervalMinutes);
    country.value = options.country;
    try {
      adopt(await Bridge.gamePricesSetOptions(options));
      Sound.play("tick");
    } catch (error) {
      status = error instanceof Error ? error.message : t("Could not reach the store");
      Sound.play("error");
      draw();
    }
  }

  async function checkNow() {
    if (busy || State.paused) return;
    busy = true;
    status = t("Checking prices…");
    draw();
    try {
      adopt(await Bridge.gamePricesCheckNow());
      status = "";
      Sound.play("tick");
    } catch (error) {
      status = error instanceof Error ? error.message : t("Could not reach the store");
      Sound.play("error");
    } finally {
      busy = false;
      draw();
    }
  }

  function drawResults() {
    clear(results);
    if (!hits.length) return;
    for (const hit of hits) {
      const add = h("button", { class: "games-row-add", type: "button" }, h("span", { text: tl("Add") }));
      add.addEventListener("click", () => void addHit(hit));
      results.append(
        h(
          "div",
          { class: "games-row result" },
          h("span", { class: "games-store", text: hit.store === "epic" ? "Epic" : "Steam" }),
          h("span", { class: "games-name", text: hit.title }),
          h("span", { class: "games-price", text: money(hit.finalPrice, hit.currency) }),
          add,
        ),
      );
    }
  }

  function drawList() {
    clear(list);
    const games = State.priceWatch.games;
    if (!games.length) {
      list.append(h("div", {
        class: "games-empty",
        text: t("No games watched") + " · " + t("Add a game by search or paste a store link."),
      }));
      return;
    }
    for (const game of games) {
      const open = h("button", { class: "games-row-open", type: "button", title: t("Open") }, h("span", { text: tl("Open") }));
      open.addEventListener("click", () => actions.openUrl(game.url));
      const remove = h("button", { class: "games-row-remove", type: "button", title: t("Remove") }, h("span", { text: "×" }));
      remove.addEventListener("click", () => {
        void Bridge.gamePricesRemove(game.id)
          .then((next) => { adopt(next); Sound.play("tick"); })
          .catch(() => fail(t("Could not reach the store")));
      });
      const price = game.finalPrice > 0
        ? money(game.finalPrice, game.currency)
        : (game.error ? t(game.error) : "—");
      const when = game.checkedAt > 0
        ? t("Checked at {date}", { date: absoluteStamp(game.checkedAt, language()) })
        : "";
      const off = game.discountPercent > 0 ? ` −${game.discountPercent}%` : "";
      list.append(
        h(
          "div",
          { class: "games-row" + (game.error ? " has-error" : "") },
          h("span", { class: "games-store", text: game.store === "epic" ? "Epic" : "Steam" }),
          h("span", { class: "games-name", text: game.title }),
          h("span", { class: "games-price", text: price + off }),
          h("span", { class: "games-when", text: when }),
          open,
          remove,
        ),
      );
    }
  }

  function draw() {
    const watch = State.priceWatch;
    autoBtn.classList.toggle("on", watch.enabled);
    whatsappBtn.classList.toggle("on", watch.whatsapp);
    if (document.activeElement !== interval) interval.value = String(watch.intervalMinutes);
    if (document.activeElement !== country) country.value = watch.country;
    checkBtn.disabled = busy || State.paused || watch.checking;
    statusEl.textContent = status || (
      watch.enabled && watch.nextCheckAt > 0
        ? t("Next check at {date}", { date: absoluteStamp(watch.nextCheckAt, language()) })
        : ""
    );
    drawResults();
    drawList();
  }

  autoBtn.addEventListener("click", () => void setOptions({ enabled: !State.priceWatch.enabled }));
  whatsappBtn.addEventListener("click", () => void setOptions({ whatsapp: !State.priceWatch.whatsapp }));
  interval.addEventListener("change", () => void setOptions({ intervalMinutes: Number(interval.value) }));
  country.addEventListener("change", () => void setOptions({ country: country.value }));
  searchBtn.addEventListener("click", () => void search());
  linkBtn.addEventListener("click", () => void addLink());
  checkBtn.addEventListener("click", () => void checkNow());
  query.addEventListener("keydown", (e) => {
    if ((e as KeyboardEvent).key === "Enter") { e.preventDefault(); void search(); }
    e.stopPropagation();
  });
  link.addEventListener("keydown", (e) => {
    if ((e as KeyboardEvent).key === "Enter") { e.preventDefault(); void addLink(); }
    e.stopPropagation();
  });

  draw();

  return {
    el,
    focus() { query.focus(); },
    show() {
      void Bridge.gamePricesState().then(adopt).catch(() => {});
    },
    sync() { draw(); },
  };
}
