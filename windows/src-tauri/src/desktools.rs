// The agent's desktop powers: the clipboard, files in folders the user allowed,
// a short allowlist of commands (each one still shows a card), and reminders.
//
// Windows first, like the rest of the agent's hands. Nothing here runs a shell:
// `Command::new` gets a program and separate arguments, so a semicolon or a pipe
// in what the model wrote is just a strange filename, never a second command.

use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::mpsc;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::{AppHandle, Emitter, Manager, WebviewWindow};

/// Cap for a file the agent reads into a prompt: long files drown the answer.
const MAX_FILE: usize = 2 * 1024 * 1024;
/// Cap for what a command prints back.
const MAX_OUTPUT: usize = 32 * 1024;
/// Longest reminder the card can show.
const MAX_REMINDER: usize = 500;
/// How often the reminder thread looks at the clock.
const TICK: Duration = Duration::from_secs(10);

/// Programs the model may ask to run. Nothing that interprets a command string
/// (`cmd`, `powershell`, `bash`, `sh`) is here: that would defeat the allowlist.
const COMMANDS: &[&str] = &[
    "git", "python", "py", "node", "npm", "npx", "code", "explorer", "notepad", "calc",
    "where", "whoami", "ipconfig", "systeminfo", "tasklist",
];

/// Names that are never read or written, whatever folder the user allowed.
const SECRET_FILES: &[&str] = &[
    ".env", "id_rsa", "id_dsa", "id_ecdsa", "id_ed25519", "credentials", "secrets", ".npmrc",
    ".netrc", ".kdbx", "settings.json", "whatsapp.json",
];
const SECRET_EXTENSIONS: &[&str] = &["pem", "pfx", "p12", "key", "ppk", "kdbx"];

// ── Clipboard ─────────────────────────────────────────────────────────────────

/// Plain text on the clipboard, if there is any.
pub fn clipboard_text() -> Option<String> {
    crate::flow::paste::read()
}

/// Copies text with KAI's own clipboard helper (kept out of clipboard history).
pub fn set_clipboard(text: &str) -> Result<(), String> {
    if sensitive(text) {
        return Err("I won't put a password or a payment detail on the clipboard.".into());
    }
    if text.len() > MAX_FILE {
        return Err("That text is too long for the clipboard.".into());
    }
    if crate::flow::paste::copy(text) {
        Ok(())
    } else {
        Err("The clipboard refused the text.".into())
    }
}

// ── Files, only under a folder the user allowed ───────────────────────────────

/// The folders from Settings, expanded and canonicalized. A drive root is never
/// accepted: allowing `C:\` would be the same as allowing every folder there is.
pub(crate) fn roots(app: &AppHandle) -> Vec<PathBuf> {
    let Some(shared) = app.try_state::<crate::Shared>() else { return Vec::new() };
    let folders = shared.settings.lock().unwrap_or_else(std::sync::PoisonError::into_inner).agent_folders.clone();
    folders.iter().filter_map(|f| clean_root(f)).collect()
}

/// One path the user typed → an absolute folder KAI may use.
fn clean_root(raw: &str) -> Option<PathBuf> {
    let expanded = expand(raw.trim());
    if expanded.is_empty() { return None; }
    let path = std::fs::canonicalize(&expanded).ok()?;
    if is_root(&path) || !path.is_dir() { return None; }
    Some(path)
}

/// `~` and `%USERPROFILE%` make the folders easy to enter by hand.
fn expand(raw: &str) -> String {
    let raw = raw.trim().trim_matches('"');
    let home = std::env::var("USERPROFILE").unwrap_or_default();
    if raw == "~" { return home; }
    if let Some(rest) = raw.strip_prefix("~/").or_else(|| raw.strip_prefix("~\\")) {
        return format!("{home}\\{}", rest.replace('/', "\\"));
    }
    raw.replace("%USERPROFILE%", &home)
}

fn is_root(path: &Path) -> bool {
    let printable = path.to_string_lossy();
    let mut trimmed = printable.trim_start_matches("\\\\?\\");
    while trimmed.len() > 1 && (trimmed.ends_with('\\') || trimmed.ends_with('/')) {
        trimmed = &trimmed[..trimmed.len() - 1];
    }
    (trimmed.len() == 2 && trimmed.ends_with(':')) || trimmed.is_empty()
}

/// `path` is inside one of `roots`, or is that folder itself. Both are already
/// canonicalized, so `..` and junctions cannot smuggle a file past the check.
fn under(path: &Path, roots: &[PathBuf]) -> bool {
    roots.iter().any(|root| path == root || path.starts_with(root))
}

