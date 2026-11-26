// Steam / Epic price watch. The page must never own a timer or a network call:
// Rust sleeps on the visible interval, and only an explicit click asks it to
// search, add, remove or check. The WhatsApp switch is a second, separate door.

import { afterEach, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Bridge } from "../src/core/bridge.ts";
import {
  absoluteStamp, cleanCountry, cleanInterval, detectStoreUrl, isPriceDrop, money,
} from "../src/core/game-prices.ts";
import { DEFAULT_SETTINGS, State } from "../src/core/state.ts";
import { Sound } from "../src/core/sound.ts";
import { buildGames } from "../src/views/games.ts";
import { installFakeDom } from "./fakedom.mjs";

installFakeDom();

const source = (relative) => readFileSync(fileURLToPath(new URL(`../src/${relative}`, import.meta.url)), "utf8");
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

const original = {
  play: Sound.play,
  state: Bridge.gamePricesState,
  search: Bridge.gamePricesSearch,
  add: Bridge.gamePricesAdd,
  addUrl: Bridge.gamePricesAddUrl,
  remove: Bridge.gamePricesRemove,
  options: Bridge.gamePricesSetOptions,
  check: Bridge.gamePricesCheckNow,
};

function watch(over = {}) {
  return {
    games: [], enabled: false, intervalMinutes: 30, whatsapp: false, country: "",
    nextCheckAt: 0, checking: false,
    ...over,
  };
}

let sentOptions;
let checks;
let state;

beforeEach(() => {
  State.settings = { ...DEFAULT_SETTINGS };
  State.priceWatch = watch();
  State.paused = false;
  state = watch();
  sentOptions = [];
  checks = 0;
  Sound.play = () => {};
  Bridge.gamePricesState = async () => state;
  Bridge.gamePricesSetOptions = async (options) => {
    sentOptions.push(options);
    state = watch(options);
    return state;
  };
  Bridge.gamePricesCheckNow = async () => {
    checks += 1;
    return state;
  };
});

afterEach(() => {
  Sound.play = original.play;
  Bridge.gamePricesState = original.state;
  Bridge.gamePricesSearch = original.search;
  Bridge.gamePricesAdd = original.add;
  Bridge.gamePricesAddUrl = original.addUrl;
  Bridge.gamePricesRemove = original.remove;
  Bridge.gamePricesSetOptions = original.options;
  Bridge.gamePricesCheckNow = original.check;
});

test("money, timestamps and URL detection keep Rust's contract", () => {
  assert.equal(money(1999, "usd"), "USD 19.99");
  assert.equal(money(123456, "EUR"), "EUR 1234.56");
  assert.match(absoluteStamp(Date.UTC(2026, 0, 2, 15, 4), "en-US", "UTC"), /Jan.*02.*2026.*03:04/);
  assert.equal(absoluteStamp(Number.NaN), "");
  assert.equal(isPriceDrop(null, 1999), false, "the first price is not a drop");
  assert.equal(isPriceDrop(2999, 1999), true);
  assert.equal(isPriceDrop(1999, 1999), false);
  assert.equal(cleanCountry(" br "), "BR");
  assert.equal(cleanCountry("brazil"), "");
  assert.equal(cleanInterval(1), 5);
  assert.equal(cleanInterval(9999), 1440);
  assert.equal(detectStoreUrl("https://store.steampowered.com/app/1145360/Hades/"), "steam");
  assert.equal(detectStoreUrl("https://store.epicgames.com/en-US/p/hades"), "epic");
  assert.equal(detectStoreUrl("http://store.steampowered.com/app/1145360/"), null);
  assert.equal(detectStoreUrl("https://evil.example/app/1145360"), null);
});

