// « OK KAI »'s brain: Claude with the user's key and KAI's tools —
// pills, music, the user's own data, opening an app, preparing an email (the
// mail app opens with it filled in; the user sends it) and Anthropic's web
// search. The conversation lives in memory only and is forgotten 90 s after
// the last turn. Port of ClaudeVoiceBrain.swift.

use std::time::{Duration, Instant};

use serde_json::{json, Value};
use tauri::{AppHandle, Manager};

const FAST_MODEL: &str = "claude-haiku-4-5";
const FORGET_AFTER: Duration = Duration::from_secs(90);

pub struct Brain {
    messages: Vec<Value>,
    last: Instant,
}

impl Default for Brain {
    fn default() -> Self {
        Self { messages: Vec::new(), last: Instant::now() }
    }
}

pub struct Reply {
    pub text: String,
    pub acted: bool,
}

fn tools() -> Vec<Value> {
    let mut list = vec![
        json!({
            "name": "pills",
            "description": "Add, remove, set as main or list the pills shown in the island at the top of the screen. At most 4 pills besides the main one: remove one first if needed.",
            "input_schema": {
                "type": "object",
                "properties": {
                    "action": { "type": "string", "enum": ["add", "remove", "set_main", "list"] },
                    "names": { "type": "array", "items": { "type": "string" }, "description": "Pill names as listed (e.g. Stripe, GitHub, Cursor). Empty for list." }
                },
                "required": ["action"]
            }
        }),
        json!({
            "name": "music",
            "description": "Control Spotify: play or pause, next, previous, set the volume, or search a song, an artist or a playlist in Spotify.",
            "input_schema": {
                "type": "object",
                "properties": {
                    "action": { "type": "string", "enum": ["play_pause", "next", "previous", "set_volume", "search"] },
                    "query": { "type": "string", "description": "What to search, for search." },
                    "volume": { "type": "integer", "description": "0-100 for set_volume." }
                },
                "required": ["action"]
            }
        }),
        json!({
            "name": "service_info",
            "description": "Read the user's real data that KAI already has, as JSON: the active pills, the agent sessions (Claude Code, Codex…) and what they are doing, Claude or Codex plan usage, Spotify now playing, and the services' latest data (Stripe, GitHub, Vercel, Resend, n8n, Notion, Cal.com).",
            "input_schema": { "type": "object", "properties": {} }
        }),
        json!({
            "name": "open_app",
            "description": "Open an app on this computer by name (Firefox, VS Code, Notion, Spotify…).",
            "input_schema": { "type": "object", "properties": { "name": { "type": "string" } }, "required": ["name"] }
        }),
        json!({
            "name": "prepare_email",
            "description": "Open the user's mail app with an email filled in, for them to check and send (it is never sent automatically). The recipient must be an email address.",
            "input_schema": {
                "type": "object",
                "properties": {
                    "recipient": { "type": "string", "description": "An email address." },
                    "subject": { "type": "string" },
                    "body": { "type": "string", "description": "The full email text, written for the user." }
                },
                "required": ["recipient", "subject", "body"]
            }
        }),
        json!({ "type": "web_search_20250305", "name": "web_search", "max_uses": 3 }),
    ];
    #[cfg(windows)]
    list.extend(agent_tools());
    list
}