/// A path the tool may touch: inside an allowed folder, not a secret file.
fn allowed(app: &AppHandle, raw: &str) -> Result<PathBuf, String> {
    if raw.trim().is_empty() { return Err("Give me a path inside a folder you allowed in Settings.".into()); }
    if raw.len() > 1024 { return Err("That path is too long.".into()); }
    let expanded = expand(raw);
    let deny = || "That path is outside a folder you allowed in Settings.".to_string();
    let path = match std::fs::canonicalize(&expanded) {
        Ok(p) => p,
        Err(_) => {
            // A file that does not exist yet: canonicalize its parent instead.
            let proposed = Path::new(&expanded);
            let parent = proposed.parent().ok_or_else(deny)?;
            let real = std::fs::canonicalize(parent).map_err(|_| deny())?;
            let name = proposed.file_name().ok_or_else(deny)?;
            real.join(name)
        }
    };
    let roots = roots(app);
    if !under(&path, &roots) {
        return Err("That path is outside a folder you allowed in Settings.".into());
    }
    if secret_file(&path) {
        return Err("I won't touch a key, credential or secret file.".into());
    }
    Ok(path)
}

pub(crate) fn secret_file(path: &Path) -> bool {
    let name = path.file_name().and_then(|n| n.to_str()).unwrap_or("").to_ascii_lowercase();
    let base = name.split('.').next().unwrap_or("");
    let ext = path.extension().and_then(|e| e.to_str()).unwrap_or("").to_ascii_lowercase();
    SECRET_FILES.iter().any(|s| name == *s || base == *s)
        || SECRET_EXTENSIONS.contains(&ext.as_str())
}

/// A short listing for the model: names, kinds and sizes, never file contents.
pub fn list_folder(app: &AppHandle, raw: &str) -> Result<Value, String> {
    let path = allowed(app, raw)?;
    if !path.is_dir() { return Err("That is not a folder.".into()); }
    let mut rows = Vec::new();
    for entry in std::fs::read_dir(&path).map_err(|e| e.to_string())?.flatten().take(200) {
        let name = entry.file_name().to_string_lossy().to_string();
        let kind = entry.file_type().map(|t| if t.is_dir() { "folder" } else { "file" }).unwrap_or("file");
        let size = entry.metadata().map(|m| m.len()).unwrap_or(0);
        rows.push(serde_json::json!({ "name": name, "kind": kind, "size": size }));
    }
    Ok(serde_json::json!(rows))
}

/// Reads a text file the user allowed. Binary files are refused, not guessed at.
pub fn read_file(app: &AppHandle, raw: &str) -> Result<String, String> {
    let path = allowed(app, raw)?;
    if !path.is_file() { return Err("That is not a file.".into()); }
    let bytes = std::fs::read(&path).map_err(|e| e.to_string())?;
    if bytes.len() > MAX_FILE { return Err("That file is too big to read into a reply.".into()); }
    if bytes.contains(&0) { return Err("That looks like a binary file, not text.".into()); }
    Ok(String::from_utf8_lossy(&bytes).into_owned())
}

/// Writes a text file under an allowed folder. Plain `fs::write`, no shell.
pub fn write_file(app: &AppHandle, raw: &str, text: &str) -> Result<(), String> {
    let path = allowed(app, raw)?;
    if path.is_dir() { return Err("That is a folder, not a file.".into()); }
    if text.len() > MAX_FILE { return Err("That text is too long to write.".into()); }
    if sensitive(text) { return Err("I won't write a password or a payment detail to a file.".into()); }
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        // The parent may have been created just now: it must still be allowed.
        let real = std::fs::canonicalize(parent).map_err(|e| e.to_string())?;
        if !under(&real, &roots(app)) { return Err("That path is outside a folder you allowed in Settings.".into()); }
    }
    std::fs::write(&path, text).map_err(|e| e.to_string())
}

// ── Commands: allowlisted, separated, always shown on a card ──────────────────

/// Splits the model's line into a program and plain arguments. Quotes are just
/// grouping for paths with spaces; no shell ever sees the result.
fn parse_command(line: &str) -> Result<(String, Vec<String>), String> {
    let mut parts = Vec::new();
    let mut word = String::new();
    let mut quote: Option<char> = None;
    for c in line.trim().chars() {
        match c {
            '"' | '\'' => {
                if quote == Some(c) { quote = None; }
                else if quote.is_none() { quote = Some(c); }
                else { word.push(c); }
            }
            c if c.is_whitespace() && quote.is_none() => {
                if !word.is_empty() { parts.push(std::mem::take(&mut word)); }
            }
            c => word.push(c),
        }
    }
    if !word.is_empty() { parts.push(word); }
    let Some(program) = parts.first().map(|s| s.to_ascii_lowercase()) else {
        return Err("Which command? Give me its name.".into());
    };
    if !COMMANDS.contains(&program.as_str()) {
        return Err("That command is not on KAI's short allowlist.".into());
    }
    for arg in &parts[1..] {
        if !safe_arg(arg) {
            return Err("I won't run a command with that argument.".into());
        }
    }
    Ok((program, parts.into_iter().skip(1).collect()))
}

