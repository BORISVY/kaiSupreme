// The "Stop" button: one flag, set from the island (the chat's Stop, or the
// Ctrl+Alt+P shortcut) and read between the steps of every agent loop — the
// chat's own (claude::send_with_tools, openai_agent::send) and the voice brain
// (voice::brain::Brain::respond). With the permission cards off the loop is the
// only brake, so the user can always cut a task short.
//
// The flag is cleared when a turn begins, so it only ever stops the turn it was
// pressed during; a Stop pressed between two turns is simply forgotten.

use std::sync::atomic::{AtomicBool, Ordering};

static STOP: AtomicBool = AtomicBool::new(false);

/// The user asked to stop: the running loop breaks at its next step.
pub fn request() {
    STOP.store(true, Ordering::SeqCst);
}

/// A new turn begins: nothing is stopped any more.
pub fn clear() {
    STOP.store(false, Ordering::SeqCst);
}

/// Whether Stop was pressed since the turn began.
pub fn asked() -> bool {
    STOP.load(Ordering::SeqCst)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_request_is_seen_until_the_next_turn_clears_it() {
        clear();
        assert!(!asked());
        request();
        assert!(asked());
        clear();
        assert!(!asked());
    }
}
