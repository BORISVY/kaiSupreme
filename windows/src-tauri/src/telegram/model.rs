// The in-memory inbox. Nothing from Telegram is written to disk: the card holds
// the last few conversations of this run, and a restart starts from zero (and
// drains whatever arrived while KAI was closed as already seen).

use std::collections::{HashMap, VecDeque};

use serde::Serialize;
use serde_json::Value;

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MessageView {
    pub id: i64,
    pub sender: String,
    pub text: String,
    pub at: i64,
    pub from_me: bool,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatView {
    pub id: String,
    pub name: String,
    pub group: bool,
    pub unread: u32,
    pub last_at: i64,
    pub preview: String,
    pub messages: Vec<MessageView>,
}

#[derive(Clone)]
pub struct Chat {
    pub id: String,
    pub name: String,
    pub group: bool,
    pub unread: u32,
    pub last_at: i64,
    pub messages: VecDeque<MessageView>,
}

/// One new message, already reduced to what KAI needs.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Incoming {
    pub update_id: i64,
    pub chat_id: String,
    pub chat_name: String,
    pub group: bool,
    pub sender: String,
    pub text: String,
    pub at: i64,
    pub mentions_me: bool,
}

/// Turns one `getUpdates` entry into an `Incoming`. Bots, edits, media and empty
/// text are ignored: only new plain-text messages from people can reach KAI.
pub fn incoming(update: &Value, bot_username: &str) -> Option<Incoming> {
    let update_id = update.get("update_id")?.as_i64()?;
    let message = update.get("message")?;
    if message.get("from").and_then(|f| f.get("is_bot")) == Some(&Value::Bool(true)) {
        return None;
    }
    let text = message.get("text")?.as_str()?.trim();
    if text.is_empty() {
        return None;
    }
    let chat = message.get("chat")?;
    let chat_id = chat.get("id")?.as_i64()?.to_string();
    let kind = chat.get("type").and_then(|t| t.as_str()).unwrap_or("private");
    let group = kind == "group" || kind == "supergroup";
    let from = message.get("from");
    let sender = from
        .and_then(|f| f.get("username"))
        .and_then(|u| u.as_str())
        .filter(|u| !u.is_empty())
        .or_else(|| from.and_then(|f| f.get("first_name")).and_then(|n| n.as_str()))
        .unwrap_or("someone")
        .to_string();
    let chat_name = chat
        .get("title")
        .and_then(|t| t.as_str())
        .filter(|t| !t.is_empty())
        .or_else(|| chat.get("first_name").and_then(|n| n.as_str()))
        .unwrap_or(&sender)
        .to_string();
    let at = message.get("date").and_then(|d| d.as_i64()).unwrap_or(0) * 1000;
    let mentions_me = !group || mentioned(message, text, bot_username);
    Some(Incoming {
        update_id,
        chat_id,
        chat_name,
        group,
        sender,
        text: text.to_string(),
        at,
        mentions_me,
    })
}

/// In a group, answer only when the bot was addressed: an `@username` in the
/// text, a Telegram mention entity, or a reply to one of our messages.
fn mentioned(message: &Value, text: &str, bot_username: &str) -> bool {
    let handle = bot_username.trim_start_matches('@').to_ascii_lowercase();
    if handle.is_empty() {
        return false;
    }
    if text.to_ascii_lowercase().contains(&format!("@{handle}")) {
        return true;
    }
    if let Some(entities) = message.get("entities").and_then(|e| e.as_array()) {
        for entity in entities {
            let kind = entity.get("type").and_then(|t| t.as_str()).unwrap_or("");
            let offset = entity.get("offset").and_then(|o| o.as_i64()).unwrap_or(-1);
            let length = entity.get("length").and_then(|l| l.as_i64()).unwrap_or(0);
            if offset < 0 || length <= 0 {
                continue;
            }
            let chars: Vec<char> = text.chars().collect();
            let start = offset as usize;
            let end = (start + length as usize).min(chars.len());
            if start >= end {
                continue;
            }
            let named: String = chars[start..end].iter().collect();
            if kind == "mention" && named.trim_start_matches('@').eq_ignore_ascii_case(&handle) {
                return true;
            }
            if kind == "text_mention"
                && entity
                    .get("user")
                    .and_then(|u| u.get("username"))
                    .and_then(|u| u.as_str())
                    .map(|u| u.eq_ignore_ascii_case(&handle))
                    .unwrap_or(false)
            {
                return true;
            }
        }
    }
    message
        .get("reply_to_message")
        .and_then(|r| r.get("from"))
        .and_then(|f| f.get("is_bot"))
        == Some(&Value::Bool(true))
}