/// A single argument: no shell metacharacters, no `..`, nothing that looks like
/// a password. A path with spaces is fine; `>`, `|`, `$` and backticks are not.
fn safe_arg(arg: &str) -> bool {
    if arg.is_empty() || arg.len() > 512 { return false; }
    if arg.contains("..") || sensitive(arg) { return false; }
    arg.chars().all(|c| {
        c.is_ascii_alphanumeric() || matches!(c, ' ' | '-' | '_' | '.' | '/' | '\\' | ':' | '@' | '+' | '=' | ',')
            || (c as u32) > 127 // accents in file names
    })
}

/// Runs an allowlisted command. Unlike the other acting tools this **always**
/// shows a card, even with `ASK_BEFORE_ACTING` off: a shell-adjacent action is
/// where a second look is worth one click.
pub fn run_command(app: &AppHandle, line: &str) -> (Value, bool) {
    let (program, args) = match parse_command(line) {
        Ok(v) => v,
        Err(err) => return (serde_json::json!(err), false),
    };
    if !crate::voice::confirm_action(app, "Run a command", &format!("Run {}.", clip(line))) {
        return (serde_json::json!("The user did not allow this command."), false);
    }
    let child = match Command::new(&program)
        .args(&args)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
    {
        Ok(c) => c,
        Err(err) => return (serde_json::json!(format!("Could not start {program}: {err}")), false),
    };
    let (tx, rx) = mpsc::channel();
    std::thread::spawn(move || {
        let _ = tx.send(child.wait_with_output());
    });
    let result = match rx.recv_timeout(Duration::from_secs(12)) {
        Ok(Ok(out)) => {
            let mut text = String::from_utf8_lossy(&out.stdout).into_owned();
            let errors = String::from_utf8_lossy(&out.stderr);
            if !errors.trim().is_empty() { text.push('\n'); text.push_str(&errors); }
            if text.len() > MAX_OUTPUT { text.truncate(MAX_OUTPUT); text.push_str("\n… (output cut)"); }
            if text.trim().is_empty() { "Done.".into() } else { text }
        }
        Ok(Err(err)) => format!("The command failed: {err}"),
        Err(_) => {
            // A GUI program (Notepad, VS Code) stays open until the user closes
            // it, so `wait` never returns. Leaving it alone is the right call:
            // killing it here would close what the user just asked to open.
            "The program is still running; I left it open.".into()
        }
    };
    (serde_json::json!(result), true)
}

// ── Reminders: a card at the right time ───────────────────────────────────────

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Reminder {
    id: String,
    message: String,
    /// Unix milliseconds.
    due: i64,
}

fn reminders_path() -> PathBuf {
    crate::settings::config_dir().join("reminders.json")
}

fn save_reminders(list: &[Reminder]) {
    let path = reminders_path();
    if let Some(dir) = path.parent() {
        if crate::platform::ensure_private_dir(dir).is_err() { return; }
    }
    let temp = path.with_extension("json.tmp");
    let Ok(bytes) = serde_json::to_vec_pretty(list) else { return };
    if std::fs::write(&temp, bytes).is_ok() {
        let _ = std::fs::rename(&temp, &path);
    }
}

fn load_reminders() -> Vec<Reminder> {
    let Ok(bytes) = std::fs::read(reminders_path()) else { return Vec::new() };
    serde_json::from_slice::<Vec<Reminder>>(&bytes).unwrap_or_default()
}

/// Pops a card on the island. The existing Allow/Deny card is used as a notice:
/// either click dismisses it, and nothing else is acted on.
fn fire(app: &AppHandle, message: String) {
    notice(app, "Reminder", message);
}

/// Puts a note on the island through the card that already ships. The card's
/// buttons dismiss it; nothing is acted on. Used by reminders and by the
/// proactive morning briefing.
pub fn notice(app: &AppHandle, title: &str, message: String) {
    let app = app.clone();
    let title = title.to_string();
    std::thread::spawn(move || {
        let _ = crate::voice::confirm_action(&app, &title, &message);
    });
}