/// The tools that let KAI see the screen and act on this computer. Windows
/// only for now; every acting tool puts a card on the island first (agent.rs).
/// The chat (claude::send_with_tools) is offered the same ones.
#[cfg(windows)]
pub(crate) fn agent_tools() -> Vec<Value> {
    vec![
        json!({
            "name": "look_at_screen",
            "description": "Look at the user's screen: returns a picture of the whole desktop right now. Use it before acting, and again after, to check what changed. Coordinates in the picture are physical screen pixels, the same the mouse tools take.",
            "input_schema": { "type": "object", "properties": {} }
        }),
        json!({
            "name": "list_windows",
            "description": "List the open windows (title, program, position, which one is in front), to pick the right one before acting.",
            "input_schema": { "type": "object", "properties": {} }
        }),
        json!({
            "name": "focus_window",
            "description": "Bring the window whose title contains this text to the front.",
            "input_schema": { "type": "object", "properties": { "title": { "type": "string" } }, "required": ["title"] }
        }),
        json!({
            "name": "open_app",
            "description": "Open an app on this computer by name, e.g. \"Chrome\", \"Notepad\" or \"Spotify\". It is looked up in the Start menu; nothing else is ever run.",
            "input_schema": { "type": "object", "properties": { "name": { "type": "string" } }, "required": ["name"] }
        }),
        json!({
            "name": "move_mouse",
            "description": "Move the mouse pointer to x, y (physical screen pixels).",
            "input_schema": { "type": "object", "properties": { "x": { "type": "integer" }, "y": { "type": "integer" } }, "required": ["x", "y"] }
        }),
        json!({
            "name": "click",
            "description": "Click a mouse button at x, y (physical screen pixels).",
            "input_schema": {
                "type": "object",
                "properties": {
                    "x": { "type": "integer" },
                    "y": { "type": "integer" },
                    "button": { "type": "string", "enum": ["left", "right", "middle"] },
                    "count": { "type": "integer" }
                },
                "required": ["x", "y"]
            }
        }),
        json!({
            "name": "drag",
            "description": "Drag with the left button from x, y to toX, toY (physical screen pixels).",
            "input_schema": {
                "type": "object",
                "properties": { "x": { "type": "integer" }, "y": { "type": "integer" }, "toX": { "type": "integer" }, "toY": { "type": "integer" } },
                "required": ["x", "y", "toX", "toY"]
            }
        }),
        json!({
            "name": "scroll",
            "description": "Scroll the mouse wheel: positive goes up, negative down.",
            "input_schema": { "type": "object", "properties": { "amount": { "type": "integer" } }, "required": ["amount"] }
        }),
        json!({
            "name": "type_text",
            "description": "Type this text as if it were typed on the keyboard. Never a password or a payment detail.",
            "input_schema": { "type": "object", "properties": { "text": { "type": "string" } }, "required": ["text"] }
        }),
        json!({
            "name": "press_keys",
            "description": "Press a key or a shortcut, e.g. \"enter\", \"ctrl+s\", \"alt+f4\", \"win+r\".",
            "input_schema": { "type": "object", "properties": { "keys": { "type": "string" } }, "required": ["keys"] }
        }),
        json!({
            "name": "read_clipboard",
            "description": "Read the plain text currently on the clipboard.",
            "input_schema": { "type": "object", "properties": {} }
        }),
        json!({
            "name": "write_clipboard",
            "description": "Put plain text on the clipboard. Never a password or a payment detail.",
            "input_schema": { "type": "object", "properties": { "text": { "type": "string" } }, "required": ["text"] }
        }),
        json!({
            "name": "list_folder",
            "description": "List the names in a folder the user allowed in Settings → Chat. Give an absolute path, or one starting with ~ or %USERPROFILE%.",
            "input_schema": { "type": "object", "properties": { "path": { "type": "string" } }, "required": ["path"] }
        }),
        json!({
            "name": "read_file",
            "description": "Read a small text file inside a folder the user allowed in Settings → Chat. Secret files are refused.",
            "input_schema": { "type": "object", "properties": { "path": { "type": "string" } }, "required": ["path"] }
        }),
        json!({
            "name": "write_file",
            "description": "Write a text file inside a folder the user allowed in Settings → Chat. Never a password or a payment detail.",
            "input_schema": {
                "type": "object",
                "properties": { "path": { "type": "string" }, "text": { "type": "string" } },
                "required": ["path", "text"]
            }
        }),
        json!({
            "name": "run_command",
            "description": "Run one command from KAI's short allowlist (git, python, node, npm, code, explorer, notepad, calc, where, whoami, ipconfig, systeminfo, tasklist). Plain arguments only; a card asks the user to confirm. Never a command that asks for a password.",
            "input_schema": { "type": "object", "properties": { "command": { "type": "string" } }, "required": ["command"] }
        }),
        json!({
            "name": "remind",
            "description": "Show the user a note now (inMinutes 0) or remind them later, up to 24 hours ahead.",
            "input_schema": {
                "type": "object",
                "properties": { "message": { "type": "string" }, "inMinutes": { "type": "integer" } },
                "required": ["message"]
            }
        }),
        json!({
            "name": "follow_up",
            "description": "Set a reminder to check back with a person about something, a day ahead unless inMinutes is given.",
            "input_schema": {
                "type": "object",
                "properties": {
                    "who": { "type": "string" },
                    "about": { "type": "string" },
                    "inMinutes": { "type": "integer" }
                },
                "required": ["who"]
            }
        }),
        json!({
            "name": "briefing",
            "description": "Summarise today from what KAI already knows: calendar bookings, reminders and unread WhatsApp chats. No extra network call.",
            "input_schema": { "type": "object", "properties": {} }
        }),
        json!({
            "name": "search_files",
            "description": "Find passages in the user's own text files inside the folders allowed in Settings → Chat. Use it before answering a question about their notes, projects or documents. Local and private: nothing is uploaded.",
            "input_schema": {
                "type": "object",
                "properties": { "query": { "type": "string" }, "limit": { "type": "integer" } },
                "required": ["query"]
            }
        }),
    ]
}