impl Chat {
    pub fn new(msg: &Incoming) -> Chat {
        Chat {
            id: msg.chat_id.clone(),
            name: msg.chat_name.clone(),
            group: msg.group,
            unread: 0,
            last_at: msg.at,
            messages: VecDeque::new(),
        }
    }

    pub fn add(&mut self, msg: &Incoming) {
        self.name = msg.chat_name.clone();
        self.last_at = msg.at;
        self.unread += 1;
        self.messages.push_back(MessageView {
            id: msg.update_id,
            sender: msg.sender.clone(),
            text: msg.text.clone(),
            at: msg.at,
            from_me: false,
        });
        while self.messages.len() > 20 {
            self.messages.pop_front();
        }
    }

    pub fn add_outgoing(&mut self, text: &str) {
        self.unread = 0;
        self.messages.push_back(MessageView {
            id: 0,
            sender: "KAI".into(),
            text: text.to_string(),
            at: crate::platform::now_ms(),
            from_me: true,
        });
        while self.messages.len() > 20 {
            self.messages.pop_front();
        }
    }

    pub fn view(&self) -> ChatView {
        ChatView {
            id: self.id.clone(),
            name: self.name.clone(),
            group: self.group,
            unread: self.unread,
            last_at: self.last_at,
            preview: self.messages.back().map(|m| m.text.clone()).unwrap_or_default(),
            messages: self.messages.iter().cloned().collect(),
        }
    }
}

/// Oldest-first list of chats, like the WhatsApp card.
pub fn sorted(chats: &HashMap<String, Chat>) -> Vec<ChatView> {
    let mut list: Vec<&Chat> = chats.values().collect();
    list.sort_by(|a, b| b.last_at.cmp(&a.last_at).then_with(|| a.id.cmp(&b.id)));
    list.truncate(20);
    list.into_iter().map(Chat::view).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn message(chat: Value, from: Value, text: &str, extra: Value) -> Value {
        let mut m = json!({
            "update_id": 7,
            "message": { "message_id": 1, "chat": chat, "from": from, "text": text, "date": 1_700_000_000 }
        });
        if let Some(map) = extra.as_object() {
            for (k, v) in map {
                m["message"][k] = v.clone();
            }
        }
        m
    }

    #[test]
    fn a_private_message_is_welcome() {
        let update = message(
            json!({ "id": 42, "type": "private", "first_name": "João" }),
            json!({ "id": 42, "first_name": "João" }),
            "olá",
            json!({}),
        );
        let got = incoming(&update, "mochi_bot").unwrap();
        assert_eq!((got.chat_id.as_str(), got.sender.as_str()), ("42", "João"));
        assert!(got.mentions_me && !got.group);
    }

    #[test]
    fn a_group_needs_a_mention() {
        let group = json!({ "id": -100, "type": "supergroup", "title": "Time" });
        let from = json!({ "id": 9, "username": "ana" });
        let plain = message(group.clone(), from.clone(), "oi pessoal", json!({}));
        assert!(!incoming(&plain, "mochi_bot").unwrap().mentions_me);

        let named = message(group.clone(), from.clone(), "oi @Mochi_Bot", json!({}));
        assert!(incoming(&named, "mochi_bot").unwrap().mentions_me);

        let entity = message(
            group.clone(),
            from.clone(),
            "oi KAI",
            json!({ "entities": [{ "type": "text_mention", "offset": 3, "length": 5, "user": { "username": "mochi_bot" } }] }),
        );
        assert!(incoming(&entity, "mochi_bot").unwrap().mentions_me);

        let reply = message(
            group,
            from,
            "faz isso",
            json!({ "reply_to_message": { "from": { "is_bot": true } } }),
        );
        assert!(incoming(&reply, "mochi_bot").unwrap().mentions_me);
    }

    #[test]
    fn bots_edits_and_media_are_ignored() {
        let chat = json!({ "id": 1, "type": "private" });
        let bot = message(chat.clone(), json!({ "id": 2, "is_bot": true }), "oi", json!({}));
        assert!(incoming(&bot, "mochi_bot").is_none());
        let mut edit = message(chat.clone(), json!({ "id": 2 }), "oi", json!({}));
        edit["edited_message"] = edit["message"].clone();
        edit.as_object_mut().unwrap().remove("message");
        assert!(incoming(&edit, "mochi_bot").is_none());
        let mut media = message(chat, json!({ "id": 2 }), "oi", json!({}));
        media["message"].as_object_mut().unwrap().remove("text");
        media["message"]["photo"] = json!([]);
        assert!(incoming(&media, "mochi_bot").is_none());
    }
}