/// A read-only heads-up: the plain note card, with no Allow/Deny buttons and
/// nothing to answer. Fire and forget — unlike `notice`, this never waits for a
/// click. The note is already saved and delivered before we get here; the card
/// is only the user's eyes.
pub fn note(app: &AppHandle, title: &str, message: String) {
    let _ = app.emit_to(
        crate::island::WINDOW_LABEL,
        "agent-note",
        serde_json::json!({ "title": title, "message": message }),
    );
}

/// How many saved reminders fall on the local day. Used by the morning briefing;
/// only a count comes out, never the reminder's text.
pub fn reminders_today() -> usize {
    let local = crate::platform::local_time();
    let elapsed = (local.hour as i64 * 3600 + local.minute as i64 * 60 + local.second as i64) * 1000;
    let midnight = crate::platform::now_ms() - elapsed;
    load_reminders().iter().filter(|r| r.due >= midnight && r.due < midnight + 86_400_000).count()
}

/// Loads saved reminders at launch and starts the clock. Called once from `run()`.
pub fn start(app: &AppHandle) {
    let now = crate::platform::now_ms();
    let mut keep = Vec::new();
    for reminder in load_reminders() {
        if reminder.due <= now {
            // Fired while KAI was closed: show it once if it is still fresh.
            if now - reminder.due < 12 * 60 * 60 * 1000 { fire(app, reminder.message); }
        } else {
            keep.push(reminder);
        }
    }
    save_reminders(&keep);

    let app = app.clone();
    std::thread::spawn(move || loop {
        std::thread::sleep(TICK);
        let now = crate::platform::now_ms();
        let list = load_reminders();
        let due: Vec<_> = list.iter().filter(|r| r.due <= now).cloned().collect();
        if due.is_empty() { continue; }
        for reminder in &due { fire(&app, reminder.message.clone()); }
        let left: Vec<_> = list.into_iter().filter(|r| r.due > now).collect();
        save_reminders(&left);
    });
}

/// Schedules one reminder. `minutes == 0` is an immediate notification.
pub fn remind(app: &AppHandle, message: &str, minutes: i64) -> Result<String, String> {
    let message = message.trim();
    if message.is_empty() { return Err("What should KAI remind you about?".into()); }
    if message.len() > MAX_REMINDER { return Err("That reminder is too long.".into()); }
    if sensitive(message) { return Err("I won't put a password or a payment detail in a reminder.".into()); }
    let minutes = minutes.clamp(0, 24 * 60);
    let when = crate::platform::now_ms() + minutes * 60_000;
    let mut list = load_reminders();
    let reminder = Reminder {
        id: format!("{}-{}", when, list.len()),
        message: message.to_string(),
        due: when,
    };
    if minutes == 0 {
        // Fire once, now: never leave it in the store for the next tick too.
        fire(app, reminder.message.clone());
    } else {
        list.push(reminder);
    }
    save_reminders(&list);
    Ok(if minutes == 0 {
        "Done — I'll show that now.".into()
    } else {
        format!("Done — I'll remind you in {minutes} minute{}.", if minutes == 1 { "" } else { "s" })
    })
}

// Quick capture goes through these two commands instead of making the webview
// own the reminders file. The due date is always absolute Unix ms; no timer is
// created here, the existing ten-second card loop only reads the clock.

fn reminder_due_is_valid(due: i64, now: i64) -> bool {
    due > now && due <= now.saturating_add(24 * 60 * 60_000)
}

fn reminders_allowed(window: &WebviewWindow) -> Result<(), String> {
    let label = window.label();
    if label == crate::island::WINDOW_LABEL || label == crate::HUB_LABEL {
        Ok(())
    } else {
        Err(format!("Reminders are not available in {label}"))
    }
}

#[tauri::command]
pub fn kai_reminders_list(window: WebviewWindow) -> Result<Vec<Reminder>, String> {
    reminders_allowed(&window)?;
    Ok(load_reminders())
}

#[tauri::command]
pub fn kai_reminder_add(window: WebviewWindow, message: String, due: i64) -> Result<Vec<Reminder>, String> {
    reminders_allowed(&window)?;
    let message = message.trim();
    if message.is_empty() { return Err("What should KAI remind you about?".into()); }
    if message.len() > MAX_REMINDER { return Err("That reminder is too long.".into()); }
    if sensitive(message) { return Err("I won't put a password or a payment detail in a reminder.".into()); }
    let now = crate::platform::now_ms();
    if !reminder_due_is_valid(due, now) {
        return Err("That reminder is outside the next 24 hours.".into());
    }
    let mut list = load_reminders();
    list.push(Reminder {
        id: format!("{due}-{}", list.len()),
        message: message.to_string(),
        due,
    });
    save_reminders(&list);
    Ok(list)
}

