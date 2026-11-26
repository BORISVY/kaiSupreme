//! KAI's focus: a Pomodoro clock, quiet hours and meeting detection.
//!
//! Everything lives in `kai-focus.json` on this computer. There is no network,
//! no microphone, no secret and no background timer: the webview reads the
//! wall clock when the island is open and Rust only answers commands. An
//! overdue phase is caught up on the next read, not by a poller.

use std::path::PathBuf;
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use tauri::WebviewWindow;

const DEFAULT_WORK: u8 = 25;
const DEFAULT_BREAK: u8 = 5;
const DEFAULT_START: &str = "22:00";
const DEFAULT_END: &str = "07:00";
const MINUTE_MS: i64 = 60_000;

/// The clock is stored as an absolute `endsAt` while running and as
/// `remainingMs` while paused, so no interval has to stay alive.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct PomodoroState {
    pub phase: String,
    pub running: bool,
    pub ends_at: i64,
    pub remaining_ms: i64,
    pub work_minutes: u8,
    pub break_minutes: u8,
}

impl Default for PomodoroState {
    fn default() -> Self {
        Self {
            phase: "work".into(),
            running: false,
            ends_at: 0,
            remaining_ms: DEFAULT_WORK as i64 * MINUTE_MS,
            work_minutes: DEFAULT_WORK,
            break_minutes: DEFAULT_BREAK,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct QuietHours {
    pub enabled: bool,
    pub start: String,
    pub end: String,
}

impl Default for QuietHours {
    fn default() -> Self {
        Self { enabled: false, start: DEFAULT_START.into(), end: DEFAULT_END.into() }
    }
}

/// A completed work phase, for the local weekly total. No user or app name.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct FocusSession {
    /// Unix ms when the work phase ended.
    pub ended_at: i64,
    pub minutes: u8,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct FocusState {
    pub pomodoro: PomodoroState,
    pub quiet_hours: QuietHours,
    pub meeting_detection: bool,
    #[serde(default)]
    pub sessions: Vec<FocusSession>,
}

/// Every field is optional: the page sends only what the user just changed.
#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct FocusUpdate {
    pub action: Option<String>,
    pub work_minutes: Option<u8>,
    pub break_minutes: Option<u8>,
    pub quiet_enabled: Option<bool>,
    pub quiet_start: Option<String>,
    pub quiet_end: Option<String>,
    pub meeting_detection: Option<bool>,
}

fn path() -> PathBuf {
    crate::platform::config_dir().join("kai-focus.json")
}

fn now_ms() -> i64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as i64).unwrap_or(0)
}

/// Only the island and Settings may read or write focus preferences.
fn allowed(window: &WebviewWindow) -> Result<(), String> {
    let label = window.label();
    if label == crate::island::WINDOW_LABEL || label == crate::HUB_LABEL {
        Ok(())
    } else {
        Err(format!("KAI focus is not available in {label}"))
    }
}

fn clean_minutes(value: Option<u8>, fallback: u8) -> u8 {
    value.filter(|m| (1..=120).contains(m)).unwrap_or(fallback)
}

fn clean_phase(raw: &str) -> &'static str {
    if raw == "break" { "break" } else { "work" }
}

fn clean_time(raw: Option<String>, fallback: &str) -> String {
    let Some(value) = raw else { return fallback.into() };
    let b = value.as_bytes();
    if b.len() == 5
        && b[2] == b':'
        && b[..2].iter().all(u8::is_ascii_digit)
        && b[3..].iter().all(u8::is_ascii_digit)
    {
        let hour = (b[0] - b'0') * 10 + (b[1] - b'0');
        let minute = (b[3] - b'0') * 10 + (b[4] - b'0');
        if hour < 24 && minute < 60 {
            return value;
        }
    }
    fallback.into()
}

fn phase_ms(p: &PomodoroState) -> i64 {
    let minutes = if p.phase == "break" { p.break_minutes } else { p.work_minutes };
    minutes as i64 * MINUTE_MS
}

fn tidy(state: &mut FocusState) {
    let p = &mut state.pomodoro;
    p.phase = clean_phase(&p.phase).into();
    p.work_minutes = clean_minutes(Some(p.work_minutes), DEFAULT_WORK);
    p.break_minutes = clean_minutes(Some(p.break_minutes), DEFAULT_BREAK);
    p.remaining_ms = p.remaining_ms.clamp(0, phase_ms(p));
    if !p.running {
        p.ends_at = 0;
    }
    state.quiet_hours.start = clean_time(Some(state.quiet_hours.start.clone()), DEFAULT_START);
    state.quiet_hours.end = clean_time(Some(state.quiet_hours.end.clone()), DEFAULT_END);
    // A week is all the UI shows; keep eight days so the local file stays small.
    let cutoff = now_ms() - 8 * 24 * 60 * MINUTE_MS;
    state.sessions.retain(|s| s.ended_at >= cutoff && s.ended_at <= now_ms() + MINUTE_MS);
    state.sessions.truncate(200);
}