test("the automatic switch and the WhatsApp switch are separate, visible doors", async () => {
  const view = buildGames({ openUrl() {} });
  const toggles = view.el.find(".games-toggle");
  assert.equal(toggles.length, 2);

  toggles[0].fire("click");
  await flush();
  assert.deepEqual(sentOptions[0], {
    enabled: true, intervalMinutes: 30, whatsapp: false, country: "",
  });

  toggles[1].fire("click");
  await flush();
  assert.deepEqual(sentOptions[1], {
    enabled: true, intervalMinutes: 30, whatsapp: true, country: "",
  });
  assert.equal(State.settings.gamePricesWhatsapp, true);
  assert.equal(State.settings.gamePricesEnabled, true);
});

test("Check now is an explicit click and Pause blocks it", async () => {
  const view = buildGames({ openUrl() {} });
  const button = view.el.querySelector(".games-check");
  State.paused = true;
  view.sync();
  assert.equal(button.disabled, true);
  button.fire("click");
  await flush();
  assert.equal(checks, 0);

  State.paused = false;
  view.sync();
  button.fire("click");
  await flush();
  assert.equal(checks, 1);
});

test("a failed add keeps the search result and explains why", async () => {
  const hit = {
    store: "epic", id: "min:2ae6edb2223c4f8c97e9839b5b6497bb", title: "Hades",
    url: "https://store.epicgames.com/en-US/p/hades", currency: "BRL",
    finalPrice: 7399, originalPrice: 7399, discountPercent: 0,
  };
  Bridge.gamePricesSearch = async () => [hit];
  Bridge.gamePricesAdd = async () => null;
  const view = buildGames({ openUrl() {} });
  view.el.querySelector(".games-query").value = "hades";
  view.el.querySelector(".games-search").fire("click");
  await flush();
  assert.equal(view.el.find(".result").length, 1);
  view.el.querySelector(".games-row-add").fire("click");
  await flush();
  assert.equal(view.el.find(".result").length, 1, "the row must not vanish when the add failed");
  assert.match(view.el.querySelector(".games-status").textContent, /Could not reach the store/);
  assert.equal(State.priceWatch.games.length, 0);
});

test("a failed link add keeps the pasted URL", async () => {
  Bridge.gamePricesAddUrl = async () => null;
  const view = buildGames({ openUrl() {} });
  const link = view.el.querySelector(".games-link");
  link.value = "https://store.epicgames.com/en-US/p/hades";
  view.el.querySelector(".games-add-link").fire("click");
  await flush();
  assert.equal(link.value, "https://store.epicgames.com/en-US/p/hades");
  assert.match(view.el.querySelector(".games-status").textContent, /Could not reach the store/);
});

test("an Epic result adds its native id and appears in the watched list", async () => {
  const calls = [];
  const hit = {
    store: "epic", id: "min:2ae6edb2223c4f8c97e9839b5b6497bb", title: "Hades",
    url: "https://store.epicgames.com/en-US/p/hades", currency: "BRL",
    finalPrice: 7399, originalPrice: 7399, discountPercent: 0,
  };
  Bridge.gamePricesSearch = async () => [hit];
  Bridge.gamePricesAdd = async (store, id, country) => {
    calls.push({ store, id, country });
    return watch({ country, games: [{ ...hit, slug: "hades", previousPrice: null, checkedAt: 1, addedAt: 1, error: null }] });
  };
  const view = buildGames({ openUrl() {} });
  view.el.querySelector(".games-query").value = "hades";
  view.el.querySelector(".games-search").fire("click");
  await flush();
  view.el.querySelector(".games-row-add").fire("click");
  await flush();
  assert.deepEqual(calls, [{ store: "epic", id: hit.id, country: "" }]);
  assert.equal(view.el.find(".result").length, 0);
  assert.equal(State.priceWatch.games.length, 1);
  assert.match(view.el.querySelector(".games-list").textContent, /BRL 73\.99/);
});

