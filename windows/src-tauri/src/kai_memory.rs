//! KAI's own local memory and daily digest. Everything here stays on this
//! computer: no network, no telemetry, and no password, code or card number is
//! ever written to `kai-memory.json` or sent to the webview.

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, WebviewWindow};

use crate::flow;

const MAX_ENTRIES: usize = 50;
const MAX_CHARS: usize = 240;
static NEXT_ID: AtomicU64 = AtomicU64::new(0);

/// One thing the user asked KAI to remember. `created` is Unix milliseconds.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct MemoryEntry {
    pub id: String,
    pub text: String,
    pub created: i64,
}

impl Default for MemoryEntry {
    fn default() -> Self {
        Self { id: String::new(), text: String::new(), created: 0 }
    }
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct MemoryStore {
    pub entries: Vec<MemoryEntry>,
}

/// Counts only. The digest never carries a chat line, a file name or a path.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DigestView {
    pub unread: usize,
    pub sessions: usize,
    pub dictations: u64,
    pub words: u64,
}

fn path() -> PathBuf {
    crate::platform::config_dir().join("kai-memory.json")
}

fn now_ms() -> i64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as i64).unwrap_or(0)
}

/// The island and Settings can ask; no other webview can.
fn allowed(window: &WebviewWindow) -> Result<(), String> {
    let label = window.label();
    if label == crate::island::WINDOW_LABEL || label == crate::HUB_LABEL {
        Ok(())
    } else {
        Err(format!("KAI memory is not available in {label}"))
    }
}

/// Passwords, verification codes, payment data and API credentials never enter the store.
fn sensitive(text: &str) -> bool {
    let lower = text.to_ascii_lowercase();
    const PHRASES: [&str; 14] = [
        "senha", "password", "passphrase", "mot de passe", "verification code",
        "código de segurança", "codigo de seguranca", "card number", "cartão de crédito",
        "cartao de credito", "api key", "apikey", "private key", "chave privada",
    ];
    if PHRASES.iter().any(|word| lower.contains(word)) {
        return true;
    }
    let short = ["cvv", "cvc", "otp", "pin", "token", "secret", "iban"];
    if lower.split(|c: char| !c.is_alphanumeric()).any(|w| short.contains(&w)) {
        return true;
    }
    // Six consecutive digits are already a plausible code; thirteen are a card
    // number even without a label. Neither belongs in a remembered note.
    let mut run = 0usize;
    for c in text.chars() {
        if c.is_ascii_digit() {
            run += 1;
            if run >= 6 {
                return true;
            }
        } else {
            run = 0;
        }
    }
    // `scheme://user:password@host` must not be remembered either.
    if let Some((scheme, rest)) = lower.split_once("://") {
        if scheme.len() <= 12 && rest.split('/').next().is_some_and(|host| host.contains('@') && host.contains(':')) {
            return true;
        }
    }
    false
}

/// One line, bounded, with no secret in it. Empty or refused text is not stored.
fn clean_text(raw: &str) -> Option<String> {
    let one = raw.split_whitespace().collect::<Vec<_>>().join(" ");
    if one.is_empty() || sensitive(&one) {
        return None;
    }
    Some(one.chars().take(MAX_CHARS).collect())
}

fn tidy(store: &mut MemoryStore) {
    store.entries.retain(|e| !e.text.trim().is_empty() && !sensitive(&e.text));
    store.entries.truncate(MAX_ENTRIES);
}

fn strip_bom(bytes: &[u8]) -> &[u8] {
    bytes.strip_prefix(&[0xef, 0xbb, 0xbf]).unwrap_or(bytes)
}

pub fn load_from(file: &Path) -> MemoryStore {
    let mut store = std::fs::read(file)
        .ok()
        .and_then(|bytes| serde_json::from_slice::<MemoryStore>(strip_bom(&bytes)).ok())
        .unwrap_or_default();
    tidy(&mut store);
    store
}