/// A phase that elapsed while nobody looked moves on at the next read. One
/// step is enough: long absences start the current phase from now, never a
/// burst of catch-up ticks.
fn advance_overdue(state: &mut FocusState, now: i64) -> bool {
    let p = &mut state.pomodoro;
    if !p.running || p.ends_at > now {
        return false;
    }
    let completed_work = p.phase == "work";
    let work_minutes = p.work_minutes;
    let next = if p.phase == "break" { "work" } else { "break" };
    p.phase = next.into();
    p.remaining_ms = phase_ms(p);
    p.ends_at = now.saturating_add(p.remaining_ms);
    if completed_work {
        state.sessions.push(FocusSession { ended_at: now, minutes: work_minutes });
    }
    true
}

fn apply_action(state: &mut FocusState, action: &str, now: i64) {
    let p = &mut state.pomodoro;
    match action {
        "start" | "resume" => {
            if p.remaining_ms <= 0 {
                p.remaining_ms = phase_ms(p);
            }
            if !p.running {
                p.running = true;
                p.ends_at = now.saturating_add(p.remaining_ms);
            }
        }
        "pause" => {
            if p.running {
                p.remaining_ms = p.ends_at.saturating_sub(now).max(0);
                p.running = false;
                p.ends_at = 0;
            }
        }
        "reset" => {
            p.running = false;
            p.ends_at = 0;
            p.remaining_ms = phase_ms(p);
        }
        "skip" => {
            p.phase = if p.phase == "break" { "work" } else { "break" }.into();
            p.remaining_ms = phase_ms(p);
            p.ends_at = if p.running { now.saturating_add(p.remaining_ms) } else { 0 };
        }
        _ => {}
    }
}

/// Known desktop meeting apps. No title, calendar, microphone or account is
/// ever read; a browser tab is deliberately not guessed at.
fn meeting_app(id: &str, name: &str) -> bool {
    let app = format!("{id} {name}").to_ascii_lowercase();
    const MARKERS: [&str; 8] = [
        "teams", "ms-teams", "zoom", "webex", "skype", "whereby", "google meet", "huddle",
    ];
    MARKERS.iter().any(|marker| app.contains(marker))
}

fn strip_bom(bytes: &[u8]) -> &[u8] {
    bytes.strip_prefix(&[0xef, 0xbb, 0xbf]).unwrap_or(bytes)
}

pub fn load_from(file: &std::path::Path) -> FocusState {
    let mut state = std::fs::read(file)
        .ok()
        .and_then(|bytes| serde_json::from_slice::<FocusState>(strip_bom(&bytes)).ok())
        .unwrap_or_default();
    tidy(&mut state);
    state
}

