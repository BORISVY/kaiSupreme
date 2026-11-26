// The chat history, on this computer only: one JSON file in
// %LOCALAPPDATA%\Coucou\Chats (~/.local/share/coucou/Chats), one entry per
// conversation, so the island's History tab can list past chats and reopen one
// to see it again or carry on. Windows and Linux only: the Mac keeps its own.
//
// A stored chat keeps the plain turns ({"role","content"}): what the chat
// showed, and what a later turn rebuilds any provider's history from
// (chat::Conversation). Nothing else about the conversation is written down —
// no provider wire format, no tool cards, no files.

use std::path::PathBuf;

use serde::{Deserialize, Serialize};
use serde_json::Value;

/// One past conversation.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct StoredChat {
    pub id: String,
    /// Milliseconds since 1970, for the date shown next to the title.
    pub created: u64,
    pub updated: u64,
    /// The first question, one line: what the History list shows.
    pub title: String,
    /// The plain turns, in order.
    pub plain: Vec<Value>,
}

/// The conversations, and the folder they are kept in.
pub struct Store {
    chats: Vec<StoredChat>,
    folder: PathBuf,
}

/// Milliseconds since 1970.
pub fn now_ms() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

/// A fresh id for a new chat: the clock, hex, so it never repeats in a session.
pub fn new_id() -> String {
    format!("{:x}", now_ms())
}

impl Store {
    pub fn folder() -> PathBuf {
        crate::settings::local_dir().join("Chats")
    }

    pub fn load() -> Store {
        Self::load_from(Self::folder())
    }

    pub fn load_from(folder: PathBuf) -> Store {
        let chats = std::fs::read_to_string(folder.join("history.json"))
            .ok()
            .and_then(|text| serde_json::from_str(&text).ok())
            .unwrap_or_default();
        Store { chats, folder }
    }

    /// The conversations, newest first.
    pub fn list(&self) -> Vec<StoredChat> {
        let mut out = self.chats.clone();
        out.sort_by(|a, b| b.updated.cmp(&a.updated));
        out
    }

    pub fn get(&self, id: &str) -> Option<StoredChat> {
        self.chats.iter().find(|c| c.id == id).cloned()
    }

    /// Adds a conversation or replaces it, and writes the whole file out.
    pub fn upsert(&mut self, chat: StoredChat) {
        match self.chats.iter_mut().find(|c| c.id == chat.id) {
            Some(slot) => *slot = chat,
            None => self.chats.push(chat),
        }
        self.save();
    }

    /// Forgets one conversation. True when there was one to forget.
    pub fn delete(&mut self, id: &str) -> bool {
        let before = self.chats.len();
        self.chats.retain(|c| c.id != id);
        let removed = self.chats.len() != before;
        if removed {
            self.save();
        }
        removed
    }

    fn save(&self) {
        if let Err(err) = self.write() {
            crate::log::line(format!("chats: could not save the history: {err}"));
        }
    }

    /// Written whole, atomically, like the dictation store (flow/store.rs).
    fn write(&self) -> std::io::Result<()> {
        crate::platform::ensure_private_dir(&self.folder)?;
        let text = serde_json::to_string_pretty(&self.chats).map_err(std::io::Error::other)?;
        let tmp = self.folder.join("history.json.tmp");
        std::fs::write(&tmp, text)?;
        std::fs::rename(&tmp, self.folder.join("history.json"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn temp_store() -> (Store, PathBuf) {
        let dir = std::env::temp_dir().join(format!("coucou-chats-{}-{}", std::process::id(), new_id()));
        (Store::load_from(dir.clone()), dir)
    }

    fn chat(id: &str, title: &str, updated: u64) -> StoredChat {
        StoredChat {
            id: id.into(),
            created: 1,
            updated,
            title: title.into(),
            plain: vec![json!({ "role": "user", "content": title })],
        }
    }

    #[test]
    fn chats_are_written_out_and_read_back_newest_first() {
        let (mut store, dir) = temp_store();
        store.upsert(chat("a", "first", 10));
        store.upsert(chat("b", "second", 20));
        // The same id replaces, never duplicates.
        store.upsert(chat("a", "first again", 30));

        let mut again = Store::load_from(dir.clone());
        let list = again.list();
        assert_eq!(list.iter().map(|c| c.id.as_str()).collect::<Vec<_>>(), vec!["a", "b"]);
        assert_eq!(list[0].title, "first again");
        assert_eq!(again.get("a").unwrap().title, "first again");

        assert!(again.delete("b"));
        assert!(!again.delete("missing"));
        assert!(Store::load_from(dir.clone()).get("b").is_none());
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn a_missing_or_corrupt_file_reads_as_no_history() {
        let (_, dir) = temp_store();
        assert!(Store::load_from(dir.clone()).list().is_empty());
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("history.json"), b"not json").unwrap();
        assert!(Store::load_from(dir.clone()).list().is_empty());
        let _ = std::fs::remove_dir_all(dir);
    }
}
