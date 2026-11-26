// Telegram, through the official Bot API. KAI polls for new messages and,
// when Telegram Mode is on, answers as KAI in Brazilian Portuguese.
//
// No third-party gateway is involved. Nothing received is written to disk; only
// the replies the user chose to keep go to telegram-replies.json.

pub mod api;
pub mod auto_reply;
pub mod model;
pub mod prefs;

use std::collections::{HashMap, HashSet};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{LazyLock, Mutex, OnceLock};
use std::time::Duration;

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, WebviewWindow};

use model::{Chat, ChatView};
use prefs::Prefs;

pub const PILL_ID: &str = "integration_telegram";
pub const TOKEN_KEY: &str = "telegram-bot-token";
const ISLAND_EVENT: &str = "telegram";
const PILL_EVENT: &str = "telegram-pill";
const SETTINGS_EVENT: &str = "telegram-settings";
const KEEP: usize = 20;
const SEND_GAP_MS: i64 = 1100;

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct IslandView {
    pub on: bool,
    pub connected: bool,
    pub bot_name: String,
    pub chats: Vec<ChatView>,
    pub unread: u32,
    pub auto_reply: bool,
    pub sending: bool,
    pub error: Option<String>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SettingsView {
    pub prefs: Prefs,
    pub has_token: bool,
    pub bot_name: String,
    pub pill_active: bool,
    pub error: Option<String>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PillEvent {
    pub name: String,
    pub unread: u32,
    pub quiet: bool,
}

#[derive(Clone, Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReplyRecord {
    pub chat: String,
    pub text: String,
    pub at: i64,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TestResult {
    pub ok: bool,
    pub message: String,
}

struct Ctl {
    prefs: Prefs,
    pill_active: bool,
    has_token: bool,
    generation: u64,
    chats: HashMap<String, Chat>,
    /// The last `update_id` already handled. Zero means "prime first".
    offset: i64,
    bot_username: String,
    bot_name: String,
    error: Option<String>,
    sending: bool,
    last_sent: i64,
    introduced: HashSet<String>,
}

impl Default for Ctl {
    fn default() -> Self {
        Ctl {
            prefs: Prefs::default(),
            pill_active: false,
            has_token: false,
            generation: 0,
            chats: HashMap::new(),
            offset: 0,
            bot_username: String::new(),
            bot_name: String::new(),
            error: None,
            sending: false,
            last_sent: 0,
            introduced: HashSet::new(),
        }
    }
}

impl Ctl {
    fn should_run(&self) -> bool {
        self.prefs.enabled && self.pill_active && self.has_token
    }

    fn island_view(&self) -> IslandView {
        let (unread, chats) = model::sorted(&self.chats).into_iter().fold(
            (0u32, Vec::new()),
            |(mut n, mut list), c| {
                n += c.unread;
                list.push(c);
                (n, list)
            },
        );
        IslandView {
            on: self.prefs.enabled && self.pill_active,
            connected: self.should_run() && self.error.is_none() && !self.bot_name.is_empty(),
            bot_name: self.bot_name.clone(),
            chats,
            unread,
            auto_reply: self.prefs.auto_reply,
            sending: self.sending,
            error: self.error.clone(),
        }
    }

    fn settings_view(&self) -> SettingsView {
        SettingsView {
            prefs: self.prefs.clone(),
            has_token: self.has_token,
            bot_name: self.bot_name.clone(),
            pill_active: self.pill_active,
            error: self.error.clone(),
        }
    }
}

static CTL: LazyLock<Mutex<Ctl>> = LazyLock::new(|| Mutex::new(Ctl::default()));
static APP: OnceLock<AppHandle> = OnceLock::new();
static REPLY_TASK: AtomicBool = AtomicBool::new(false);

fn ctl() -> std::sync::MutexGuard<'static, Ctl> {
    CTL.lock().unwrap_or_else(std::sync::PoisonError::into_inner)
}

fn spawn<F: std::future::Future<Output = ()> + Send + 'static>(future: F) {
    tauri::async_runtime::spawn(future);
}

fn now_ms() -> i64 {
    crate::platform::now_ms()
}

// ── Telling the pages ─────────────────────────────────────────────────────────

