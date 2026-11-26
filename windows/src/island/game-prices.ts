// Rust's price events, kept out of main.ts. The state event only refreshes what
// the games view already shows. A drop stays on the overview until dismissed;
// it never borrows the note card, never replaces an approval, and never wakes a
// hidden island (so no timer, sound or quiet-hours work happens off screen).

import { IS_TAURI, onEvent } from "../core/bridge";
import type { PriceAlert, PriceWatchState } from "../core/game-prices";
import { Focus } from "../core/focus";
import type { IslandViewName } from "../core/layout";
import type { VivoEvent } from "../core/kai-vivo";
import { State } from "../core/state";

interface PriceAlertHost {
  alert(view: IslandViewName): void;
  vivo?(event: VivoEvent): void;
}

export function registerGamePriceHandlers(island: PriceAlertHost) {
  if (!IS_TAURI) return;

  void onEvent<PriceWatchState>("game-prices", (watch) => {
    if (!watch) return;
    State.priceWatch = watch;
    State.settings = {
      ...State.settings,
      gamePricesEnabled: watch.enabled,
      gamePricesInterval: watch.intervalMinutes,
      gamePricesWhatsapp: watch.whatsapp,
      gamePricesCountry: watch.country,
    };
    State.notify();
  });

  void onEvent<PriceAlert>("game-price-alert", (drop) => {
    if (!drop || !State.settings.gamePricesEnabled) return;
    if (State.paused || State.pendingApproval || State.approvalQueue.length) return;
    State.priceAlert = drop;
    State.notify();
    // Visible and not hushed: the overview can come to the front. Otherwise the
    // banner is simply waiting there when the user opens it. No approval is ever
    // pushed aside by a game price.
    if (State.mode !== "hidden" && !Focus.hushed) {
      island.alert("overview");
      island.vivo?.("reminder");
    }
  });
}