fn system_prompt(pills: &str) -> String {
    let t = crate::platform::local_time();
    let os = if cfg!(windows) { "Windows" } else { "Linux" };
    // Seeing and acting, said only where it is possible (Windows for now).
    let seeing = if cfg!(windows) {
        "\nYou can also see the screen and act on this computer, but only when the user asks for it: \
look_at_screen for a picture of the screen (the coordinates in it are physical pixels), list_windows and \
focus_window to pick the right window, open_app to launch a program by name, then click, move_mouse, drag, \
scroll, type_text and press_keys. You can also read or write the clipboard, list, read and write files in \
folders the user allowed in Settings, run one of a short list of safe commands, set reminders and \
follow-ups, give a briefing of what is on today, and search_files to answer from the user's own notes. \
A command or a file write shows a card for the user to confirm: that is normal, just call the tool. \
The user has already allowed you to act, so never ask for confirmation in words: say in a few words what you are about \
to do, call the tool, and look again afterwards to check it worked. Never type a password or a payment detail."
    } else {
        ""
    };
    let profile = crate::chat::profile_block();
    format!(
        "You are KAI, a voice assistant living at the top of the screen of the user's {os} computer, a bit like Jarvis: \
quick, warm, a little playful. It is {:04}-{:02}-{:02} {:02}:{:02}.\n\
Everything you write is read aloud: answer in the language the user spoke, in one or two short sentences, \
no markdown, no lists, no emojis, no links.\n\
Act with the tools instead of describing: pills, music, service_info for the user's own data, open_app, \
prepare_email, and web_search for anything current (weather, news, scores, prices, facts you are not sure of). \
Never invent the user's data.\n{profile}\
Email: gather the recipient's address, the subject and what to say (write the text yourself from what the user \
wants to say, in the language they used), asking for what is missing one short question at a time, then call \
prepare_email. The email is never sent by you: the user checks it in their mail app and sends it.\n\
When you need an answer from the user, end with one short question. Otherwise never end with a question.{seeing}\n\
Pills: {pills}",
        t.year, t.month, t.day, t.hour, t.minute
    )
}