// ── Shared guards and small helpers ───────────────────────────────────────────

/// Never write a password, a verification code or a card number anywhere —
/// clipboard, a file, a command or a reminder.
fn sensitive(text: &str) -> bool {
    let lower = text.to_ascii_lowercase();
    if ["senha", "password", "mot de passe", "cvv", "cvc", "verification code", "código de segurança"].iter().any(|w| lower.contains(w)) {
        return true;
    }
    let mut digits = 0usize;
    for c in text.chars() {
        if c.is_ascii_digit() {
            digits += 1;
            if digits >= 13 { return true; }
        } else if c != ' ' && c != '-' {
            digits = 0;
        }
    }
    false
}

/// One line for the card, however long the command is.
fn clip(text: &str) -> String {
    let one = text.split_whitespace().collect::<Vec<_>>().join(" ");
    if one.chars().count() <= 100 { one } else { format!("{}…", one.chars().take(97).collect::<String>()) }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_allowlisted_programs_and_plain_arguments_get_through() {
        assert_eq!(parse_command("git status").unwrap().0, "git");
        let (_, args) = parse_command("python \"my file.py\" --check").unwrap();
        assert_eq!(args, vec!["my file.py", "--check"]);
        assert!(parse_command("cmd /c dir").is_err());
        assert!(parse_command("powershell -e blah").is_err());
        assert!(parse_command("git status; rm -rf x").is_err());
        assert!(parse_command("git status && echo hi").is_err());
        assert!(parse_command("git ../secret").is_err());
        assert!(parse_command("").is_err());
    }

    #[test]
    fn arguments_cannot_hide_a_shell_or_a_secret() {
        assert!(safe_arg("C:\\Users\\João\\Notes.txt"));
        assert!(safe_arg("--pretty=print"));
        assert!(!safe_arg("a|b"));
        assert!(!safe_arg("a>b"));
        assert!(!safe_arg("$(whoami)"));
        assert!(!safe_arg("`whoami`"));
        assert!(!safe_arg("senha=123"));
        assert!(!safe_arg("4111-1111-1111-1111"));
    }

    #[test]
    fn paths_outside_the_allowed_folders_are_refused() {
        let root = std::env::temp_dir().join("coucou-desktools-test");
        let _ = std::fs::create_dir_all(&root);
        let real = std::fs::canonicalize(&root).unwrap();
        assert!(under(&real.join("note.txt"), &[real.clone()]));
        assert!(!under(real.parent().unwrap().to_path_buf().as_path(), &[real]));
        assert!(is_root(Path::new("C:\\")));
        assert!(!is_root(&std::env::temp_dir()));
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn secret_files_are_never_touched() {
        assert!(secret_file(Path::new("C:\\home\\.env")));
        assert!(secret_file(Path::new("C:\\home\\id_ed25519")));
        assert!(secret_file(Path::new("C:\\home\\backup.PEM")));
        assert!(secret_file(Path::new("C:\\home\\settings.json")));
        assert!(!secret_file(Path::new("C:\\home\\shopping.txt")));
    }

    #[test]
    fn secrets_are_kept_out_of_every_destination() {
        assert!(sensitive("the password is abc"));
        assert!(sensitive("CVV: 123"));
        assert!(sensitive("card 4111 1111 1111 1111"));
        assert!(!sensitive("meet me at 15h"));
        assert!(set_clipboard("senha: 123").is_err());
    }

    #[test]
    fn reminders_keep_their_message_and_a_sane_length() {
        assert!(remind_is_valid("Drink water", 5));
        assert!(!remind_is_valid("", 5));
        assert!(!remind_is_valid(&"x".repeat(600), 5));
        assert!(!remind_is_valid("password is 123", 5));
    }

    #[test]
    fn quick_capture_reminders_use_an_absolute_due_within_one_day() {
        let now = 1_700_000_000_000;
        assert!(!reminder_due_is_valid(now, now));
        assert!(!reminder_due_is_valid(now - 1, now));
        assert!(reminder_due_is_valid(now + 10 * 60_000, now));
        assert!(!reminder_due_is_valid(now + 24 * 60 * 60_000 + 1, now));
    }

    /// The checks `remind` does before it touches the store.
    fn remind_is_valid(message: &str, minutes: i64) -> bool {
        let m = message.trim();
        !m.is_empty() && m.len() <= MAX_REMINDER && !sensitive(m) && minutes.clamp(0, 24 * 60) == minutes
    }
}
