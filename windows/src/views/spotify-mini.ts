// The compact Spotify strip: transport, volume and times beside KAI's face
// while the island is small. A new view with its own .sp-mini classes — the
// shipped card and pill (.np-*) keep their look, and the character canvas is
// never drawn into. Actions are the very same Bridge calls the card uses.

import { clear, h, svg } from "./dom";
import { ICONS } from "./icons";
import { Bridge } from "../core/bridge";
import { State } from "../core/state";
import { Spotify, formatTime, spotifyPosition, volumeLevel } from "../core/spotify";
import { NowPlayingBar, setVolume, togglePlay } from "./spotify";
import { t } from "../i18n/i18n";

export interface CompactSpotifyHost {
  el: HTMLElement;
  /** True only while the strip is on screen (the island hides the clock then). */
  readonly visible: boolean;
  sync(): void;
  dispose(): void;
}

/** One small round button, with the same stop-propagation as the pill's buttons. */
function stripButton(icon: string, size: number, action: () => void): { el: HTMLElement; setIcon: (next: string) => void } {
  const el = h("button", { class: "sp-mini-btn" });
  const setIcon = (next: string) => {
    clear(el);
    el.append(svg(next, size));
  };
  setIcon(icon);
  el.addEventListener("click", (e) => {
    e.stopPropagation();
    action();
  });
  return { el, setIcon };
}

export function buildCompactSpotify(): CompactSpotifyHost {
  const prev = stripButton(ICONS.backward, 10, () => void Bridge.spotifyControl("previous"));
  const play = stripButton(ICONS.play, 10, togglePlay);
  const next = stripButton(ICONS.forward, 10, () => void Bridge.spotifyControl("next"));
  play.el.classList.add("sp-mini-play");

  const elapsed = h("span", { class: "sp-mini-elapsed" });
  const total = h("span", { class: "sp-mini-total" });
  const time = h("span", { class: "sp-mini-time" }, elapsed, h("span", { class: "sp-mini-sep", text: "/" }), total);

  const volIcon = h("span", { class: "sp-mini-vol-icon" });
  const volume = new NowPlayingBar((f) => setVolume(f * 100), (f) => setVolume(f * 100));
  const vol = h("div", { class: "sp-mini-volume" }, volIcon, volume.el);

  const el = h("div", { class: "sp-mini" }, prev.el, play.el, next.el, time, vol);
  let onScreen = false;
  let timer: number | null = null;
  let iconPlaying: boolean | null = null;
  let iconLevel = -1;

  function paintTime() {
    const s = Spotify.state;
    const d = s.track?.duration ?? 0;
    elapsed.textContent = formatTime(spotifyPosition(s, Date.now()));
    total.textContent = d > 0 ? formatTime(d) : "";
  }

  function stopClock() {
    if (timer != null) {
      window.clearInterval(timer);
      timer = null;
    }
  }

  return {
    el,
    get visible() {
      return onScreen;
    },

    sync() {
      const s = Spotify.state;
      const show = State.mode === "compact" && State.spotifyPlaying && s.track != null;
      if (show !== onScreen) {
        onScreen = show;
        el.classList.toggle("on", show);
        el.style.pointerEvents = show ? "auto" : "none";
        if (show) {
          paintTime();
          if (timer == null) timer = window.setInterval(paintTime, 500);
        } else {
          stopClock();
        }
      }
      if (!show) return;

      if (iconPlaying !== s.playing) {
        iconPlaying = s.playing;
        play.setIcon(s.playing ? ICONS.pause : ICONS.play);
      }
      prev.el.title = t("Previous");
      play.el.title = s.playing ? t("Pause") : t("Play");
      next.el.title = t("Next");

      const level = volumeLevel(s.volume);
      if (level !== iconLevel) {
        iconLevel = level;
        clear(volIcon);
        volIcon.append(svg([ICONS.volume0, ICONS.volume1, ICONS.volume2, ICONS.volume3][level], 10, { stroke: 2.2 }));
      }
      volume.set(s.volume / 100);
      vol.title = t("Volume {0}%", { 0: s.volume });
    },

    dispose: stopClock,
  };
}