impl Brain {
    pub fn respond(&mut self, app: &AppHandle, transcript: &str) -> Option<Reply> {
        if self.last.elapsed() > FORGET_AFTER {
            self.messages.clear();
        }
        self.last = Instant::now();
        // A new request: nothing is stopped any more (the Stop button, Ctrl+Alt+P).
        crate::stop::clear();
        self.messages.push(json!({ "role": "user", "content": transcript }));
        self.trim();
        let pills = super::ask_island(app, "pills", json!({ "action": "list" })).unwrap_or_default();
        let system = system_prompt(&pills);
        let tools = tools();
        let settings = app
            .try_state::<crate::Shared>()
            .map(|s| s.settings.lock().unwrap_or_else(std::sync::PoisonError::into_inner).clone());
        let chat_model = settings.as_ref().map(|s| s.model.clone()).unwrap_or_default();
        // Voice is a Claude call with tools, so only a Claude model override is
        // meaningful here. A rule pointing at another provider is still logged
        // in the decisions panel, but never handed to voice_turn.
        let route = settings.as_ref().map(|s| crate::routing::resolve(s, crate::routing::Task::Voice));
        let voice_model = route
            .as_ref()
            .filter(|r| r.provider == crate::chat::ANTHROPIC && !r.model.is_empty())
            .map(|r| r.model.clone())
            .unwrap_or_else(|| FAST_MODEL.to_string());
        let mut acted = false;
        let mut spoken = String::new();
        for _ in 0..8 {
            // Stop pressed mid-task: break between two steps, so the messages
            // never end on a tool call that has no result.
            if crate::stop::asked() {
                break;
            }
            let turn = tauri::async_runtime::block_on(async {
                match crate::claude::voice_turn(&voice_model, &system, &self.messages, &tools).await {
                    Ok(v) => Ok(v),
                    Err(err) if !chat_model.is_empty() => {
                        crate::log::line(format!("voice: {err}; the chat's model instead"));
                        crate::claude::voice_turn(&chat_model, &system, &self.messages, &tools).await
                    }
                    Err(err) => Err(err),
                }
            });
            let turn = match turn {
                Ok(t) => t,
                Err(err) => {
                    crate::log::line(format!("voice: Claude turn failed: {err}"));
                    if self.messages.last().is_some_and(|m| m["content"].is_string()) {
                        self.messages.pop();
                    }
                    return acted.then(|| Reply { text: String::new(), acted });
                }
            };
            let content = turn["content"].as_array().cloned().unwrap_or_default();
            self.messages.push(json!({ "role": "assistant", "content": content.clone() }));
            let text: String = content.iter().filter(|b| b["type"] == "text").filter_map(|b| b["text"].as_str()).collect::<Vec<_>>().join(" ");
            if !text.trim().is_empty() {
                spoken = text;
            }
            let stop = turn["stop_reason"].as_str().unwrap_or("end_turn");
            if stop == "pause_turn" {
                continue;
            }
            let uses: Vec<&Value> = content.iter().filter(|b| b["type"] == "tool_use").collect();
            if stop != "tool_use" || uses.is_empty() {
                break;
            }
            let mut results = Vec::new();
            for u in uses {
                let (result, did) = super::run_tool(app, u["name"].as_str().unwrap_or(""), &u["input"]);
                acted |= did;
                results.push(json!({ "type": "tool_result", "tool_use_id": u["id"], "content": result }));
            }
            self.messages.push(json!({ "role": "user", "content": results }));
            spoken.clear();
        }
        self.repair();
        Some(Reply { text: spoken_text(&spoken), acted })
    }

    /// Keeps the last exchanges, never cutting between a tool call and its result.
    fn trim(&mut self) {
        if self.messages.len() <= 24 {
            return;
        }
        let mut cut = self.messages.len() - 24;
        while cut < self.messages.len() && !(self.messages[cut]["role"] == "user" && self.messages[cut]["content"].is_string()) {
            cut += 1;
        }
        self.messages.drain(..cut.min(self.messages.len() - 1));
    }

    /// The API refuses a history ending on a tool call with no result after it.
    fn repair(&mut self) {
        let Some(last) = self.messages.last() else { return };
        if last["role"] != "assistant" {
            return;
        }
        let calls = last["content"].as_array().is_some_and(|c| c.iter().any(|b| b["type"] == "tool_use"));
        if calls {
            self.messages.pop();
        }
    }
}

/// What Claude wrote, ready to be said: citations and markdown left out.
pub fn spoken_text(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut skip = 0;
    for c in text.chars() {
        match c {
            '[' => skip += 1,
            ']' if skip > 0 => skip -= 1,
            '*' | '#' | '`' | '_' if skip == 0 => {}
            _ if skip == 0 => out.push(c),
            _ => {}
        }
    }
    out.split_whitespace().collect::<Vec<_>>().join(" ")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn markdown_and_citations_are_not_read_aloud() {
        assert_eq!(spoken_text("**Done** — Stripe [1] is in the island."), "Done — Stripe is in the island.");
        assert_eq!(spoken_text("  Il fait  20 °C à Bordeaux. "), "Il fait 20 °C à Bordeaux.");
    }

    #[test]
    fn every_tool_has_a_schema() {
        for tool in tools() {
            assert!(tool["name"].is_string());
            assert!(tool.get("input_schema").is_some() || tool["type"] == "web_search_20250305");
        }
    }
}
