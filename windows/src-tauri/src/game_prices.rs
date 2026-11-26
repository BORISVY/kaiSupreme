// Steam / Epic price watch — a visible opt-in, never a hidden poller.
//
// Rust owns `game-prices.json` and the four switches in settings.json. The page
// only asks for a search, adds a game it picked, and checks now. Nothing is
// fetched while the switch is off or Pause is on; when it is on, one sleeping
// task wakes on the interval the user can see and can change.
//
// No account, no key and no arbitrary URL ever reaches the network: every
// request is built here from a validated store id and a fixed store host. The
// money and the currency code always come back from the store.

use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicI64, AtomicU64, Ordering};
use std::sync::{LazyLock, OnceLock};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use reqwest::Url;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::{AppHandle, Emitter, Manager, State};

use crate::i18n::t;
use crate::net;
use crate::Shared;

const STEAM_SEARCH: &str = "https://store.steampowered.com/api/storesearch/";
const STEAM_APPDETAILS: &str = "https://store.steampowered.com/api/appdetails";
const EPIC_GRAPHQL: &str = "https://store.epicgames.com/graphql";

pub const STATE_EVENT: &str = "game-prices";
pub const ALERT_EVENT: &str = "game-price-alert";

const MIN_INTERVAL: u32 = 5;
const MAX_INTERVAL: u32 = 1440;
const MAX_GAMES: usize = 24;
const MAX_TITLE: usize = 160;
const MAX_SLUG: usize = 120;
const HTTP_TIMEOUT: Duration = Duration::from_secs(12);
/// A storefront needs a country to return a price at all: Steam's `storesearch`
/// answers with no items when `cc` is absent. BR is this fork's visible default;
/// the currency shown still comes back from the store, never from this constant.
const DEFAULT_COUNTRY: &str = "BR";

const EPIC_SEARCH_QUERY: &str = "query searchStoreQuery($country: String!, $locale: String, $keywords: String, $count: Int, $category: String, $sortBy: String, $sortDir: String) { Catalog { searchStore(country: $country, locale: $locale, keywords: $keywords, count: $count, category: $category, sortBy: $sortBy, sortDir: $sortDir) { elements { title id namespace productSlug urlSlug price(country: $country) { totalPrice { discountPrice originalPrice discount currencyCode } } } } } }";
// `catalogOffer` does not take a `country` argument: $country belongs only to
// the nested `price(country:)` field. Passing it on the offer makes Epic answer
// 400 and the Add button silently lose the game.
const EPIC_OFFER_QUERY: &str = "query getCatalogOffer($namespace: String!, $id: String!, $locale: String, $country: String!) { Catalog { catalogOffer(namespace: $namespace, id: $id, locale: $locale) { title productSlug urlSlug price(country: $country) { totalPrice { discountPrice originalPrice discount currencyCode } } } } }";
// Page slugs live under StorePageMapping.mapping, not under Catalog, and its
// `mappings` is an object (not an array) on the storefront today.
const EPIC_MAPPING_QUERY: &str = "query getMappingByPageSlug($pageSlug: String!, $sandboxId: String, $locale: String!) { StorePageMapping { mapping(pageSlug: $pageSlug, sandboxId: $sandboxId) { sandboxId productId mappings { offerId offer(locale: $locale) { id namespace } } } } }";

static APP: OnceLock<AppHandle> = OnceLock::new();
static ENABLED: AtomicBool = AtomicBool::new(false);
static PAUSED: AtomicBool = AtomicBool::new(false);
static CHECKING: AtomicBool = AtomicBool::new(false);
static INTERVAL: AtomicU64 = AtomicU64::new(30);
static GENERATION: AtomicU64 = AtomicU64::new(0);
static NEXT_CHECK: AtomicI64 = AtomicI64::new(0);
static WAKE: LazyLock<tokio::sync::Notify> = LazyLock::new(tokio::sync::Notify::new);