fn changed() {
    let Some(app) = APP.get() else { return };
    let (island, settings) = {
        let c = ctl();
        (c.island_view(), c.settings_view())
    };
    let _ = app.emit_to(crate::island::WINDOW_LABEL, ISLAND_EVENT, island);
    let _ = app.emit_to(crate::HUB_LABEL, SETTINGS_EVENT, settings);
}

fn pill(name: &str, unread: u32, quiet: bool) {
    if let Some(app) = APP.get() {
        let _ = app.emit_to(
            crate::island::WINDOW_LABEL,
            PILL_EVENT,
            PillEvent { name: name.to_string(), unread, quiet },
        );
    }
}

fn only(window: &WebviewWindow, label: &str) -> Result<(), String> {
    if window.label() == label { Ok(()) } else { Err("not from this window".into()) }
}

// ── Lifecycle ─────────────────────────────────────────────────────────────────

pub fn start(app: &AppHandle, active_integrations: &[String]) {
    let _ = APP.set(app.clone());
    {
        let mut c = ctl();
        c.prefs = prefs::load();
        c.pill_active = active_integrations.iter().any(|id| id == PILL_ID);
        c.has_token = crate::secrets::get_internal(TOKEN_KEY).is_some();
        c.offset = 0; // drain whatever arrived while KAI was closed, unseen
    }
    update();
}

pub fn sync(active_integrations: &[String]) {
    let pill_active = active_integrations.iter().any(|id| id == PILL_ID);
    let changed_pill = ctl().pill_active != pill_active;
    ctl().pill_active = pill_active;
    if changed_pill {
        stop(true);
    }
    update();
}

pub fn shutdown() {
    {
        let mut c = ctl();
        c.generation += 1;
        c.chats.clear();
        c.introduced.clear();
    }
    auto_reply::clear();
}

fn update() {
    if ctl().should_run() {
        begin();
    } else {
        stop(true);
    }
}

fn begin() {
    let generation = {
        let mut c = ctl();
        c.generation += 1;
        c.offset = 0;
        c.error = None;
        c.bot_username.clear();
        c.bot_name.clear();
        c.introduced.clear();
        auto_reply::clear();
        c.generation
    };
    spawn_poll(generation);
    if ctl().prefs.auto_reply {
        spawn_reply_task();
    }
    changed();
}

fn stop(forget: bool) {
    let mut c = ctl();
    c.generation += 1;
    c.sending = false;
    c.error = None;
    auto_reply::clear();
    c.introduced.clear();
    if forget {
        c.chats.clear();
        c.bot_name.clear();
        c.bot_username.clear();
        c.offset = 0;
    }
    drop(c);
    if forget {
        pill("", 0, true);
    }
    changed();
}

fn settings_changed() {
    stop(true);
    update();
}

// ── Polling ───────────────────────────────────────────────────────────────────

fn spawn_poll(generation: u64) {
    spawn(async move {
        // Drain every pending update in batches, without showing any. Only messages
        // that arrive after KAI starts are answered — nothing from before is read.
        let token = crate::secrets::get_internal(TOKEN_KEY).unwrap_or_default();
        if token.is_empty() {
            return;
        }
        let mut highest: Option<i64> = None;
        loop {
            let from = highest.map_or(0, |id| id + 1);
            match api::get_updates(&token, from, 0).await {
                Ok(batch) => {
                    for update in &batch {
                        let id = update.get("update_id").and_then(|v| v.as_i64()).unwrap_or(0);
                        highest = Some(highest.map_or(id, |h: i64| h.max(id)));
                    }
                    if batch.len() < 100 { break; }
                }
                Err(err) => {
                    let mut c = ctl();
                    if c.generation == generation {
                        c.error = Some(err);
                    }
                    changed();
                    break;
                }
            }
        }
        if let Some(id) = highest {
            let mut c = ctl();
            if c.generation == generation {
                c.offset = id + 1;
            }
        }
        // The bot's name is needed to spot @mentions in groups.
        if let Ok((username, name)) = api::get_me(&token).await {
            let mut c = ctl();
            if c.generation == generation {
                c.bot_username = username;
                c.bot_name = name;
                c.error = None;
            }
            changed();
        }

        loop {
            if ctl().generation != generation || !ctl().should_run() {
                return;
            }
            tokio::time::sleep(Duration::from_secs(1)).await;
            if crate::integrations::PAUSED.load(Ordering::Relaxed) {
                continue;
            }
            let (offset, token) = {
                let c = ctl();
                (c.offset, token.clone())
            };
            match api::get_updates(&token, offset, 20).await {
                Ok(batch) => {
                    let mut highest = None;
                    for update in &batch {
                        let id = update.get("update_id").and_then(|v| v.as_i64()).unwrap_or(0);
                        highest = Some(highest.map_or(id, |h: i64| h.max(id)));
                        receive(generation, update);
                    }
                    if let Some(id) = highest {
                        let mut c = ctl();
                        if c.generation == generation {
                            c.offset = id + 1;
                        }
                    }
                    if ctl().generation == generation && ctl().error.is_some() {
                        ctl().error = None;
                        changed();
                    }
                }
                Err(err) => {
                    {
                        let mut c = ctl();
                        if c.generation == generation {
                            c.error = Some(err);
                        }
                    }
                    changed();
                    tokio::time::sleep(Duration::from_secs(4)).await;
                }
            }
        }
    });
}

