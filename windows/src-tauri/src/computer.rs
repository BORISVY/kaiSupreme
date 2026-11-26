// The agent's hands: move the mouse, click, drag, scroll, type and press keys,
// and list or focus windows — the same synthetic input a person would produce.
//
// Everything is in physical pixels, the space screen.rs captures in, so a
// coordinate read off the screenshot lands exactly where it was seen.
//
// Nothing here asks the user: the confirmation lives in agent.rs, once, before
// any of this runs. Windows only for now.

#![cfg(windows)]

use serde::Serialize;
use ::windows::core::{BOOL, PWSTR};
use ::windows::Win32::Foundation::{CloseHandle, HWND, LPARAM, RECT};
use ::windows::Win32::System::Threading::{
    OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION,
};
use ::windows::Win32::UI::Input::KeyboardAndMouse::{
    SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, INPUT_MOUSE, KEYBDINPUT, KEYBD_EVENT_FLAGS,
    KEYEVENTF_KEYUP, KEYEVENTF_UNICODE, MOUSEEVENTF_ABSOLUTE, MOUSEEVENTF_LEFTDOWN,
    MOUSEEVENTF_LEFTUP, MOUSEEVENTF_MIDDLEDOWN, MOUSEEVENTF_MIDDLEUP, MOUSEEVENTF_MOVE,
    MOUSEEVENTF_RIGHTDOWN, MOUSEEVENTF_RIGHTUP, MOUSEEVENTF_VIRTUALDESK, MOUSEEVENTF_WHEEL,
    MOUSEINPUT, MOUSE_EVENT_FLAGS, VIRTUAL_KEY,
};
use ::windows::Win32::UI::WindowsAndMessaging::{
    EnumWindows, GetForegroundWindow, GetWindowRect, GetWindowTextLengthW, GetWindowTextW, IsIconic,
    IsWindowVisible, SetCursorPos, SetForegroundWindow, ShowWindow, SW_RESTORE,
};

use crate::screen::virtual_screen;

/// One window the agent may look at or bring forward.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WindowInfo {
    pub title: String,
    pub process: String,
    pub hwnd: isize,
    /// Physical pixels: x, y, width, height.
    pub rect: (i32, i32, i32, i32),
    pub focused: bool,
}

// ── Mouse ─────────────────────────────────────────────────────────────────────

/// Moves the pointer to (`x`, `y`), physical screen pixels.
pub fn move_mouse(x: i32, y: i32) -> Result<(), String> {
    unsafe { SetCursorPos(x, y).map_err(|e| e.to_string()) }
}

/// Moves the pointer to (`x`, `y`) with a synthetic move — needed while a drag
/// is in flight, when the app being dragged into watches real mouse messages.
fn move_to(x: i32, y: i32) -> Result<(), String> {
    let (ax, ay) = absolute(x, y);
    let flags = MOUSEEVENTF_MOVE | MOUSEEVENTF_ABSOLUTE | MOUSEEVENTF_VIRTUALDESK;
    send(&[mouse_input(ax, ay, 0, flags)])
}

/// Clicks (`button`: "left", "right" or "middle") `count` times at (`x`, `y`).
pub fn click(x: i32, y: i32, button: &str, count: u32) -> Result<(), String> {
    move_mouse(x, y)?;
    let (down, up) = button_flags(button);
    let mut inputs = Vec::new();
    for _ in 0..count.max(1) {
        inputs.push(mouse_input(0, 0, 0, down));
        inputs.push(mouse_input(0, 0, 0, up));
    }
    send(&inputs)
}

/// Presses the left button at (`x`, `y`), moves to (`x2`, `y2`) and lets go.
pub fn drag(x: i32, y: i32, x2: i32, y2: i32) -> Result<(), String> {
    move_mouse(x, y)?;
    send(&[mouse_input(0, 0, 0, MOUSEEVENTF_LEFTDOWN)])?;
    let steps = 12;
    for k in 1..=steps {
        let t = k as f64 / steps as f64;
        move_to((x as f64 + (x2 - x) as f64 * t).round() as i32, (y as f64 + (y2 - y) as f64 * t).round() as i32)?;
        std::thread::sleep(std::time::Duration::from_millis(12));
    }
    send(&[mouse_input(0, 0, 0, MOUSEEVENTF_LEFTUP)])
}

/// Scrolls the wheel: positive up, negative down, in notches.
pub fn scroll(notches: i32) -> Result<(), String> {
    let data = notches.clamp(-20, 20) * 120;
    send(&[mouse_input(0, 0, data as u32, MOUSEEVENTF_WHEEL)])
}

fn button_flags(button: &str) -> (MOUSE_EVENT_FLAGS, MOUSE_EVENT_FLAGS) {
    match button {
        "right" => (MOUSEEVENTF_RIGHTDOWN, MOUSEEVENTF_RIGHTUP),
        "middle" => (MOUSEEVENTF_MIDDLEDOWN, MOUSEEVENTF_MIDDLEUP),
        _ => (MOUSEEVENTF_LEFTDOWN, MOUSEEVENTF_LEFTUP),
    }
}