test("a Steam search by name works with an empty country and keeps the store price", async () => {
  const searched = [];
  const added = [];
  const hit = {
    store: "steam", id: "1145360", title: "Hades",
    url: "https://store.steampowered.com/app/1145360/", currency: "BRL",
    finalPrice: 1849, originalPrice: 7399, discountPercent: 0,
  };
  Bridge.gamePricesSearch = async (store, text, country) => {
    searched.push({ store, text, country });
    return [hit];
  };
  Bridge.gamePricesAdd = async (store, id, country) => {
    added.push({ store, id, country });
    return watch({ country, games: [{ ...hit, slug: "", previousPrice: null, checkedAt: 1, addedAt: 1, error: null }] });
  };
  const view = buildGames({ openUrl() {} });
  view.el.querySelector(".games-store").value = "steam";
  view.el.querySelector(".games-query").value = "hades";
  view.el.querySelector(".games-search").fire("click");
  await flush();
  assert.deepEqual(searched, [{ store: "steam", text: "hades", country: "" }]);
  assert.match(view.el.querySelector(".result").textContent, /BRL 18\.49/);
  view.el.querySelector(".games-row-add").fire("click");
  await flush();
  assert.deepEqual(added, [{ store: "steam", id: "1145360", country: "" }]);
  assert.match(view.el.querySelector(".games-list").textContent, /BRL 18\.49/);
});

test("an Epic link adds the resolved native id and clears the pasted URL", async () => {
  const added = [];
  const game = {
    id: "min:2ae6edb2223c4f8c97e9839b5b6497bb", store: "epic", title: "Hades", slug: "hades",
    url: "https://store.epicgames.com/en-US/p/hades", currency: "BRL", country: "",
    finalPrice: 7399, originalPrice: 7399, discountPercent: 0, previousPrice: null,
    checkedAt: 1, addedAt: 1, error: null,
  };
  Bridge.gamePricesAddUrl = async (url, country) => {
    added.push({ url, country });
    return watch({ country, games: [game] });
  };
  const view = buildGames({ openUrl() {} });
  const link = view.el.querySelector(".games-link");
  link.value = "https://store.epicgames.com/en-US/p/hades";
  view.el.querySelector(".games-add-link").fire("click");
  await flush();
  assert.deepEqual(added, [{
    url: "https://store.epicgames.com/en-US/p/hades",
    country: "",
  }]);
  assert.equal(link.value, "");
  assert.match(view.el.querySelector(".games-list").textContent, /BRL 73\.99/);
});

test("a watched game shows the store's currency and an absolute check time", () => {
  State.priceWatch = watch({
    games: [{
      id: "1145360", store: "steam", title: "Hades", slug: "",
      url: "https://store.steampowered.com/app/1145360/", currency: "USD", country: "BR",
      finalPrice: 1999, originalPrice: 2999, discountPercent: 33, previousPrice: 2999,
      checkedAt: Date.UTC(2026, 0, 2, 15, 4), addedAt: 0, error: null,
    }],
  });
  const view = buildGames({ openUrl() {} });
  const row = view.el.querySelector(".games-row");
  assert.match(row.textContent, /Hades/);
  assert.match(row.textContent, /USD 19\.99/);
  assert.match(row.textContent, /Jan 02, 2026/);
  assert.match(row.textContent, /\d{1,2}:\d{2}\s*(?:AM|PM)?/);
});

test("the page owns no timer, no fetch and no permission shortcut", () => {
  for (const file of ["views/games.ts", "island/game-prices.ts", "core/game-prices.ts"]) {
    const text = source(file);
    assert.equal(/setInterval\s*\(|setTimeout\s*\(|fetch\s*\(/.test(text), false, `${file} has a hidden loop or request`);
  }
  const events = source("island/game-prices.ts");
  assert.match(events, /State\.paused/);
  assert.match(events, /State\.pendingApproval/);
  assert.match(events, /Focus\.hushed/);
  assert.match(events, /State\.mode\s*!==\s*"hidden"/);
});
