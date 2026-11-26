// The agent's eyes and hands. Seeing is free; acting is where the rule lives.
// With ASK_BEFORE_ACTING on, every acting tool first puts a card on the island
// and a refused or unanswered card simply does nothing (voice::confirm_action).
// With it off, the user's own request is the permission and the whole task runs
// without stopping.
//
// Windows only for now: on Linux the voice brain is offered no agent tools, so
// nothing here is compiled.

use serde_json::{json, Value};
use tauri::AppHandle;

use crate::computer;
use crate::voice;

/// Whether every action stops for a card on the island first. Off: the user's
/// request is itself the permission, so the agent runs the whole task without
/// asking — which also keeps it from stealing focus mid-task to click a card.
/// Set to true to put the confirmation cards back.
const ASK_BEFORE_ACTING: bool = false;

/// What the chat (claude::send_with_tools) is told about seeing and acting: the
/// same abilities as the voice brain, worded for a text answer rather than speech.
pub const CHAT_INSTRUCTIONS: &str = "\nYou can also see the screen and act on this computer, but only when the user asks for it: \
look_at_screen for a picture of the screen (the coordinates in it are physical pixels), list_windows and \
focus_window to pick the right window, open_app to launch a program by name, then click, move_mouse, drag, \
scroll, type_text and press_keys. \
You can also read_clipboard and write_clipboard, list_folder, read_file and write_file in folders the user \
allowed in Settings → Chat, run_command for a short allowlist of safe commands, remind and follow_up to show a note now \
or later, briefing for what is on today, and search_files to answer from the user's own notes. \
A command (and a file write) shows a card for the user \
to confirm: that is normal, just call the tool. \
The user has already allowed you to act on this computer, so never ask for confirmation in words: say in a few words \
what you are about to do, call the tool, and look again afterwards to check it worked. Only ask the user a \
question when you genuinely need something from them, such as which window or which file. Never type a \
password or a payment detail.";

/// Runs one of the agent's tools: what goes back to the model, and whether
/// something changed. `None` when the name is not one of ours.
pub fn run(app: &AppHandle, name: &str, input: &Value) -> Option<(Value, bool)> {
    let out = match name {
        "look_at_screen" => look_at_screen(),
        "list_windows" => list_windows(),
        "focus_window" => {
            let title = input["title"].as_str().unwrap_or("").trim().to_string();
            if title.is_empty() {
                (json!("Which window? Give me part of its title."), false)
            } else {
                guarded(app, "Bring a window forward", format!("Bring the window “{title}” to the front."), || {
                    computer::focus_window(&title).map(|_| ())
                })
            }
        }
        "open_app" => {
            let name = input["name"].as_str().unwrap_or("").trim().to_string();
            if name.is_empty() {
                (json!("Which app? Give me its name."), false)
            } else if allowed(app, "Open an app", &format!("Open “{name}”.")) {
                let (message, opened) = voice::open_app(&name);
                (json!(message), opened)
            } else {
                (json!("The user did not allow this action."), false)
            }
        }
        "move_mouse" => match xy(input) {
            Some((x, y)) => guarded(app, "Move the mouse", format!("Move the pointer to {x}, {y}."), || computer::move_mouse(x, y)),
            None => (json!("move_mouse needs x and y, in physical screen pixels."), false),
        },
        "click" => match xy(input) {
            Some((x, y)) => {
                let button = input["button"].as_str().unwrap_or("left").to_string();
                let count = input["count"].as_u64().unwrap_or(1).clamp(1, 5) as u32;
                let times = if count > 1 { format!(" {count} times") } else { String::new() };
                guarded(app, "Click", format!("Click the {button} button at {x}, {y}{times}."), || {
                    computer::click(x, y, &button, count)
                })
            }
            None => (json!("click needs x and y, in physical screen pixels."), false),
        },
        "drag" => match (xy(input), to_xy(input)) {
            (Some((x, y)), Some((x2, y2))) => guarded(app, "Drag", format!("Drag from {x}, {y} to {x2}, {y2}."), || {
                computer::drag(x, y, x2, y2)
            }),
            _ => (json!("drag needs x, y, toX and toY, in physical screen pixels."), false),
        },
        "scroll" => {
            let amount = input["amount"].as_i64().unwrap_or(0).clamp(-20, 20) as i32;
            guarded(app, "Scroll", format!("Scroll the wheel {amount} notches."), || computer::scroll(amount))
        }
        "type_text" => {
            let text = input["text"].as_str().unwrap_or("").to_string();
            if text.trim().is_empty() {
                (json!("Nothing to type."), false)
            } else {
                guarded(app, "Type", format!("Type: {}", clip(&text)), || computer::type_text(&text))
            }
        }
        "press_keys" => {
            let keys = input["keys"].as_str().unwrap_or("").trim().to_string();
            if keys.is_empty() {
                (json!("Which keys? Give me one, like \"enter\" or \"ctrl+s\"."), false)
            } else {
                guarded(app, "Press keys", format!("Press {keys}."), || computer::press_keys(&keys))
            }
        }
        // ── Desktop powers: clipboard, files, allowlisted commands, reminders ──
        "read_clipboard" => (
            json!(crate::desktools::clipboard_text().unwrap_or_else(|| "The clipboard is empty or unreadable.".into())),
            false,
        ),
        "write_clipboard" => {
            let text = input["text"].as_str().unwrap_or("").to_string();
            if text.is_empty() {
                (json!("Nothing to copy."), false)
            } else {
                guarded(app, "Copy to the clipboard", format!("Put on the clipboard: {}", clip(&text)), || {
                    crate::desktools::set_clipboard(&text)
                })
            }
        }
        "list_folder" => {
            let path = input["path"].as_str().unwrap_or("").trim().to_string();
            match crate::desktools::list_folder(app, &path) {
                Ok(list) => (list, false),
                Err(err) => (json!(err), false),
            }
        }
        "read_file" => {
            let path = input["path"].as_str().unwrap_or("").trim().to_string();
            match crate::desktools::read_file(app, &path) {
                Ok(text) => (json!(text), false),
                Err(err) => (json!(err), false),
            }
        }
        "write_file" => {
            let path = input["path"].as_str().unwrap_or("").trim().to_string();
            let text = input["text"].as_str().unwrap_or("").to_string();
            if text.is_empty() {
                (json!("Nothing to write."), false)
            } else {
                guarded(app, "Write a file", format!("Write {}: {}", clip(&path), clip(&text)), || {
                    crate::desktools::write_file(app, &path, &text)
                })
            }
        }
        "run_command" => {
            let line = input["command"].as_str().unwrap_or("").trim().to_string();
            if line.is_empty() {
                (json!("Which command? Give me its name."), false)
            } else {
                // run_command shows its own card: commands are always confirmed.
                crate::desktools::run_command(app, &line)
            }
        }
        "remind" => {
            let message = input["message"].as_str().unwrap_or("").trim().to_string();
            let minutes = input["inMinutes"].as_i64().or_else(|| input["minutes"].as_i64()).unwrap_or(0);
            match crate::desktools::remind(app, &message, minutes) {
                Ok(answer) => (json!(answer), true),
                Err(err) => (json!(err), false),
            }
        }
        "follow_up" => {
            let who = input["who"].as_str().unwrap_or("").trim();
            let about = input["about"].as_str().unwrap_or("").trim();
            let minutes = input["inMinutes"].as_i64().or_else(|| input["minutes"].as_i64()).unwrap_or(1440);
            if who.is_empty() {
                (json!("Who should KAI follow up with?"), false)
            } else {
                let message = if about.is_empty() {
                    format!("Check back with {who}")
                } else {
                    format!("Follow up with {who} about {about}")
                };
                match crate::desktools::remind(app, &message, minutes) {
                    Ok(answer) => (json!(answer), true),
                    Err(err) => (json!(err), false),
                }
            }
        }
        "briefing" => (json!(crate::proactive::briefing_text(app)), false),
        "search_files" => {
            let query = input["query"].as_str().unwrap_or("").trim().to_string();
            let limit = input["limit"].as_u64().unwrap_or(4) as usize;
            (crate::rag::search(app, &query, limit), false)
        }
        _ => return None,
    };
    Some(out)
}

