// A local-only record of what WhatsApp Mode sent and of the short notes KAI left for the user.
// Replies are kept only while "Keep a local copy" is on; notes are kept while the heads-up switch
// is on. Both go to one small JSON file next to whatsapp.json, so the user can look back at what
// KAI said and what people asked. The incoming messages themselves are never stored: only the
// user's own outgoing replies and KAI's one-line summaries of things worth remembering.

use std::path::PathBuf;
use std::sync::Mutex;

use serde::{Deserialize, Serialize};

/// One reply that went out. `at` is Unix milliseconds.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Entry {
    pub at: i64,
    pub chat: String,
    pub text: String,
}

/// At most a few hundred lines: enough to look back, small enough to stay harmless.
const MAX: usize = 500;
static LOCK: Mutex<()> = Mutex::new(());

fn path() -> PathBuf {
    crate::platform::config_dir().join("whatsapp-replies.json")
}

fn load() -> Vec<Entry> {
    std::fs::read(path())
        .ok()
        .and_then(|bytes| serde_json::from_slice::<Vec<Entry>>(&bytes).ok())
        .unwrap_or_default()
}

fn write(entries: &[Entry]) -> Result<(), String> {
    let path = path();
    let dir = path.parent().ok_or("no config directory")?;
    crate::platform::ensure_private_dir(dir).map_err(|e| e.to_string())?;
    let temp = path.with_extension(format!("json.coucou-{}", std::process::id()));
    let json = serde_json::to_vec_pretty(entries).map_err(|e| e.to_string())?;
    let result = std::fs::write(&temp, json)
        .and_then(|()| std::fs::rename(&temp, &path))
        .map_err(|e| e.to_string());
    if result.is_err() {
        let _ = std::fs::remove_file(&temp);
    }
    result
}

/// Called only after the gateway accepted a reply and only when Settings says to keep it.
pub fn record(chat: &str, text: &str) {
    let Ok(_guard) = LOCK.lock() else { return };
    let mut entries = load();
    entries.push(Entry {
        at: crate::whatsapp::gateway::now_ms(),
        chat: chat.to_string(),
        text: text.to_string(),
    });
    if entries.len() > MAX {
        entries.drain(..entries.len() - MAX);
    }
    if let Err(err) = write(&entries) {
        crate::log::line(format!("whatsapp: could not save the reply history: {err}"));
    }
}

/// What Settings shows (newest first).
pub fn entries() -> Vec<Entry> {
    let Ok(_guard) = LOCK.lock() else { return Vec::new() };
    let mut list = load();
    list.reverse();
    list
}

pub fn clear() {
    let Ok(_guard) = LOCK.lock() else { return };
    let _ = std::fs::remove_file(path());
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_entry_round_trips_through_json() {
        let e = Entry { at: 1_800_000_000_000, chat: "3361@s.whatsapp.net".into(), text: "Oi, tudo bem?".into() };
        let json = serde_json::to_string(&e).unwrap();
        assert!(json.contains("\"chat\"") && json.contains("\"text\""));
        assert_eq!(serde_json::from_str::<Entry>(&json).unwrap(), e);
    }

    #[test]
    fn an_older_file_with_unknown_fields_is_ignored() {
        let json = r#"[{"at":1,"chat":"a","text":"b","later":"x"}]"#;
        let list: Vec<Entry> = serde_json::from_str(json).unwrap();
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].chat, "a");
    }
}