fn receive(generation: u64, update: &serde_json::Value) {
    let (username, mute_groups, quiet_ids, ignored) = {
        let c = ctl();
        (
            c.bot_username.clone(),
            c.prefs.mute_groups,
            c.prefs.no_reply.clone(),
            c.prefs.ignored.clone(),
        )
    };
    let Some(msg) = model::incoming(update, &username) else { return };
    if ignored.iter().any(|id| id == &msg.chat_id) {
        return;
    }
    let fresh = {
        let c = ctl();
        c.generation == generation && msg.update_id >= c.offset
    };
    if !fresh {
        return;
    }
    {
        let mut c = ctl();
        let chat = c.chats.entry(msg.chat_id.clone()).or_insert_with(|| Chat::new(&msg));
        chat.add(&msg);
        while c.chats.len() > KEEP {
            if let Some(oldest) = c.chats.iter().min_by_key(|(_, chat)| chat.last_at).map(|(id, _)| id.clone()) {
                c.chats.remove(&oldest);
            } else {
                break;
            }
        }
    }
    if auto_reply::should_queue(&ctl().prefs, &msg) {
        auto_reply::enqueue(&msg);
    }
    let unread = ctl().island_view().unread;
    pill(&msg.chat_name, unread, mute_groups && msg.group);
    let quiet = quiet_ids.iter().any(|id| id == &msg.chat_id);
    let _ = quiet; // the card shows Quiet; auto_reply already honoured it
    changed();
}

// ── Telegram Mode ─────────────────────────────────────────────────────────────

fn spawn_reply_task() {
    if REPLY_TASK.swap(true, Ordering::SeqCst) {
        return;
    }
    spawn(async move {
        loop {
            tokio::time::sleep(Duration::from_secs(1)).await;
            let alive = {
                let c = ctl();
                c.prefs.auto_reply && c.should_run() && c.generation > 0
            };
            if !alive {
                break;
            }
            if crate::integrations::PAUSED.load(Ordering::Relaxed) || ctl().sending {
                continue;
            }
            if !auto_reply::ready(now_ms()) {
                continue;
            }
            let Some(job) = auto_reply::take() else { continue };
            let Some(app) = APP.get().cloned() else { break };
            let settings = {
                let Some(shared) = app.try_state::<crate::Shared>() else { continue };
                let settings = shared.settings.lock().unwrap_or_else(std::sync::PoisonError::into_inner).clone();
                settings
            };
            let token = crate::secrets::get_internal(TOKEN_KEY).unwrap_or_default();
            let introduce = !ctl().introduced.contains(&job.chat_id);

            ctl().sending = true;
            changed();
            let answer = auto_reply::compose(&settings, &job, introduce).await;
            let mut sent = false;
            match answer {
                Ok(Some(text)) => {
                    if ctl().prefs.suggest_only {
                        if crate::voice::confirm_action(&app, "KAI suggests a reply", &text) {
                            for attempt in 0..3 {
                                if send_now(&token, &job.chat_id, &text).await.is_ok() {
                                    sent = true;
                                    break;
                                }
                                if attempt < 2 {
                                    tokio::time::sleep(Duration::from_secs(1 + attempt as u64)).await;
                                }
                            }
                        }
                    } else {
                        for attempt in 0..3 {
                            if send_now(&token, &job.chat_id, &text).await.is_ok() {
                                sent = true;
                                break;
                            }
                            if attempt < 2 {
                                tokio::time::sleep(Duration::from_secs(1 + attempt as u64)).await;
                            }
                        }
                    }
                    if sent {
                        ctl().introduced.insert(job.chat_id.clone());
                        if let Some(chat) = ctl().chats.get_mut(&job.chat_id) {
                            chat.add_outgoing(&text);
                        }
                        if ctl().prefs.save_replies {
                            append_history(ReplyRecord { chat: job.chat_name.clone(), text: text.clone(), at: now_ms() });
                        }
                    }
                }
                Ok(None) => {
                    // NO_REPLY: this conversation has not been introduced yet.
                }
                Err(err) => {
                    let mut c = ctl();
                    c.error = Some(err);
                }
            }
            ctl().sending = false;
            changed();
        }
        REPLY_TASK.store(false, Ordering::SeqCst);
    });
}