/// Physical pixels → the 0…65535 absolute space SendInput wants.
fn absolute(x: i32, y: i32) -> (i32, i32) {
    let (vx, vy, vw, vh) = virtual_screen();
    let nx = ((x - vx) as f64 * 65535.0 / (vw.max(2) - 1) as f64).round() as i32;
    let ny = ((y - vy) as f64 * 65535.0 / (vh.max(2) - 1) as f64).round() as i32;
    (nx.clamp(0, 65535), ny.clamp(0, 65535))
}

// ── Keyboard ──────────────────────────────────────────────────────────────────

/// Types `text` as if it were typed: Unicode, so it does not depend on the
/// keyboard layout. Newlines and tabs become the keys they stand for.
pub fn type_text(text: &str) -> Result<(), String> {
    let mut inputs = Vec::new();
    for unit in text.encode_utf16() {
        match unit {
            0x0A | 0x0D => {
                inputs.push(key_input(VK_RETURN, false));
                inputs.push(key_input(VK_RETURN, true));
            }
            0x09 => {
                inputs.push(key_input(VK_TAB, false));
                inputs.push(key_input(VK_TAB, true));
            }
            _ => {
                inputs.push(unicode_input(unit, false));
                inputs.push(unicode_input(unit, true));
            }
        }
    }
    send(&inputs)
}

/// Presses a shortcut: "ctrl+shift+s", "alt+f4", "enter", "win+r".
pub fn press_keys(combo: &str) -> Result<(), String> {
    let parts: Vec<String> = combo
        .split('+')
        .map(|p| p.trim().to_lowercase())
        .filter(|p| !p.is_empty())
        .collect();
    let Some((main, mods)) = parts.split_last() else {
        return Err("no keys to press".into());
    };
    let mut inputs = Vec::new();
    for m in mods {
        let vk = vk_of(m).ok_or_else(|| format!("unknown key: {m}"))?;
        inputs.push(key_input(vk, false));
    }
    let vk = vk_of(main).ok_or_else(|| format!("unknown key: {main}"))?;
    inputs.push(key_input(vk, false));
    inputs.push(key_input(vk, true));
    for m in mods.iter().rev() {
        let vk = vk_of(m).ok_or_else(|| format!("unknown key: {m}"))?;
        inputs.push(key_input(vk, true));
    }
    send(&inputs)
}

const VK_RETURN: u16 = 0x0D;
const VK_TAB: u16 = 0x09;

/// A key name → its virtual key. A single letter or digit maps to itself.
fn vk_of(name: &str) -> Option<u16> {
    Some(match name {
        "ctrl" | "control" => 0x11,
        "alt" => 0x12,
        "shift" => 0x10,
        "win" | "meta" | "super" | "cmd" => 0x5B,
        "enter" | "return" => VK_RETURN,
        "tab" => VK_TAB,
        "esc" | "escape" => 0x1B,
        "space" => 0x20,
        "backspace" => 0x08,
        "delete" | "del" => 0x2E,
        "insert" => 0x2D,
        "home" => 0x24,
        "end" => 0x23,
        "pageup" => 0x21,
        "pagedown" => 0x22,
        "up" => 0x26,
        "down" => 0x28,
        "left" => 0x25,
        "right" => 0x27,
        _ => {
            let f = name.strip_prefix('f').and_then(|n| n.parse::<u16>().ok());
            if let Some(n) = f.filter(|n| (1..=24).contains(n)) {
                0x70 + n - 1
            } else {
                let mut chars = name.chars();
                let c = chars.next()?;
                if chars.next().is_some() {
                    return None;
                }
                let up = c.to_ascii_uppercase();
                if up.is_ascii_alphanumeric() {
                    up as u16
                } else {
                    return None;
                }
            }
        }
    })
}

// ── Windows ───────────────────────────────────────────────────────────────────

/// Every visible, titled window, in the order Windows enumerates them.
pub fn windows_list() -> Vec<WindowInfo> {
    unsafe extern "system" fn each(hwnd: HWND, lparam: LPARAM) -> BOOL {
        let list = &mut *(lparam.0 as *mut Vec<WindowInfo>);
        if IsWindowVisible(hwnd).as_bool() {
            let len = GetWindowTextLengthW(hwnd);
            if len > 0 {
                let mut buf = vec![0u16; len as usize + 1];
                let n = GetWindowTextW(hwnd, &mut buf);
                let title = String::from_utf16_lossy(&buf[..n.max(0) as usize]);
                if !title.trim().is_empty() {
                    if let Some(process) = process_of(hwnd) {
                        let mut r = RECT::default();
                        let _ = GetWindowRect(hwnd, &mut r);
                        list.push(WindowInfo {
                            title,
                            process,
                            hwnd: hwnd.0 as isize,
                            rect: (r.left, r.top, r.right - r.left, r.bottom - r.top),
                            focused: hwnd == GetForegroundWindow(),
                        });
                    }
                }
            }
        }
        BOOL(1)
    }
    let mut list: Vec<WindowInfo> = Vec::new();
    unsafe {
        let _ = EnumWindows(Some(each), LPARAM(&mut list as *mut _ as isize));
    }
    list
}

