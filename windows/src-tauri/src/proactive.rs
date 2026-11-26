// Proactivity: one short briefing each morning, made only from data KAI
// already has on this computer. No extra network call, no message sent to anyone.
//
// Windows first, like the agent it belongs to. The note arrives as the island's
// existing card, the same way a reminder does.

use std::path::PathBuf;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::{AppHandle, Manager};

const TICK: Duration = Duration::from_secs(60);

#[derive(Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct State {
    /// Local date "YYYY-MM-DD" of the last briefing shown.
    #[serde(default)]
    last_date: String,
}

fn state_path() -> PathBuf {
    crate::settings::config_dir().join("briefing.json")
}

fn load_state() -> State {
    std::fs::read(state_path()).ok()
        .and_then(|bytes| serde_json::from_slice(&bytes).ok())
        .unwrap_or_default()
}

fn save_state(state: &State) {
    let path = state_path();
    if let Some(dir) = path.parent() {
        if crate::platform::ensure_private_dir(dir).is_err() { return; }
    }
    let bytes = serde_json::to_vec(state).unwrap_or_default();
    let temp = path.with_extension("json.tmp");
    if std::fs::write(&temp, bytes).is_ok() {
        let _ = std::fs::rename(&temp, &path);
    }
}

/// Called once at launch. Checks once a minute; a bad clock or a closed app
/// simply means no briefing that day, never two.
pub fn start(app: &AppHandle) {
    let app = app.clone();
    std::thread::spawn(move || loop {
        std::thread::sleep(TICK);
        let (enabled, wanted, local) = {
            let Some(shared) = app.try_state::<crate::Shared>() else { continue };
            let settings = shared.settings.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
            (settings.briefing_enabled, settings.briefing_time.clone(), crate::platform::local_time())
        };
        if !enabled || !matches_time(&wanted, local.hour, local.minute) { continue; }
        let date = format!("{:04}-{:02}-{:02}", local.year, local.month, local.day);
        if load_state().last_date == date { continue; }
        let text = briefing_text(&app);
        crate::desktools::notice(&app, "Your morning briefing", text);
        save_state(&State { last_date: date });
    });
}

/// "08:00" → hours and minutes. Anything else never fires, so a typo in
/// Settings cannot turn the briefing into a per-minute spam.
fn matches_time(raw: &str, hour: u32, minute: u32) -> bool {
    let mut parts = raw.trim().split(':');
    let (Some(h), Some(m), None) = (parts.next(), parts.next(), parts.next()) else { return false };
    let (Ok(h), Ok(m)) = (h.parse::<u32>(), m.parse::<u32>()) else { return false };
    h < 24 && m < 60 && h == hour && m == minute
}

/// The note itself, also used by the agent's `briefing` tool when the user
/// asks "what's on today?". Every source is local or an integration already
/// configured by the user.
pub fn briefing_text(app: &AppHandle) -> String {
    let local = crate::platform::local_time();
    let owner = crate::identity::first_name().unwrap_or("there");
    let mut lines = Vec::new();

    let calls = calls_today(app, local.day, local.month);
    if !calls.is_empty() {
        lines.push(format!("Calls today: {}.", calls.join(", ")));
    }
    let reminders = crate::desktools::reminders_today();
    if reminders > 0 {
        lines.push(format!("{reminders} reminder{} on your list today.", if reminders == 1 { "" } else { "s" }));
    }
    let unread = crate::whatsapp::unread_chats();
    if unread > 0 {
        lines.push(format!("{unread} WhatsApp conversation{} waiting.", if unread == 1 { "" } else { "s" }));
    }
    if lines.is_empty() {
        lines.push("Nothing on the calendar and nothing to follow up — enjoy the quiet.".into());
    }
    format!("{}, {owner}. {}", greeting(local.hour), lines.join(" "))
}

/// The scheduled note is a morning one, but the `briefing` tool can be called
/// at any hour; a 9 pm "Good morning" would feel broken.
fn greeting(hour: u32) -> &'static str {
    match hour {
        5..=11 => "Good morning",
        12..=17 => "Good afternoon",
        _ => "Good evening",
    }
}

/// The island already holds the Cal.com card with the next bookings. Reading
/// it back costs no request; the card keeps only titles and times, no notes.
fn calls_today(app: &AppHandle, day: u32, month: u32) -> Vec<String> {
    let Some(text) = crate::voice::ask_island(app, "info", serde_json::json!({})) else { return Vec::new() };
    let Ok(info) = serde_json::from_str::<Value>(&text) else { return Vec::new() };
    let today = format!("{:02}/{:02}", day, month);
    let mut out = Vec::new();
    for card in info["services"].as_array().into_iter().flatten() {
        let service = card["service"].as_str().unwrap_or("").to_ascii_lowercase();
        if !service.contains("cal.com") { continue; }
        for item in card["items"].as_array().into_iter().flatten().take(3) {
            let label = item["label"].as_str().unwrap_or("").trim();
            let when = item["detail"].as_str().unwrap_or("");
            if label.is_empty() || !when.starts_with(&today) { continue; }
            let time = when.get(6..).unwrap_or("").trim();
            out.push(if time.is_empty() { label.to_string() } else { format!("{label} at {time}") });
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_well_formed_local_time_matches_once() {
        assert!(matches_time("08:00", 8, 0));
        assert!(matches_time(" 21:30 ", 21, 30));
        assert!(!matches_time("08:00", 8, 1));
        assert!(!matches_time("24:00", 0, 0));
        assert!(!matches_time("08:60", 8, 0));
        assert!(!matches_time("8", 8, 0));
        assert!(!matches_time("08:00:00", 8, 0));
    }

    #[test]
    fn the_greeting_follows_the_hour() {
        assert_eq!(greeting(8), "Good morning");
        assert_eq!(greeting(13), "Good afternoon");
        assert_eq!(greeting(21), "Good evening");
    }
}