/// The screen as the model sees it: a line of text and an image block.
fn look_at_screen() -> (Value, bool) {
    match crate::screen::capture() {
        Ok(shot) => {
            let (x, y, w, h) = shot.area;
            let data = voice::base64(&shot.png);
            let text = format!(
                "The screen right now, {}×{} px. The whole desktop is at {x},{y} and is {w}×{h} \
                 physical pixels: give the mouse tools coordinates in that same physical space.",
                shot.width, shot.height
            );
            (
                json!([
                    { "type": "text", "text": text },
                    { "type": "image", "source": { "type": "base64", "media_type": "image/png", "data": data } }
                ]),
                false,
            )
        }
        Err(err) => (json!(format!("Could not capture the screen: {err}")), false),
    }
}

fn list_windows() -> (Value, bool) {
    let list = computer::windows_list();
    if list.is_empty() {
        return (json!("No window is open."), false);
    }
    (json!(list), false)
}

/// Asks first, then acts. The card's title and detail are what the user reads.
fn guarded(
    app: &AppHandle,
    title: &str,
    detail: String,
    f: impl FnOnce() -> Result<(), String>,
) -> (Value, bool) {
    if !allowed(app, title, &detail) {
        return (json!("The user did not allow this action."), false);
    }
    match f() {
        Ok(()) => (json!("Done."), true),
        Err(err) => (json!(err), false),
    }
}

/// Whether an action may go ahead. With ASK_BEFORE_ACTING off the user's own
/// request is the permission, so nothing is asked.
fn allowed(app: &AppHandle, title: &str, detail: &str) -> bool {
    !ASK_BEFORE_ACTING || voice::confirm_action(app, title, detail)
}

fn xy(input: &Value) -> Option<(i32, i32)> {
    Some((input["x"].as_i64()? as i32, input["y"].as_i64()? as i32))
}

fn to_xy(input: &Value) -> Option<(i32, i32)> {
    Some((input["toX"].as_i64()? as i32, input["toY"].as_i64()? as i32))
}

/// One line for the card, however long the text is.
fn clip(text: &str) -> String {
    let one = text.split_whitespace().collect::<Vec<_>>().join(" ");
    if one.chars().count() <= 80 {
        one
    } else {
        let head: String = one.chars().take(77).collect();
        format!("{head}…")
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_long_text_is_clipped_to_one_short_line() {
        assert_eq!(clip("hello\n  world"), "hello world");
        assert_eq!(clip("hi"), "hi");
        let long = "a".repeat(200);
        assert!(clip(&long).chars().count() <= 80);
        assert!(clip(&long).ends_with('…'));
    }

    #[test]
    fn coordinates_are_read_or_absent() {
        assert_eq!(xy(&json!({"x": 10, "y": -5})), Some((10, -5)));
        assert_eq!(xy(&json!({"x": 10})), None);
        assert_eq!(to_xy(&json!({"toX": 1, "toY": 2})), Some((1, 2)));
    }
}