async fn send_now(token: &str, chat_id: &str, text: &str) -> Result<(), String> {
    // Telegram is generous, but one message at a time keeps us well clear of its limits.
    let wait = SEND_GAP_MS - (now_ms() - ctl().last_sent);
    if wait > 0 {
        tokio::time::sleep(Duration::from_millis(wait as u64)).await;
    }
    let result = api::send_message(token, chat_id, text).await;
    ctl().last_sent = now_ms();
    result
}

// ── Local history of sent replies ─────────────────────────────────────────────

fn history_path() -> PathBuf {
    crate::platform::config_dir().join("telegram-replies.json")
}

fn load_history() -> Vec<ReplyRecord> {
    std::fs::read(history_path())
        .ok()
        .and_then(|bytes| serde_json::from_slice::<Vec<ReplyRecord>>(&bytes).ok())
        .unwrap_or_default()
}

fn append_history(record: ReplyRecord) {
    let mut list = load_history();
    list.push(record);
    while list.len() > 500 {
        list.remove(0);
    }
    let path = history_path();
    if let Some(dir) = path.parent() {
        if crate::platform::ensure_private_dir(dir).is_err() { return; }
    }
    let temp = path.with_extension("json.tmp");
    if serde_json::to_vec_pretty(&list).map(|bytes| std::fs::write(&temp, bytes)).is_ok() {
        let _ = std::fs::rename(&temp, &path);
    }
}

// ── Commands ──────────────────────────────────────────────────────────────────

#[tauri::command]
pub fn telegram_island(window: WebviewWindow) -> Result<IslandView, String> {
    only(&window, crate::island::WINDOW_LABEL)?;
    Ok(ctl().island_view())
}

#[tauri::command]
pub fn telegram_settings(window: WebviewWindow) -> Result<SettingsView, String> {
    only(&window, crate::HUB_LABEL)?;
    Ok(ctl().settings_view())
}

#[tauri::command]
pub fn telegram_save_token(window: WebviewWindow, token: String) -> Result<(), String> {
    only(&window, crate::HUB_LABEL)?;
    let token = token.trim().to_string();
    if !token.is_empty() && (token.len() < 20 || token.len() > 128 || !token.contains(':')) {
        return Err("That does not look like a Telegram bot token.".into());
    }
    crate::secrets::set_internal(TOKEN_KEY, &token)?;
    ctl().has_token = !token.is_empty();
    settings_changed();
    Ok(())
}

#[tauri::command]
pub fn telegram_set_options(
    window: WebviewWindow,
    enabled: bool,
    mute_groups: bool,
) -> Result<(), String> {
    only(&window, crate::HUB_LABEL)?;
    {
        let mut c = ctl();
        c.prefs.enabled = enabled;
        c.prefs.mute_groups = mute_groups;
        c.prefs = c.prefs.clone().cleaned();
    }
    prefs::save(&ctl().prefs);
    settings_changed();
    Ok(())
}

#[tauri::command]
pub fn telegram_set_mode(window: WebviewWindow, enabled: bool) -> Result<(), String> {
    only(&window, crate::HUB_LABEL)?;
    {
        let mut c = ctl();
        c.prefs.auto_reply = enabled;
    }
    prefs::save(&ctl().prefs);
    if !enabled {
        auto_reply::clear();
        ctl().introduced.clear();
    } else {
        spawn_reply_task();
    }
    changed();
    Ok(())
}

#[tauri::command]
pub fn telegram_set_ignored(window: WebviewWindow, chat: String, on: bool) -> Result<(), String> {
    if window.label() != crate::island::WINDOW_LABEL {
        only(&window, crate::HUB_LABEL)?;
    }
    set_list(&chat, on, true);
    Ok(())
}