pub fn save_to(file: &Path, store: &MemoryStore) -> std::io::Result<()> {
    let Some(dir) = file.parent() else {
        return Err(std::io::Error::new(std::io::ErrorKind::InvalidInput, "no parent folder"));
    };
    crate::platform::ensure_private_dir(dir)?;
    let json = serde_json::to_vec_pretty(store).map_err(std::io::Error::other)?;
    let temp = file.with_extension(format!("json.coucou-{}", std::process::id()));
    std::fs::write(&temp, json)?;
    match std::fs::rename(&temp, file) {
        Ok(()) => Ok(()),
        Err(err) => {
            let _ = std::fs::remove_file(&temp);
            Err(err)
        }
    }
}

fn load() -> MemoryStore {
    load_from(&path())
}

fn save(store: &MemoryStore) {
    if let Err(err) = save_to(&path(), store) {
        crate::log::line(format!("kai-memory: could not save kai-memory.json: {err}"));
    }
}

/// Midnight in the user's time zone, as Unix seconds. Local time is already
/// what the flow stats and the backup names use.
fn midnight_seconds() -> i64 {
    let t = crate::platform::local_time();
    let today = t.hour as i64 * 3_600 + t.minute as i64 * 60 + t.second as i64;
    let now = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs() as i64).unwrap_or(today);
    now.saturating_sub(today)
}

fn counts_at_midnight(app: &AppHandle, since: i64) -> DigestView {
    let sessions = app
        .try_state::<crate::recap::Store>()
        .map(|store| store.session_count_since(since))
        .unwrap_or(0);
    let (dictations, words) = flow::get(app)
        .map(|flow| {
            let (words, dictations) = flow.today_counts();
            (dictations, words)
        })
        .unwrap_or((0, 0));
    DigestView { unread: crate::whatsapp::unread_chats(), sessions, dictations, words }
}

#[tauri::command]
pub fn kai_memory_list(window: WebviewWindow) -> Result<Vec<MemoryEntry>, String> {
    allowed(&window)?;
    Ok(load().entries)
}

#[tauri::command]
pub fn kai_memory_add(window: WebviewWindow, text: String) -> Result<Vec<MemoryEntry>, String> {
    allowed(&window)?;
    let Some(text) = clean_text(&text) else {
        return Err("Nothing to remember: only ordinary notes are kept, never a password, code or card number.".into());
    };
    let mut store = load();
    store.entries.insert(
        0,
        MemoryEntry {
            id: format!("{:x}-{:x}", now_ms(), NEXT_ID.fetch_add(1, Ordering::Relaxed)),
            text,
            created: now_ms(),
        },
    );
    tidy(&mut store);
    save(&store);
    Ok(store.entries)
}

#[tauri::command]
pub fn kai_memory_edit(window: WebviewWindow, id: String, text: String) -> Result<Vec<MemoryEntry>, String> {
    allowed(&window)?;
    let Some(text) = clean_text(&text) else {
        return Err("Nothing to remember: only ordinary notes are kept, never a password, code or card number.".into());
    };
    let mut store = load();
    let Some(entry) = store.entries.iter_mut().find(|e| e.id == id) else {
        return Err("That memory is no longer in the list.".into());
    };
    entry.text = text;
    tidy(&mut store);
    save(&store);
    Ok(store.entries)
}

#[tauri::command]
pub fn kai_memory_remove(window: WebviewWindow, id: String) -> Result<Vec<MemoryEntry>, String> {
    allowed(&window)?;
    let mut store = load();
    store.entries.retain(|e| e.id != id);
    save(&store);
    Ok(store.entries)
}

