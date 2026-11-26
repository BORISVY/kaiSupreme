// Steam / Epic price watch — the page's half of the contract.
//
// Rust owns the requests, the watch list and settings.json. This module only
// holds the shapes it sends back and the pure helpers the island needs: money,
// an absolute timestamp, and a URL check that tells the user which store they
// pasted before anything is sent. No timer and no network call lives here.

export type StoreId = "steam" | "epic";

export interface GameSearchHit {
  store: string;
  id: string;
  title: string;
  url: string;
  currency: string;
  finalPrice: number;
  originalPrice: number;
  discountPercent: number;
}

export interface WatchedGame {
  id: string;
  store: string;
  title: string;
  slug: string;
  /** Derived from the store and id by Rust, never taken from the page. */
  url: string;
  currency: string;
  country: string;
  /** Minor units (cents), exactly as the stores returned them. */
  finalPrice: number;
  originalPrice: number;
  discountPercent: number;
  previousPrice: number | null;
  /** Unix ms, absolute. */
  checkedAt: number;
  addedAt: number;
  error: string | null;
}

export interface PriceWatchState {
  games: WatchedGame[];
  enabled: boolean;
  intervalMinutes: number;
  whatsapp: boolean;
  country: string;
  /** Unix ms of the next automatic check, 0 while the switch is off. */
  nextCheckAt: number;
  checking: boolean;
}

export interface PriceAlert {
  id: string;
  store: string;
  title: string;
  url: string;
  currency: string;
  oldPrice: number;
  newPrice: number;
  discountPercent: number;
  /** Unix ms, shown as an absolute date and time. */
  checkedAt: number;
}

export interface PriceOptions {
  enabled: boolean;
  intervalMinutes: number;
  whatsapp: boolean;
  country: string;
}

/** Cents from the store + its own currency code: no guessing a symbol or rate. */
export function money(minor: number, currency: string): string {
  const code = currency.trim().toUpperCase();
  const value = Math.max(0, Math.floor(Number.isFinite(minor) ? minor : 0)) / 100;
  return `${code || "—"} ${value.toFixed(2)}`;
}

/**
 * A timestamp is always absolute: year, month, day, hour and minute. Tests can
 * pass UTC; the island uses the user's own locale and time zone.
 */
export function absoluteStamp(ms: number, locale?: string, timeZone?: string): string {
  const date = new Date(ms);
  if (!Number.isFinite(date.getTime())) return "";
  try {
    return new Intl.DateTimeFormat(locale || undefined, {
      year: "numeric", month: "short", day: "2-digit", hour: "2-digit", minute: "2-digit",
      ...(timeZone ? { timeZone } : {}),
    }).format(date);
  } catch {
    return date.toISOString();
  }
}

/** A real drop, not the first price and not a change of formatting. */
export function isPriceDrop(previous: number | null, current: number): boolean {
  return previous != null && previous > 0 && current > 0 && current < previous;
}

/** Two-letter ISO country, or empty to let the store choose. */
export function cleanCountry(value: string): string {
  const code = value.trim().toUpperCase();
  return /^[A-Z]{2}$/.test(code) ? code : "";
}

/** The same closed interval as Rust: no five-second poll, no day-long gap. */
export function cleanInterval(value: number): number {
  if (!Number.isFinite(value)) return 30;
  return Math.min(1440, Math.max(5, Math.round(value)));
}

/** Only for the label under the URL field: Rust does the real validation. */
export function detectStoreUrl(raw: string): StoreId | null {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "https:") return null;
  const host = url.hostname.toLowerCase();
  const parts = url.pathname.split("/").filter(Boolean);
  if (host === "store.steampowered.com" || host === "www.steampowered.com") {
    return parts[0] === "app" && /^\d{1,12}$/.test(parts[1] ?? "") ? "steam" : null;
  }
  if (host === "store.epicgames.com" || host === "www.epicgames.com") {
    const at = parts.indexOf("p");
    return at >= 0 && /^[\w-]{1,120}$/.test(parts[at + 1] ?? "") ? "epic" : null;
  }
  return null;
}