/// Brings the best window whose title contains `query` to the front.
pub fn focus_window(query: &str) -> Result<String, String> {
    let q = query.trim().to_lowercase();
    if q.is_empty() {
        return Err("no window named".into());
    }
    let best = windows_list()
        .into_iter()
        .filter_map(|w| {
            let t = w.title.to_lowercase();
            let score = if t == q { 0 } else if t.contains(&q) { 1 } else { return None };
            Some((score, w))
        })
        .min_by_key(|(score, _)| *score);
    let (_, w) = best.ok_or_else(|| format!("no window matching {query}"))?;
    let hwnd = HWND(w.hwnd as *mut _);
    unsafe {
        if IsIconic(hwnd).as_bool() {
            let _ = ShowWindow(hwnd, SW_RESTORE);
        }
        let _ = SetForegroundWindow(hwnd);
    }
    Ok(w.title)
}

/// A window's program, lowercased: "outlook" for OUTLOOK.EXE.
fn process_of(hwnd: HWND) -> Option<String> {
    unsafe {
        let mut pid = 0u32;
        ::windows::Win32::UI::WindowsAndMessaging::GetWindowThreadProcessId(hwnd, Some(&mut pid as *mut u32));
        if pid == 0 || pid == std::process::id() {
            return None;
        }
        let process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid).ok()?;
        let mut buf = [0u16; 1024];
        let mut len = buf.len() as u32;
        let ok = QueryFullProcessImageNameW(process, PROCESS_NAME_WIN32, PWSTR(buf.as_mut_ptr()), &mut len).is_ok();
        let _ = CloseHandle(process);
        if !ok {
            return None;
        }
        let path = String::from_utf16_lossy(&buf[..len as usize]);
        std::path::Path::new(&path)
            .file_stem()
            .map(|s| s.to_string_lossy().to_lowercase())
    }
}

// ── SendInput plumbing ────────────────────────────────────────────────────────

fn send(inputs: &[INPUT]) -> Result<(), String> {
    let sent = unsafe { SendInput(inputs, std::mem::size_of::<INPUT>() as i32) };
    if sent as usize == inputs.len() {
        Ok(())
    } else {
        Err("Windows refused the input".into())
    }
}

fn mouse_input(dx: i32, dy: i32, data: u32, flags: MOUSE_EVENT_FLAGS) -> INPUT {
    INPUT {
        r#type: INPUT_MOUSE,
        Anonymous: INPUT_0 {
            mi: MOUSEINPUT { dx, dy, mouseData: data, dwFlags: flags, time: 0, dwExtraInfo: 0 },
        },
    }
}

fn key_input(vk: u16, up: bool) -> INPUT {
    INPUT {
        r#type: INPUT_KEYBOARD,
        Anonymous: INPUT_0 {
            ki: KEYBDINPUT {
                wVk: VIRTUAL_KEY(vk),
                wScan: 0,
                dwFlags: if up { KEYEVENTF_KEYUP } else { KEYBD_EVENT_FLAGS(0) },
                time: 0,
                dwExtraInfo: 0,
            },
        },
    }
}

fn unicode_input(unit: u16, up: bool) -> INPUT {
    INPUT {
        r#type: INPUT_KEYBOARD,
        Anonymous: INPUT_0 {
            ki: KEYBDINPUT {
                wVk: VIRTUAL_KEY(0),
                wScan: unit,
                dwFlags: if up { KEYEVENTF_UNICODE | KEYEVENTF_KEYUP } else { KEYEVENTF_UNICODE },
                time: 0,
                dwExtraInfo: 0,
            },
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn key_names_map_to_their_virtual_keys() {
        assert_eq!(vk_of("ctrl"), Some(0x11));
        assert_eq!(vk_of("shift"), Some(0x10));
        assert_eq!(vk_of("enter"), Some(VK_RETURN));
        assert_eq!(vk_of("a"), Some(0x41));
        assert_eq!(vk_of("s"), Some(0x53));
        assert_eq!(vk_of("7"), Some(0x37));
        assert_eq!(vk_of("f4"), Some(0x73));
        assert_eq!(vk_of("f24"), Some(0x87));
        assert_eq!(vk_of("nonsense"), None);
    }

    #[test]
    fn a_button_defaults_to_the_left() {
        assert_eq!(button_flags("left"), button_flags(""));
        assert_ne!(button_flags("right"), button_flags("left"));
    }
}