#[tauri::command]
pub fn kai_digest(window: WebviewWindow) -> Result<DigestView, String> {
    allowed(&window)?;
    Ok(counts_at_midnight(&window.app_handle(), midnight_seconds()))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn scratch(name: &str) -> PathBuf {
        std::env::temp_dir().join(format!("kai-memory-{}-{name}.json", std::process::id()))
    }

    #[test]
    fn notes_are_one_line_bounded_and_never_secrets() {
        assert_eq!(clean_text(" remember\n  the   milk "), Some("remember the milk".into()));
        assert_eq!(clean_text("   "), None);
        assert_eq!(clean_text("senha: abc123"), None);
        assert_eq!(clean_text("Código de segurança 123"), None);
        assert_eq!(clean_text("card number 4111 1111 1111 1111"), None);
        assert_eq!(clean_text("4111111111111111"), None);
        assert_eq!(clean_text("123456"), None);
        assert_eq!(clean_text("api key sk-123456789"), None);
        assert_eq!(clean_text("http://user:pass@example.com"), None);
        assert_eq!(clean_text("x").unwrap().len(), 1);
        assert_eq!(clean_text(&"word ".repeat(200)).unwrap().chars().count(), MAX_CHARS);
        assert_eq!(clean_text("Ligue para o João amanhã"), Some("Ligue para o João amanhã".into()));
    }

    #[test]
    fn a_corrupt_file_starts_empty_and_a_good_one_survives() {
        let file = scratch("roundtrip");
        let _ = std::fs::remove_file(&file);
        std::fs::write(&file, b"\xef\xbb\xbf{not json").unwrap();
        assert_eq!(load_from(&file), MemoryStore::default());

        let mut store = MemoryStore::default();
        store.entries.push(MemoryEntry { id: "1".into(), text: "Ligar ao João".into(), created: 42 });
        // Even a hand-edited file cannot smuggle a secret back in.
        store.entries.push(MemoryEntry { id: "2".into(), text: "senha abc".into(), created: 43 });
        save_to(&file, &store).unwrap();
        assert_eq!(load_from(&file).entries.len(), 1);
        let _ = std::fs::remove_file(&file);
    }

    #[test]
    fn the_store_keeps_the_newest_fifty_and_removes_by_id() {
        let file = scratch("cap");
        let _ = std::fs::remove_file(&file);
        let mut store = MemoryStore::default();
        for i in 0..60 {
            store.entries.insert(0, MemoryEntry { id: i.to_string(), text: format!("note {i}"), created: i });
        }
        tidy(&mut store);
        assert_eq!(store.entries.len(), MAX_ENTRIES);
        assert_eq!(store.entries.first().unwrap().id, "59");
        assert!(!store.entries.iter().any(|e| e.id == "0"), "the oldest note is gone");

        save_to(&file, &store).unwrap();
        store.entries.retain(|e| e.id != "59");
        save_to(&file, &store).unwrap();
        let loaded = load_from(&file);
        assert_eq!(loaded.entries.len(), MAX_ENTRIES - 1);
        assert_eq!(loaded.entries.first().unwrap().id, "58");
        let _ = std::fs::remove_file(&file);
    }

    #[test]
    fn an_edit_uses_the_same_one_line_and_secret_guards_as_an_add() {
        let mut store = MemoryStore::default();
        store.entries.push(MemoryEntry { id: "m1".into(), text: "old".into(), created: 1 });
        let Some(entry) = store.entries.iter_mut().find(|e| e.id == "m1") else { panic!("missing row") };
        entry.text = clean_text("  call   Ana  tomorrow ").unwrap();
        assert_eq!(entry.text, "call Ana tomorrow");
        assert_eq!(clean_text("senha: nova"), None);
        tidy(&mut store);
        assert_eq!(store.entries.len(), 1);
    }

    #[test]
    fn digest_carries_counts_only() {
        let json = serde_json::to_value(DigestView { unread: 2, sessions: 3, dictations: 4, words: 5 }).unwrap();
        assert_eq!(json, serde_json::json!({ "unread": 2, "sessions": 3, "dictations": 4, "words": 5 }));
        let now = SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_secs() as i64;
        assert!(midnight_seconds() > 0 && midnight_seconds() <= now);
    }
}
