// Telegram's harmless choices (Settings → Integrations → Telegram), in
// telegram.json next to settings.json. The bot token is never here: it lives in
// the credential store and only Rust reads it. No message, name or username is
// written here either — only the ids needed by "Ignore" and "Quiet".

use std::path::PathBuf;

use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Prefs {
    /// The pill is on: KAI polls Telegram. Off until the user turns it on.
    pub enabled: bool,
    /// Telegram Mode: KAI answers new messages as KAI until the switch goes off.
    pub auto_reply: bool,
    /// Show the proposed reply on the island and wait for a click before sending.
    pub suggest_only: bool,
    /// Keep a local JSON record of replies that went out. Incoming messages are never saved.
    pub save_replies: bool,
    /// Group messages are kept on the card but do not light the pill.
    pub mute_groups: bool,
    /// Normalized chat ids hidden from the card.
    pub ignored: Vec<String>,
    /// Normalized chat ids where Telegram Mode stays silent (the chat is still visible).
    pub no_reply: Vec<String>,
}

impl Default for Prefs {
    fn default() -> Self {
        Prefs {
            enabled: false,
            auto_reply: false,
            suggest_only: false,
            save_replies: false,
            mute_groups: true,
            ignored: Vec::new(),
            no_reply: Vec::new(),
        }
    }
}

impl Prefs {
    pub fn cleaned(mut self) -> Prefs {
        for list in [&mut self.ignored, &mut self.no_reply] {
            list.retain(|id| !id.is_empty() && id.len() <= 128);
            list.sort();
            list.dedup();
            list.truncate(500);
        }
        self
    }
}

fn path() -> PathBuf {
    crate::platform::config_dir().join("telegram.json")
}

pub fn load() -> Prefs {
    std::fs::read(path())
        .ok()
        .and_then(|bytes| serde_json::from_slice::<Prefs>(&bytes).ok())
        .unwrap_or_default()
        .cleaned()
}

pub fn save(prefs: &Prefs) {
    let path = path();
    let Some(dir) = path.parent() else { return };
    let temp = path.with_extension(format!("json.coucou-{}", std::process::id()));
    let written = crate::platform::ensure_private_dir(dir)
        .and_then(|()| serde_json::to_vec_pretty(prefs).map_err(std::io::Error::other))
        .and_then(|json| std::fs::write(&temp, json))
        .and_then(|()| std::fs::rename(&temp, &path));
    if let Err(err) = written {
        let _ = std::fs::remove_file(&temp);
        crate::log::line(format!("telegram: could not save telegram.json: {err}"));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn defaults_and_cleaning() {
        let p: Prefs = serde_json::from_str("{}").unwrap();
        assert_eq!(p, Prefs::default());
        assert!(!p.enabled && !p.auto_reply && p.mute_groups);
        let odd: Prefs = serde_json::from_str(
            r#"{"ignored":["b","a","b",""],"noReply":["y","x","y",""]}"#,
        )
        .unwrap();
        let odd = odd.cleaned();
        assert_eq!(odd.ignored, ["a", "b"]);
        assert_eq!(odd.no_reply, ["x", "y"]);
    }

    #[test]
    fn camel_case_keys_and_no_secret() {
        let json = serde_json::to_string(&Prefs::default()).unwrap();
        assert!(json.contains("\"autoReply\":false"));
        assert!(json.contains("\"muteGroups\":true"));
        assert!(!json.contains("token"));
    }
}