/// Settings' "Suggest before sending": the reply is written but waits on the island card.
#[tauri::command]
pub fn telegram_set_suggest(window: WebviewWindow, on: bool) -> Result<(), String> {
    only(&window, crate::HUB_LABEL)?;
    ctl().prefs.suggest_only = on;
    prefs::save(&ctl().prefs);
    changed();
    Ok(())
}

#[tauri::command]
pub fn telegram_set_save_replies(window: WebviewWindow, on: bool) -> Result<(), String> {
    only(&window, crate::HUB_LABEL)?;
    ctl().prefs.save_replies = on;
    prefs::save(&ctl().prefs);
    changed();
    Ok(())
}

#[tauri::command]
pub fn telegram_set_no_reply(window: WebviewWindow, chat: String, on: bool) -> Result<(), String> {
    only(&window, crate::HUB_LABEL)?;
    set_list(&chat, on, false);
    Ok(())
}

fn set_list(chat: &str, on: bool, ignored: bool) {
    {
        let mut c = ctl();
        let list = if ignored { &mut c.prefs.ignored } else { &mut c.prefs.no_reply };
        list.retain(|id| id != chat);
        if on {
            list.push(chat.to_string());
        }
        c.prefs = c.prefs.clone().cleaned();
    }
    prefs::save(&ctl().prefs);
    changed();
}

#[tauri::command]
pub async fn telegram_send(window: WebviewWindow, chat: String, text: String) -> Result<bool, String> {
    only(&window, crate::island::WINDOW_LABEL)?;
    let text = text.trim().to_string();
    if text.is_empty() {
        return Ok(false);
    }
    if !auto_reply::safe(&text) {
        return Err("I won't send a password or a payment detail.".into());
    }
    if !ctl().chats.contains_key(&chat) {
        return Ok(false);
    }
    let token = crate::secrets::get_internal(TOKEN_KEY).ok_or_else(|| "No bot token saved.".to_string())?;
    let generation = ctl().generation;
    ctl().sending = true;
    changed();
    let sent = send_now(&token, &chat, &text).await.is_ok();
    ctl().sending = false;
    if sent && ctl().generation == generation {
        if let Some(c) = ctl().chats.get_mut(&chat) {
            c.add_outgoing(&text);
        }
    }
    changed();
    Ok(sent)
}

#[tauri::command]
pub fn telegram_history(window: WebviewWindow) -> Result<Vec<ReplyRecord>, String> {
    only(&window, crate::HUB_LABEL)?;
    Ok(load_history())
}

#[tauri::command]
pub fn telegram_clear_history(window: WebviewWindow) -> Result<(), String> {
    only(&window, crate::HUB_LABEL)?;
    let _ = std::fs::remove_file(history_path());
    Ok(())
}

#[tauri::command]
pub async fn telegram_test(window: WebviewWindow) -> Result<TestResult, String> {
    only(&window, crate::HUB_LABEL)?;
    let Some(token) = crate::secrets::get_internal(TOKEN_KEY) else {
        return Ok(TestResult { ok: false, message: "Save a bot token first.".into() });
    };
    match api::get_me(&token).await {
        Ok((_, name)) => Ok(TestResult { ok: true, message: format!("Connected as {name}.") }),
        Err(err) => Ok(TestResult { ok: false, message: err }),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_token_is_a_rust_only_secret() {
        assert!(crate::secrets::INTERNAL_KEYS.contains(&TOKEN_KEY));
        assert!(!crate::secrets::KNOWN_KEYS.contains(&TOKEN_KEY));
    }

    #[test]
    fn nothing_runs_without_all_three_switches() {
        let mut c = Ctl::default();
        assert!(!c.should_run());
        c.prefs.enabled = true;
        assert!(!c.should_run());
        c.pill_active = true;
        assert!(!c.should_run());
        c.has_token = true;
        assert!(c.should_run());
    }

    #[test]
    fn a_token_has_the_shape_telegram_issues() {
        // The validation done by telegram_save_token, kept pure for the test.
        let valid = |token: &str| {
            !token.is_empty() && (token.len() < 20 || token.len() > 128 || !token.contains(':'))
        };
        assert!(valid("short"));
        assert!(!valid("123456789:AAExampleTokenWithEnoughCharactersToBeReal"));
    }
}