pub fn save_to(file: &std::path::Path, state: &FocusState) -> std::io::Result<()> {
    let Some(dir) = file.parent() else {
        return Err(std::io::Error::new(std::io::ErrorKind::InvalidInput, "no parent folder"));
    };
    crate::platform::ensure_private_dir(dir)?;
    let json = serde_json::to_vec_pretty(state).map_err(std::io::Error::other)?;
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

fn load() -> FocusState {
    load_from(&path())
}

fn save(state: &FocusState) {
    if let Err(err) = save_to(&path(), state) {
        crate::log::line(format!("kai-focus: could not save kai-focus.json: {err}"));
    }
}

#[tauri::command]
pub fn kai_focus_state(window: WebviewWindow) -> Result<FocusState, String> {
    allowed(&window)?;
    let mut state = load();
    let before = state.clone();
    advance_overdue(&mut state, now_ms());
    if state != before {
        save(&state);
    }
    Ok(state)
}

#[tauri::command]
pub fn kai_focus_update(window: WebviewWindow, update: FocusUpdate) -> Result<FocusState, String> {
    allowed(&window)?;
    let mut state = load();
    if let Some(minutes) = update.work_minutes {
        state.pomodoro.work_minutes = clean_minutes(Some(minutes), DEFAULT_WORK);
    }
    if let Some(minutes) = update.break_minutes {
        state.pomodoro.break_minutes = clean_minutes(Some(minutes), DEFAULT_BREAK);
    }
    if let Some(on) = update.quiet_enabled {
        state.quiet_hours.enabled = on;
    }
    if let Some(time) = update.quiet_start {
        state.quiet_hours.start = clean_time(Some(time), DEFAULT_START);
    }
    if let Some(time) = update.quiet_end {
        state.quiet_hours.end = clean_time(Some(time), DEFAULT_END);
    }
    if let Some(on) = update.meeting_detection {
        state.meeting_detection = on;
    }
    tidy(&mut state);
    let now = now_ms();
    advance_overdue(&mut state, now);
    if let Some(action) = update.action {
        apply_action(&mut state, &action, now);
    }
    tidy(&mut state);
    save(&state);
    Ok(state)
}

#[tauri::command]
pub fn kai_meeting_visible(window: WebviewWindow) -> Result<bool, String> {
    if window.label() != crate::island::WINDOW_LABEL {
        return Err(format!("Meeting detection is not available in {}", window.label()));
    }
    Ok(crate::flow::os::foreground_app().is_some_and(|(id, name)| meeting_app(&id, &name)))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn scratch(name: &str) -> PathBuf {
        std::env::temp_dir().join(format!("kai-focus-{}-{name}.json", std::process::id()))
    }

    #[test]
    fn invalid_times_and_minutes_fall_back_to_safe_defaults() {
        assert_eq!(clean_time(Some("07:05".into()), DEFAULT_START), "07:05");
        assert_eq!(clean_time(Some("25:00".into()), DEFAULT_START), DEFAULT_START);
        assert_eq!(clean_time(Some("7:5".into()), DEFAULT_START), DEFAULT_START);
        assert_eq!(clean_minutes(Some(0), DEFAULT_WORK), DEFAULT_WORK);
        assert_eq!(clean_minutes(Some(121), DEFAULT_WORK), DEFAULT_WORK);
        assert_eq!(clean_minutes(Some(50), DEFAULT_WORK), 50);
    }

    #[test]
    fn pomo_actions_use_an_absolute_end_and_keep_the_remaining_time_on_pause() {
        let mut state = FocusState::default();
        apply_action(&mut state, "start", 1_000);
        assert!(state.pomodoro.running);
        assert_eq!(state.pomodoro.ends_at, 1_000 + 25 * MINUTE_MS);
        apply_action(&mut state, "pause", 1_000 + 10 * MINUTE_MS);
        assert!(!state.pomodoro.running);
        assert_eq!(state.pomodoro.ends_at, 0);
        assert_eq!(state.pomodoro.remaining_ms, 15 * MINUTE_MS);
        apply_action(&mut state, "resume", 9_000_000);
        assert_eq!(state.pomodoro.ends_at, 9_000_000 + 15 * MINUTE_MS);
        apply_action(&mut state, "skip", 9_000_000);
        assert_eq!(state.pomodoro.phase, "break");
        assert_eq!(state.pomodoro.remaining_ms, 5 * MINUTE_MS);
        apply_action(&mut state, "reset", 9_000_000);
        assert!(!state.pomodoro.running);
        assert_eq!(state.pomodoro.remaining_ms, 5 * MINUTE_MS);
    }

    #[test]
    fn an_overdue_phase_moves_on_at_the_next_read_without_a_timer() {
        let mut state = FocusState::default();
        apply_action(&mut state, "start", 0);
        assert!(advance_overdue(&mut state, 25 * MINUTE_MS));
        assert_eq!(state.pomodoro.phase, "break");
        assert_eq!(state.pomodoro.ends_at, 25 * MINUTE_MS + 5 * MINUTE_MS);
        assert_eq!(state.sessions.len(), 1, "one completed work phase is recorded locally");
        assert_eq!(state.sessions[0].ended_at, 25 * MINUTE_MS);
        assert_eq!(state.sessions[0].minutes, 25);
        assert!(!advance_overdue(&mut state, 25 * MINUTE_MS + MINUTE_MS));
    }

    #[test]
    fn meeting_detection_only_names_known_desktop_apps() {
        assert!(meeting_app("ms-teams", "Microsoft Teams"));
        assert!(meeting_app("zoom", "Zoom"));
        assert!(meeting_app("chrome", "Webex"));
        assert!(meeting_app("firefox", "Google Meet"));
        assert!(!meeting_app("code", "main.rs — Visual Studio Code"));
        assert!(!meeting_app("explorer", "Documents"));
    }

    #[test]
    fn focus_preferences_survive_a_round_trip_and_a_bad_file_starts_clean() {
        let file = scratch("roundtrip");
        let mut state = FocusState::default();
        state.quiet_hours.enabled = true;
        state.quiet_hours.start = "23:30".into();
        state.meeting_detection = true;
        save_to(&file, &state).unwrap();
        assert_eq!(load_from(&file), state);
        std::fs::write(&file, b"{not json").unwrap();
        assert_eq!(load_from(&file), FocusState::default());
        let _ = std::fs::remove_file(&file);
    }
}