// ── Public shapes ─────────────────────────────────────────────────────────────

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WatchedGame {
    pub id: String,
    pub store: String,
    pub title: String,
    /// Store slug (Epic) or empty (Steam). Never a user-supplied URL.
    pub slug: String,
    /// Derived from `store` + `id` on every load, so a handwritten file cannot
    /// turn a price card into a link to another site.
    pub url: String,
    pub currency: String,
    pub country: String,
    /// Minor units (cents), as the stores return them.
    pub final_price: i64,
    pub original_price: i64,
    pub discount_percent: u32,
    /// The price before the last check; null until the first check.
    pub previous_price: Option<i64>,
    /// Unix ms, absolute. Never a relative "3 minutes ago" on the wire.
    pub checked_at: i64,
    pub added_at: i64,
    pub error: Option<String>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PriceWatchView {
    pub games: Vec<WatchedGame>,
    pub enabled: bool,
    pub interval_minutes: u32,
    pub whatsapp: bool,
    pub country: String,
    /// Unix ms of the next automatic check, 0 while the switch is off.
    pub next_check_at: i64,
    pub checking: bool,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GameSearchHit {
    pub store: String,
    pub id: String,
    pub title: String,
    pub url: String,
    pub currency: String,
    pub final_price: i64,
    pub original_price: i64,
    pub discount_percent: u32,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PriceAlert {
    pub id: String,
    pub store: String,
    pub title: String,
    pub url: String,
    pub currency: String,
    pub old_price: i64,
    pub new_price: i64,
    pub discount_percent: u32,
    /// Unix ms: shown as an absolute date and time by the island.
    pub checked_at: i64,
}

#[derive(Clone, Debug, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct PriceOptions {
    pub enabled: bool,
    pub interval_minutes: u32,
    pub whatsapp: bool,
    pub country: String,
}

#[derive(Clone, Debug, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
struct Store {
    games: Vec<WatchedGame>,
}

#[derive(Clone, Debug)]
struct Fetched {
    title: String,
    slug: String,
    currency: String,
    final_price: i64,
    original_price: i64,
    discount_percent: u32,
}

// ── Sanitizers (pure, so they are cheap to test) ──────────────────────────────

/// 5…1440 minutes. A file or a stale page can never slow the watch to a crawl
/// or turn it into a poll.
pub fn clean_interval(value: u32) -> u32 {
    value.clamp(MIN_INTERVAL, MAX_INTERVAL)
}

/// Empty means "use the visible default"; else a two-letter ISO country code.
pub fn clean_country(value: &str) -> String {
    let code = value.trim().to_ascii_uppercase();
    if code.len() == 2 && code.bytes().all(|b| b.is_ascii_alphabetic()) {
        code
    } else {
        String::new()
    }
}

/// Both storefronts require a country to return a price. The fallback is shown
/// in the view, so nothing is chosen behind the user's back.
fn query_country(value: &str) -> String {
    let country = clean_country(value);
    if country.is_empty() {
        DEFAULT_COUNTRY.to_string()
    } else {
        country
    }
}

pub fn clean_steam_id(value: &str) -> Option<String> {
    let id = value.trim();
    if (1..=12).contains(&id.len()) && id.bytes().all(|b| b.is_ascii_digit()) {
        Some(id.to_string())
    } else {
        None
    }
}

fn clean_slug(value: &str) -> Option<String> {
    let slug = value.trim().trim_matches('/');
    if (1..=MAX_SLUG).contains(&slug.len())
        && slug.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
    {
        Some(slug.to_string())
    } else {
        None
    }
}

/// Epic's native id is `namespace:offerId`, both opaque store ids.
fn clean_epic_id(value: &str) -> Option<String> {
    let id = value.trim();
    let (namespace, offer) = id.split_once(':')?;
    let valid = |part: &str| {
        (1..=MAX_SLUG).contains(&part.len())
            && part.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
    };
    if valid(namespace) && valid(offer) {
        Some(id.to_string())
    } else {
        None
    }
}

fn clean_watch_id(store: &str, id: &str) -> Option<String> {
    match store {
        "steam" => clean_steam_id(id),
        "epic" => clean_epic_id(id),
        _ => None,
    }
}

fn clamp_title(value: &str) -> String {
    let text = value.trim();
    if text.chars().count() <= MAX_TITLE {
        text.to_string()
    } else {
        text.chars().take(MAX_TITLE - 1).collect::<String>() + "…"
    }
}

fn clamp_u32(value: &Value) -> u32 {
    value
        .as_u64()
        .map(|n| n.min(u32::MAX as u64) as u32)
        .or_else(|| value.as_f64().map(|n| n.round().clamp(0.0, 100.0) as u32))
        .unwrap_or(0)
        .min(100)
}

fn text(value: &Value) -> String {
    value.as_str().unwrap_or("").trim().to_string()
}

/// Store values may be integers (Steam) or floats (Epic); both become cents.
fn minor(value: &Value) -> i64 {
    if let Some(n) = value.as_i64() {
        return n.max(0);
    }
    if let Some(n) = value.as_f64() {
        return (n.max(0.0) * 100.0).round() as i64;
    }
    if let Some(s) = value.as_str() {
        let mut cleaned = s.trim().replace('\u{a0}', "").replace(' ', "");
        if cleaned.contains(',') && cleaned.contains('.') {
            // The mixed form is an English thousands separator plus decimals.
            cleaned = cleaned.replace(',', "");
        } else if cleaned.contains(',') {
            // A lone comma is the decimal separator in the store's locale.
            cleaned = cleaned.replace(',', ".");
        }
        if let Ok(n) = cleaned.parse::<f64>() {
            return (n.max(0.0) * 100.0).round() as i64;
        }
    }
    0
}

fn game_url(store: &str, id: &str, slug: &str) -> String {
    match store {
        "steam" => {
            let Some(id) = clean_steam_id(id) else { return String::new() };
            format!("https://store.steampowered.com/app/{id}/")
        }
        "epic" => {
            // Epic's native id is `namespace:offerId`; only the offer half can
            // stand in for a page slug, and neither may bypass clean_slug.
            let page = if slug.is_empty() {
                id.split_once(':').map(|(_, offer)| offer).unwrap_or(id)
            } else {
                slug
            };
            let Some(page) = clean_slug(page) else { return String::new() };
            format!("https://store.epicgames.com/en-US/p/{page}")
        }
        _ => String::new(),
    }
}

/// Only the two storefronts, over https, and only an app id or a page slug.
/// A pasted `http://`, an IP or another host is refused before any request.
fn parse_store_url(raw: &str) -> Option<(String, String, String)> {
    let url = Url::parse(raw.trim()).ok()?;
    if url.scheme() != "https" {
        return None;
    }
    let host = url.host_str()?.to_ascii_lowercase();
    let segments: Vec<String> = url
        .path_segments()?
        .filter(|part| !part.is_empty())
        .map(|part| part.to_string())
        .collect();
    match host.as_str() {
        "store.steampowered.com" | "www.steampowered.com" => {
            if segments.first().map(String::as_str) != Some("app") {
                return None;
            }
            let id = clean_steam_id(segments.get(1)?.as_str())?;
            Some(("steam".into(), id, String::new()))
        }
        "store.epicgames.com" | "www.epicgames.com" => {
            let at = segments.iter().position(|s| s == "p")?;
            let slug = clean_slug(segments.get(at + 1)?.as_str())?;
            Some(("epic".into(), String::new(), slug))
        }
        _ => None,
    }
}

fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis()
        .min(i64::MAX as u128) as i64
}

// ── Local store ───────────────────────────────────────────────────────────────

fn path() -> PathBuf {
    crate::settings::config_dir().join("game-prices.json")
}

fn clean_store(mut store: Store) -> Store {
    let mut seen = std::collections::HashSet::new();
    store.games.retain(|game| {
        let native = clean_watch_id(&game.store, &game.id);
        if native.is_none() || !seen.insert(format!("{}:{}", game.store, game.id)) {
            return false;
        }
        !game.store.is_empty()
    });
    for game in &mut store.games {
        game.id = clean_watch_id(&game.store, &game.id).unwrap_or_default();
        game.store = if game.store == "epic" { "epic" } else { "steam" }.to_string();
        game.slug = clean_slug(&game.slug).unwrap_or_default();
        game.url = game_url(&game.store, &game.id, &game.slug);
        game.title = clamp_title(&game.title);
        game.currency = game.currency.trim().to_ascii_uppercase().chars().take(8).collect();
        game.country = clean_country(&game.country);
        game.final_price = game.final_price.clamp(0, 100_000_000);
        game.original_price = game.original_price.clamp(0, 100_000_000);
        game.discount_percent = game.discount_percent.min(100);
        game.checked_at = game.checked_at.max(0);
        game.added_at = game.added_at.max(0);
        game.error = game.error.as_deref().map(clamp_title).filter(|s| !s.is_empty());
    }
    store.games.truncate(MAX_GAMES);
    store
}

fn load_store() -> Store {
    let bytes = std::fs::read(path()).unwrap_or_default();
    serde_json::from_slice::<Store>(&bytes)
        .map(clean_store)
        .unwrap_or_default()
}

fn save_store(store: &Store) {
    let file = path();
    let Some(dir) = file.parent() else { return };
    let json = match serde_json::to_vec_pretty(store) {
        Ok(json) => json,
        Err(err) => {
            crate::log::line(format!("game prices: could not encode the watch list: {err}"));
            return;
        }
    };
    let temp = file.with_extension(format!("json.coucou-{}", std::process::id()));
    let written = crate::platform::ensure_private_dir(dir)
        .and_then(|()| std::fs::write(&temp, json))
        .and_then(|()| std::fs::rename(&temp, &file));
    if let Err(err) = written {
        let _ = std::fs::remove_file(&temp);
        crate::log::line(format!("game prices: could not save the watch list: {err}"));
    }
}

// ── HTTP, built only from validated ids ───────────────────────────────────────

fn epic_url(operation: &str, variables: Value, query: &'static str) -> Option<Url> {
    Url::parse_with_params(
        EPIC_GRAPHQL,
        &[
            ("operationName".to_string(), operation.to_string()),
            ("variables".to_string(), variables.to_string()),
            ("query".to_string(), query.to_string()),
        ],
    )
    .ok()
}

/// `storesearch` returns `items: []` without `cc`, whatever the search term.
fn steam_search_url(query: &str, country: &str) -> Option<Url> {
    Url::parse_with_params(
        STEAM_SEARCH,
        [
            ("term".to_string(), query.to_string()),
            ("l".to_string(), "english".to_string()),
            ("cc".to_string(), query_country(country).to_ascii_lowercase()),
        ],
    )
    .ok()
}

/// `price_overview` carries the money; the name lives in `basic`, not `name`.
/// `cc` is mandatory: without it Steam either omits the price or returns nothing.
fn steam_details_url(id: &str, country: &str) -> Option<Url> {
    Url::parse_with_params(
        STEAM_APPDETAILS,
        [
            ("appids".to_string(), id.to_string()),
            ("cc".to_string(), query_country(country).to_ascii_lowercase()),
            ("l".to_string(), "english".to_string()),
            ("filters".to_string(), "price_overview,basic".to_string()),
        ],
    )
    .ok()
}

/// `StorePageMapping.mapping.mappings` is an object on the storefront, with the
/// offer id and the namespace inside `offer`. Accept the older array shape too,
/// then validate both halves before they reach a request.
fn epic_mapping_ids(mapping: &Value) -> Option<String> {
    let mut namespace = text(&mapping["sandboxId"]);
    if namespace.is_empty() {
        namespace = text(&mapping["mappings"]["offer"]["namespace"]);
    }
    if namespace.is_empty() {
        namespace = text(&mapping["mappings"][0]["namespace"]);
    }
    let mut offer = text(&mapping["mappings"]["offerId"]);
    if offer.is_empty() {
        offer = text(&mapping["mappings"]["offer"]["id"]);
    }
    if offer.is_empty() {
        offer = text(&mapping["mappings"][0]["offerId"]);
    }
    if namespace.is_empty() || offer.is_empty() {
        return None;
    }
    clean_epic_id(&format!("{namespace}:{offer}"))
}

async fn json_at(url: Url) -> Option<Value> {
    let client = net::client(&url, HTTP_TIMEOUT).ok()?;
    let is_epic = url.host_str() == Some("store.epicgames.com");
    let mut request = client.get(url);
    if is_epic {
        request = request
            .header("User-Agent", "Mozilla/5.0 (KAI; store price check)")
            .header("Accept", "application/json")
            .header("Origin", "https://store.epicgames.com")
            .header("Referer", "https://store.epicgames.com/en-US/");
    }
    let response = request.send().await.ok()?;
    if !response.status().is_success() {
        return None;
    }
    let bytes = net::read_capped(response, net::MAX_BODY).await.ok()?;
    serde_json::from_slice(&bytes).ok()
}

fn epic_total(price: &Value) -> Option<(i64, i64, u32, String)> {
    let total = &price["totalPrice"];
    let currency = text(&total["currencyCode"]).to_ascii_uppercase();
    if currency.is_empty() {
        return None;
    }
    Some((
        minor(&total["discountPrice"]),
        minor(&total["originalPrice"]),
        clamp_u32(&total["discount"]),
        currency,
    ))
}

async fn fetch_steam(id: &str, country: &str) -> Option<Fetched> {
    let id = clean_steam_id(id)?;
    let url = steam_details_url(&id, country)?;
    let json = json_at(url).await?;
    let entry = json.get(id.as_str())?;
    if entry["success"].as_bool() != Some(true) {
        return None;
    }
    let data = &entry["data"];
    let overview = &data["price_overview"];
    let currency = text(&overview["currency"]).to_ascii_uppercase();
    if currency.is_empty() {
        return None;
    }
    Some(Fetched {
        title: clamp_title(&text(&data["name"])),
        slug: String::new(),
        currency,
        final_price: minor(&overview["final"]),
        original_price: minor(&overview["initial"]),
        discount_percent: clamp_u32(&overview["discount_percent"]),
    })
}

async fn fetch_epic(native_id: &str, country: &str, slug_hint: &str) -> Option<Fetched> {
    let native_id = clean_epic_id(native_id)?;
    let (namespace, offer_id) = native_id.split_once(':')?;
    // Epic refuses an empty country; the fallback is the same visible default
    // Steam uses. The currency shown comes back with the price from the store.
    let country = query_country(country);
    let variables = json!({
        "namespace": namespace,
        "id": offer_id,
        "locale": "en-US",
        "country": country,
    });
    let url = epic_url("getCatalogOffer", variables, EPIC_OFFER_QUERY)?;
    let json = json_at(url).await?;
    let offer = &json["data"]["Catalog"]["catalogOffer"];
    if !offer.is_object() {
        return None;
    }
    let (final_price, original_price, discount_percent, currency) = epic_total(&offer["price"])?;
    let slug = clean_slug(&text(&offer["productSlug"]))
        .or_else(|| clean_slug(&text(&offer["urlSlug"])))
        .or_else(|| clean_slug(slug_hint))
        .unwrap_or_else(|| clean_slug(offer_id).unwrap_or_default());
    Some(Fetched {
        title: clamp_title(&text(&offer["title"])),
        slug,
        currency,
        final_price,
        original_price,
        discount_percent,
    })
}

async fn fetch(store: &str, native_id: &str, country: &str, slug_hint: &str) -> Option<Fetched> {
    match store {
        "steam" => fetch_steam(native_id, country).await,
        "epic" => fetch_epic(native_id, country, slug_hint).await,
        _ => None,
    }
}

// ── The sleeping task ─────────────────────────────────────────────────────────

pub fn start(app: AppHandle, enabled: bool, interval: u32) {
    let _ = APP.set(app.clone());
    set_enabled(&app, enabled, interval);
}

pub fn shutdown() {
    ENABLED.store(false, Ordering::Relaxed);
    NEXT_CHECK.store(0, Ordering::Relaxed);
    GENERATION.fetch_add(1, Ordering::Relaxed);
    WAKE.notify_waiters();
}

pub fn set_paused(paused: bool) {
    PAUSED.store(paused, Ordering::Relaxed);
    WAKE.notify_waiters();
}

fn set_enabled(app: &AppHandle, enabled: bool, interval: u32) {
    let interval = clean_interval(interval);
    INTERVAL.store(interval as u64, Ordering::Relaxed);
    ENABLED.store(enabled, Ordering::Relaxed);
    GENERATION.fetch_add(1, Ordering::Relaxed);
    if !enabled {
        NEXT_CHECK.store(0, Ordering::Relaxed);
        WAKE.notify_waiters();
        return;
    }
    let generation = GENERATION.load(Ordering::Relaxed);
    NEXT_CHECK.store(
        now_ms() + interval as i64 * 60_000,
        Ordering::Relaxed,
    );
    WAKE.notify_waiters();
    let app = app.clone();
    // The switch is a synchronous Tauri command, so it may run off Tokio's
    // runtime. Tauri's own runtime owns the sleepers in every context.
    tauri::async_runtime::spawn(async move {
        loop {
            let seconds = INTERVAL.load(Ordering::Relaxed) * 60;
            NEXT_CHECK.store(now_ms() + seconds as i64 * 1000, Ordering::Relaxed);
            tokio::select! {
                _ = tokio::time::sleep(Duration::from_secs(seconds)) => {}
                _ = WAKE.notified() => {}
            }
            if GENERATION.load(Ordering::Relaxed) != generation || !ENABLED.load(Ordering::Relaxed) {
                break;
            }
            if PAUSED.load(Ordering::Relaxed) {
                continue;
            }
            check_all(&app).await;
        }
    });
}

// ── Commands ──────────────────────────────────────────────────────────────────

fn view_from(settings: &crate::settings::Settings) -> PriceWatchView {
    PriceWatchView {
        games: load_store().games,
        enabled: settings.game_prices_enabled,
        interval_minutes: clean_interval(settings.game_prices_interval),
        whatsapp: settings.game_prices_whatsapp,
        // Show the country actually sent to the stores, so leaving the field
        // blank never hides which region produced the price.
        country: query_country(&settings.game_prices_country),
        next_check_at: if settings.game_prices_enabled {
            NEXT_CHECK.load(Ordering::Relaxed)
        } else {
            0
        },
        checking: CHECKING.load(Ordering::Relaxed),
    }
}

fn view_for_app(app: &AppHandle) -> PriceWatchView {
    let settings = app
        .try_state::<Shared>()
        .map(|shared| shared.settings.lock().unwrap_or_else(std::sync::PoisonError::into_inner).clone())
        .unwrap_or_default();
    view_from(&settings)
}

#[tauri::command]
pub fn game_prices_state(shared: State<Shared>) -> PriceWatchView {
    let settings = shared.settings.lock().unwrap_or_else(std::sync::PoisonError::into_inner).clone();
    view_from(&settings)
}

/// One store search. No account, just the storefront's own public endpoint.
#[tauri::command]
pub async fn game_prices_search(store: String, query: String, country: String) -> Option<Vec<GameSearchHit>> {
    let query = query.trim();
    if query.is_empty() || query.chars().count() > 80 {
        return None;
    }
    let country = clean_country(&country);
    match store.as_str() {
        "steam" => {
            let url = steam_search_url(query, &country)?;
            let json = json_at(url).await?;
            let items = json.get("items")?.as_array()?;
            let mut hits = Vec::new();
            for item in items.iter().take(12) {
                let Some(id) = item["id"].as_u64().and_then(|n| clean_steam_id(&n.to_string())) else {
                    continue;
                };
                let title = clamp_title(&text(&item["name"]));
                if title.is_empty() {
                    continue;
                }
                let price = &item["price"];
                let currency = text(&price["currency"]).to_ascii_uppercase();
                hits.push(GameSearchHit {
                    id: id.clone(),
                    store: "steam".into(),
                    url: game_url("steam", &id, ""),
                    title,
                    currency,
                    final_price: minor(&price["final"]),
                    original_price: minor(&price["initial"]),
                    discount_percent: 0,
                });
            }
            Some(hits)
        }
        "epic" => {
            // Epic refuses an empty country. This is a query parameter only;
            // the currency shown to the user still comes back from the store.
            let country = query_country(&country);
            let variables = json!({
                "country": country,
                "locale": "en-US",
                "keywords": query,
                "count": 12,
                "category": "games/edition/base",
                "sortBy": "relevancy",
                "sortDir": "DESC",
            });
            let url = epic_url("searchStoreQuery", variables, EPIC_SEARCH_QUERY)?;
            let json = json_at(url).await?;
            let elements = json["data"]["Catalog"]["searchStore"]["elements"].as_array()?;
            let mut hits = Vec::new();
            for item in elements.iter().take(12) {
                let namespace = text(&item["namespace"]);
                let offer = text(&item["id"]);
                let native = format!("{namespace}:{offer}");
                let Some(native) = clean_epic_id(&native) else { continue };
                let title = clamp_title(&text(&item["title"]));
                if title.is_empty() {
                    continue;
                }
                let slug = clean_slug(&text(&item["productSlug"]))
                    .or_else(|| clean_slug(&text(&item["urlSlug"])))
                    .unwrap_or_else(|| clean_slug(&offer).unwrap_or_default());
                let (final_price, original_price, discount_percent, currency) =
                    match epic_total(&item["price"]) {
                        Some(price) => price,
                        None => (0, 0, 0, String::new()),
                    };
                hits.push(GameSearchHit {
                    store: "epic".into(),
                    url: game_url("epic", &native, &slug),
                    id: native,
                    title,
                    currency,
                    final_price,
                    original_price,
                    discount_percent,
                });
            }
            Some(hits)
        }
        _ => None,
    }
}

async fn add_native(store: &str, native_id: &str, country: &str, slug_hint: &str) -> Option<PriceWatchView> {
    let native_id = clean_watch_id(store, native_id)?;
    let store = if store == "epic" { "epic" } else { "steam" };
    let country = query_country(country);
    let fetched = fetch(store, &native_id, &country, slug_hint).await?;
    let mut store_data = load_store();
    let key = format!("{store}:{native_id}");
    if store_data.games.iter().any(|game| format!("{}:{}", game.store, game.id) == key) {
        return Some(view_from_settings(&store_data));
    }
    let now = now_ms();
    // The view returned to the page must already carry the derived link; the
    // saved copy is cleaned again below, but nobody should see an empty Open.
    let url = game_url(store, &native_id, &fetched.slug);
    let game = WatchedGame {
        id: native_id,
        store: store.to_string(),
        title: if fetched.title.is_empty() {
            t("Game")
        } else {
            fetched.title
        },
        slug: fetched.slug,
        url,
        currency: fetched.currency,
        country,
        final_price: fetched.final_price,
        original_price: fetched.original_price,
        discount_percent: fetched.discount_percent,
        // Remember the first price: the next check can then notice a real drop.
        previous_price: Some(fetched.final_price),
        checked_at: now,
        added_at: now,
        error: None,
    };
    store_data.games.push(game);
    let view = view_from_settings(&store_data);
    save_store(&clean_store(store_data));
    Some(view)
}

fn view_from_settings(store: &Store) -> PriceWatchView {
    let settings = APP
        .get()
        .and_then(|app| app.try_state::<Shared>())
        .map(|shared| shared.settings.lock().unwrap_or_else(std::sync::PoisonError::into_inner).clone())
        .unwrap_or_default();
    let settings_for_view = crate::settings::Settings {
        game_prices_enabled: settings.game_prices_enabled,
        game_prices_interval: settings.game_prices_interval,
        game_prices_whatsapp: settings.game_prices_whatsapp,
        game_prices_country: settings.game_prices_country.clone(),
        ..settings
    };
    let mut view = view_from(&settings_for_view);
    view.games = store.games.clone();
    view
}

/// Add a game the user picked in the search results. The title from the page is
/// deliberately ignored: Rust fetches it again from the store.
#[tauri::command]
pub async fn game_prices_add(store: String, id: String, country: String) -> Option<PriceWatchView> {
    add_native(&store, &id, &country, "").await
}

/// Paste a store page URL. Only the two storefronts, https, one id each.
#[tauri::command]
pub async fn game_prices_add_url(url: String, country: String) -> Option<PriceWatchView> {
    let (store, native, slug) = parse_store_url(&url)?;
    if store == "steam" {
        return add_native(&store, &native, &country, &slug).await;
    }
    // Epic URLs carry a slug; resolve it to the offer id on the storefront.
    let variables = json!({ "pageSlug": slug, "sandboxId": null, "locale": "en-US" });
    let mapping_url = epic_url("getMappingByPageSlug", variables, EPIC_MAPPING_QUERY)?;
    let json = json_at(mapping_url).await?;
    let mapping = &json["data"]["StorePageMapping"]["mapping"];
    let native = epic_mapping_ids(mapping)?;
    add_native("epic", &native, &country, &slug).await
}

#[tauri::command]
pub fn game_prices_remove(id: String, shared: State<Shared>) -> PriceWatchView {
    let mut store = load_store();
    store.games.retain(|game| game.id != id.trim());
    save_store(&store);
    let settings = shared.settings.lock().unwrap_or_else(std::sync::PoisonError::into_inner).clone();
    view_from(&settings)
}

/// The four visible switches. Saved here, never through a generic page write.
#[tauri::command]
pub fn game_prices_set_options(
    app: AppHandle,
    shared: State<Shared>,
    options: PriceOptions,
) -> PriceWatchView {
    let interval = clean_interval(options.interval_minutes);
    let country = clean_country(&options.country);
    let settings = {
        let mut current = shared.settings.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        current.game_prices_enabled = options.enabled;
        current.game_prices_interval = interval;
        current.game_prices_whatsapp = options.whatsapp;
        current.game_prices_country = country.clone();
        current.clone()
    };
    if let Err(err) = crate::settings::save(&settings) {
        crate::log::line(format!("game prices: could not save settings: {err}"));
    }
    let _ = app.emit("settings-changed", settings);
    set_enabled(&app, options.enabled, interval);
    view_for_app(&app)
}

#[tauri::command]
pub async fn game_prices_check_now(app: AppHandle) -> PriceWatchView {
    check_all(&app).await;
    view_for_app(&app)
}

// ── Checking and alerting ─────────────────────────────────────────────────────

fn money(minor: i64, currency: &str) -> String {
    format!("{} {:.2}", currency, minor as f64 / 100.0)
}

async fn alert(app: &AppHandle, game: &WatchedGame, old_price: i64, checked_at: i64) {
    let alert = PriceAlert {
        id: game.id.clone(),
        store: game.store.clone(),
        title: game.title.clone(),
        url: game.url.clone(),
        currency: game.currency.clone(),
        old_price,
        new_price: game.final_price,
        discount_percent: game.discount_percent,
        checked_at,
    };
    let _ = app.emit_to(crate::island::WINDOW_LABEL, ALERT_EVENT, &alert);

    // The separate WhatsApp switch is not enough on its own: WhatsApp itself
    // must be on, its pill active, notices enabled and Pause off. This note
    // never turns AUTO on and never answers anybody.
    let wants_whatsapp = app
        .try_state::<Shared>()
        .is_some_and(|shared| shared.settings.lock().unwrap_or_else(std::sync::PoisonError::into_inner).game_prices_whatsapp);
    if wants_whatsapp {
        let text = format!(
            "🎮 {} — {} → {}",
            game.title,
            money(old_price, &game.currency),
            money(game.final_price, &game.currency),
        );
        crate::whatsapp::send_price_note(&text).await;
    }
}

async fn check_all(app: &AppHandle) {
    if CHECKING.load(Ordering::Relaxed)
        || CHECKING.compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst).is_err()
    {
        return;
    }
    let settings = app
        .try_state::<Shared>()
        .map(|shared| shared.settings.lock().unwrap_or_else(std::sync::PoisonError::into_inner).clone())
        .unwrap_or_default();
    let country = query_country(&settings.game_prices_country);
    let mut store = load_store();
    for game in store.games.iter_mut() {
        let Some(fetched) = fetch(&game.store, &game.id, &country, &game.slug).await else {
            game.error = Some("Could not reach the store".into());
            continue;
        };
        let old = game.final_price;
        let checked_at = now_ms();
        game.previous_price = Some(old);
        game.title = if fetched.title.is_empty() { game.title.clone() } else { fetched.title };
        game.slug = fetched.slug;
        game.url = game_url(&game.store, &game.id, &game.slug);
        game.currency = fetched.currency;
        game.country = country.clone();
        game.final_price = fetched.final_price;
        game.original_price = fetched.original_price;
        game.discount_percent = fetched.discount_percent;
        game.checked_at = checked_at;
        game.error = None;
        // Only a real drop alerts: a larger discount on an unchanged price is
        // not something to wake KAI or send to WhatsApp about.
        if old > 0 && game.final_price > 0 && game.final_price < old {
            alert(app, game, old, checked_at).await;
        }
    }
    save_store(&clean_store(store));
    CHECKING.store(false, Ordering::SeqCst);
    let _ = app.emit_to(crate::island::WINDOW_LABEL, STATE_EVENT, view_for_app(app));
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_interval_and_country_are_closed_sets() {
        assert_eq!(clean_interval(0), MIN_INTERVAL);
        assert_eq!(clean_interval(30), 30);
        assert_eq!(clean_interval(9999), MAX_INTERVAL);
        assert_eq!(clean_country(" br "), "BR");
        assert_eq!(clean_country("United States"), "");
        assert_eq!(clean_country("b1"), "");
    }

    #[test]
    fn ids_are_validated_before_they_reach_a_url() {
        assert_eq!(clean_steam_id("1145360"), Some("1145360".into()));
        assert_eq!(clean_steam_id("../admin"), None);
        assert_eq!(clean_steam_id(""), None);
        let epic = "a1b2-c3d4:offer-123";
        assert_eq!(clean_epic_id(epic), Some(epic.into()));
        assert_eq!(clean_epic_id("missing-colon"), None);
        assert_eq!(clean_epic_id("ns:../evil"), None);
    }

    #[test]
    fn only_two_https_storefronts_are_accepted() {
        let steam = parse_store_url("https://store.steampowered.com/app/1145360/Hades/").unwrap();
        assert_eq!(steam.0, "steam");
        assert_eq!(steam.1, "1145360");
        let epic = parse_store_url("https://store.epicgames.com/en-US/p/hades").unwrap();
        assert_eq!(epic.0, "epic");
        assert_eq!(epic.1, "");
        assert_eq!(epic.2, "hades");
        for bad in [
            "http://store.steampowered.com/app/1145360/",
            "https://evil.example/app/1145360",
            "https://store.epicgames.com/p/../admin",
            "https://store.steampowered.com/news/1145360",
        ] {
            assert!(parse_store_url(bad).is_none(), "accepted {bad}");
        }
    }

    #[test]
    fn links_are_derived_from_validated_ids() {
        assert_eq!(
            game_url("steam", "1145360", "junk.example"),
            "https://store.steampowered.com/app/1145360/"
        );
        assert_eq!(
            game_url("epic", "ns:offer", "hades"),
            "https://store.epicgames.com/en-US/p/hades"
        );
        assert_eq!(game_url("epic", "ns:offer", ""), "https://store.epicgames.com/en-US/p/offer");
        assert_eq!(game_url("epic", "ns:offer", "{\"evil\":1}"), "");
        assert_eq!(game_url("other", "x", "y"), "");
    }

    #[test]
    fn both_stores_always_get_a_country_for_a_search_or_a_price() {
        assert_eq!(query_country(""), DEFAULT_COUNTRY);
        assert_eq!(query_country(" us "), "US");
        let search = steam_search_url("hades", "").unwrap();
        let pairs: Vec<(String, String)> = search.query_pairs().into_owned().collect();
        assert!(pairs.iter().any(|(key, value)| key == "cc" && value == "br"), "{pairs:?}");
        assert!(pairs.iter().any(|(key, value)| key == "term" && value == "hades"));

        // Adding by link or by search uses the same visible default country and
        // asks Steam for the real name slice, which used to be empty.
        let details = steam_details_url("1145360", "").unwrap();
        let pairs: Vec<(String, String)> = details.query_pairs().into_owned().collect();
        assert!(pairs.iter().any(|(key, value)| key == "cc" && value == "br"), "{pairs:?}");
        assert!(pairs.iter().any(|(key, value)| key == "filters" && value == "price_overview,basic"));
    }

    #[test]
    fn the_store_response_supplies_the_currency_not_the_country_field() {
        let br = epic_total(&json!({
            "totalPrice": { "discountPrice": 7399, "originalPrice": 7399, "discount": 0, "currencyCode": "BRL" }
        })).unwrap();
        assert_eq!(br, (7399, 7399, 0, "BRL".to_string()));
        let us = epic_total(&json!({
            "totalPrice": { "discountPrice": 2499, "originalPrice": 2499, "discount": 0, "currencyCode": "USD" }
        })).unwrap();
        assert_eq!(us, (2499, 2499, 0, "USD".to_string()));
    }

    #[test]
    fn an_epic_page_mapping_is_an_object_with_an_offer_inside() {
        let mapping = json!({
            "sandboxId": "min",
            "productId": "prod-min",
            "mappings": {
                "offerId": "2ae6edb2223c4f8c97e9839b5b6497bb",
                "offer": { "id": "2ae6edb2223c4f8c97e9839b5b6497bb", "namespace": "min" }
            }
        });
        assert_eq!(
            epic_mapping_ids(&mapping).as_deref(),
            Some("min:2ae6edb2223c4f8c97e9839b5b6497bb")
        );
        let bad = json!({ "mappings": { "offerId": "../evil" } });
        assert_eq!(epic_mapping_ids(&bad), None);
    }

    #[test]
    fn the_epic_queries_use_the_fields_the_storefront_exposes() {
        assert!(EPIC_OFFER_QUERY.contains("catalogOffer(namespace: $namespace, id: $id, locale: $locale)"));
        assert!(EPIC_MAPPING_QUERY.contains("StorePageMapping { mapping(pageSlug: $pageSlug, sandboxId: $sandboxId)"));
    }

    #[test]
    fn both_stores_prices_become_cents() {
        assert_eq!(minor(&json!(1999)), 1999);
        assert_eq!(minor(&json!(19.99)), 1999);
        assert_eq!(minor(&json!("19,99")), 1999);
        assert_eq!(minor(&json!("1,234.56")), 123456);
        assert_eq!(minor(&json!(-5)), 0);
        assert_eq!(clamp_u32(&json!(125)), 100);
    }

    #[test]
    fn a_handwritten_watch_file_cannot_smuggle_a_link_or_a_huge_list() {
        let raw = format!(
            r#"{{"games":[{}]}}"#,
            (0..MAX_GAMES + 5)
                .map(|n| format!(
                    r#"{{"id":"114536{n}","store":"steam","title":"Game","slug":"evil.example","url":"https://evil.example","currency":"usd","country":"br","finalPrice":999999999,"originalPrice":0,"discountPercent":900,"checkedAt":-1,"addedAt":0}}"#
                ))
                .collect::<Vec<_>>()
                .join(",")
        );
        let store: Store = serde_json::from_str(&raw).unwrap();
        let store = clean_store(store);
        assert_eq!(store.games.len(), MAX_GAMES);
        let game = &store.games[0];
        assert_eq!(game.url, "https://store.steampowered.com/app/1145360/");
        assert_eq!(game.currency, "USD");
        assert_eq!(game.country, "BR");
        assert_eq!(game.discount_percent, 100);
        assert_eq!(game.checked_at, 0);
    }
}
