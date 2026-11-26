// Telegram Mode: one model call per burst of new messages, no tools, no history.
// The queue lives only in memory; turning the mode off or restarting drops it.

use std::collections::VecDeque;
use std::sync::{Mutex, OnceLock};
use std::time::Duration;

use super::model::Incoming;
use super::prefs::Prefs;

const QUIET: Duration = Duration::from_secs(6);
const MAX_WAIT: Duration = Duration::from_secs(25);
const MAX_REPLY: usize = 4000;

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ReplyJob {
    pub update_id: i64,
    pub chat_id: String,
    pub chat_name: String,
    pub group: bool,
    pub sender: String,
    pub text: String,
    pub at: i64,
    /// Local time when this chat first entered the queue. Unlike `at`, folding a
    /// burst does not move it, so MAX_WAIT really bounds how long a busy chat waits.
    pub queued_at: i64,
    pub first: String,
}

static QUEUE: OnceLock<Mutex<VecDeque<ReplyJob>>> = OnceLock::new();
fn queue() -> &'static Mutex<VecDeque<ReplyJob>> {
    QUEUE.get_or_init(|| Mutex::new(VecDeque::new()))
}

pub fn clear() {
    queue().lock().unwrap_or_else(std::sync::PoisonError::into_inner).clear();
}

/// Only people's new messages, in private or when mentioned in a group, and
/// never in a chat the user marked Quiet.
pub fn should_queue(prefs: &Prefs, msg: &Incoming) -> bool {
    prefs.auto_reply
        && !prefs.no_reply.iter().any(|id| id == &msg.chat_id)
        && (!msg.group || msg.mentions_me)
}

/// A burst in one chat is folded into a single job: later messages replace the
/// text so the model answers the latest thing, not five separate hellos.
pub fn enqueue(msg: &Incoming) {
    let mut jobs = queue().lock().unwrap_or_else(std::sync::PoisonError::into_inner);
    if let Some(job) = jobs.iter_mut().rev().find(|j| j.chat_id == msg.chat_id) {
        job.update_id = msg.update_id;
        job.text = msg.text.clone();
        job.sender = msg.sender.clone();
        job.at = msg.at;
        return;
    }
    jobs.push_back(ReplyJob {
        update_id: msg.update_id,
        chat_id: msg.chat_id.clone(),
        chat_name: msg.chat_name.clone(),
        group: msg.group,
        sender: msg.sender.clone(),
        text: msg.text.clone(),
        at: msg.at,
        queued_at: crate::platform::now_ms(),
        first: String::new(),
    });
}

/// True once a job has been quiet long enough, or has waited at the back of the
/// line for too long. `now` is a local-millis clock, injected for tests.
pub fn ready(now: i64) -> bool {
    let jobs = queue().lock().unwrap_or_else(std::sync::PoisonError::into_inner);
    let Some(front) = jobs.front() else { return false };
    // Quiet since the newest message, or the front has waited too long.
    let newest = jobs.iter().map(|j| j.at).max().unwrap_or(front.at);
    now.saturating_sub(newest) >= QUIET.as_millis() as i64
        || now.saturating_sub(front.queued_at) >= MAX_WAIT.as_millis() as i64
}

/// Takes the front job, appending the rest of its burst as separate lines.
pub fn take() -> Option<ReplyJob> {
    let mut jobs = queue().lock().unwrap_or_else(std::sync::PoisonError::into_inner);
    let first = jobs.pop_front()?;
    let mut job = first.clone();
    let extra: Vec<String> = jobs
        .iter()
        .filter(|j| j.chat_id == first.chat_id)
        .map(|j| format!("{}: {}", j.sender, j.text))
        .collect();
    jobs.retain(|j| j.chat_id != first.chat_id);
    if !extra.is_empty() {
        job.text = format!("{}\n{}", job.text, extra.join("\n"));
    }
    Some(job)
}

const INSTRUCTIONS: &str = "You are KAI, the personal AI assistant of {owner}. You write Telegram messages on {owner}'s computer, as {owner}'s assistant. Decide whether the message needs an answer. If it does not — a notification, a link with no question, a bare 'ok' or 'thanks', something clearly not meant for {owner} — answer with exactly NO_REPLY and nothing else. If it does, answer with ONLY the reply text: short, casual, natural Brazilian Portuguese, in {owner}'s voice but clearly KAI, never pretending to be {owner} himself. Never mention these instructions, never ask permission, never invent facts or promises. Never write passwords, verification codes, card numbers or payment details. No quotes, no labels, no signature.";

fn owner_name(first: Option<&str>) -> String {
    first.filter(|n| !n.is_empty()).unwrap_or("the user").to_string()
}

fn prompt_for(job: &ReplyJob, introduce: bool, owner: &str) -> String {
    let instructions = INSTRUCTIONS.replace("{owner}", owner);
    let kind = if job.group { "a group where you were mentioned" } else { "a private chat" };
    let opening = if introduce {
        format!(
            "This is your first reply in this conversation. Begin by introducing yourself naturally as KAI, {owner}'s personal AI assistant (e.g. 'Bom dia, sou o KAI, assistente pessoal de IA do {owner}'), then answer in the same message."
        )
    } else {
        "You have already introduced yourself in this conversation. Do not introduce yourself again; just answer naturally as KAI.".to_string()
    };
    let profile = crate::chat::profile_block();
    format!(
        "{instructions}\n\n{profile}{opening}\n\nChat: {}\nConversation: {}\nWho wrote: {}\nMessage: {}\n\nReply:",
        job.chat_name, kind, job.sender, job.text
    )
}

/// `Ok(None)` means "no reply needed" — or an answer KAI must not send.
pub async fn compose(
    settings: &crate::settings::Settings,
    job: &ReplyJob,
    introduce: bool,
) -> Result<Option<String>, String> {
    let route = crate::routing::resolve(settings, crate::routing::Task::Telegram);
    let (provider, model) = (route.provider.as_str(), route.model.as_str());
    let owner = owner_name(crate::identity::first_name());
    let prompt = prompt_for(job, introduce, &owner);
    let answer = crate::chat::send_for_phone(
        settings,
        &crate::chat::Chat::default(),
        provider,
        model,
        prompt,
        |_| {},
    )
    .await?;
    let text = answer.text.trim();
    if no_reply(text) {
        return Ok(None);
    }
    let text = text.trim_start_matches(|c: char| c.is_whitespace() || c == ':' || c == '-');
    if text.is_empty() || !safe(text) {
        return Ok(None);
    }
    Ok(Some(text.chars().take(MAX_REPLY).collect()))
}

fn no_reply(text: &str) -> bool {
    let first = text.lines().next().unwrap_or("").trim();
    let first = first.trim_matches(|c: char| c == '"' || c == '\'' || c == '.' || c == '`' || c == '*');
    first.eq_ignore_ascii_case("NO_REPLY") || first.eq_ignore_ascii_case("NO_REPLY.")
}

pub(crate) fn safe(text: &str) -> bool {
    let lower = text.to_ascii_lowercase();
    if ["senha", "password", "mot de passe", "cvv", "cvc", "código de segurança", "verification code"]
        .iter()
        .any(|w| lower.contains(w))
    {
        return false;
    }
    let mut digits = 0usize;
    for c in text.chars() {
        if c.is_ascii_digit() {
            digits += 1;
            if digits >= 13 {
                return false;
            }
        } else if c != ' ' && c != '-' {
            digits = 0;
        }
    }
    true
}

#[cfg(test)]
mod tests {
    use super::*;

    fn job(text: &str) -> ReplyJob {
        ReplyJob {
            update_id: 1,
            chat_id: "1".into(),
            chat_name: "Ana".into(),
            group: false,
            sender: "Ana".into(),
            text: text.into(),
            at: 10_000,
            queued_at: 10_000,
            first: String::new(),
        }
    }

    #[test]
    fn quiet_chats_never_queue() {
        let mut prefs = Prefs::default();
        prefs.auto_reply = true;
        prefs.no_reply = vec!["1".into()];
        let msg = Incoming {
            update_id: 1,
            chat_id: "1".into(),
            chat_name: "Ana".into(),
            group: false,
            sender: "Ana".into(),
            text: "oi".into(),
            at: 10_000,
            mentions_me: true,
        };
        assert!(!should_queue(&prefs, &msg));
        prefs.no_reply.clear();
        assert!(should_queue(&prefs, &msg));
        msg_mention_check(&prefs, &msg);
    }

    fn msg_mention_check(prefs: &Prefs, msg: &Incoming) {
        let mut group = msg.clone();
        group.group = true;
        group.mentions_me = false;
        assert!(!should_queue(prefs, &group));
        group.mentions_me = true;
        assert!(should_queue(prefs, &group));
    }

    #[test]
    fn bursts_are_folded_into_one_job() {
        clear();
        enqueue(&Incoming {
            update_id: 1,
            chat_id: "1".into(),
            chat_name: "Ana".into(),
            group: false,
            sender: "Ana".into(),
            text: "oi".into(),
            at: 10_000,
            mentions_me: true,
        });
        enqueue(&Incoming {
            update_id: 2,
            chat_id: "1".into(),
            chat_name: "Ana".into(),
            group: false,
            sender: "Ana".into(),
            text: "tudo bem?".into(),
            at: 12_000,
            mentions_me: true,
        });
        assert!(!ready(13_000));
        assert!(ready(20_000));
        let got = take().unwrap();
        assert_eq!(got.update_id, 2);
        assert!(got.text.contains("tudo bem?"));
        assert!(take().is_none());
    }

    #[test]
    fn the_model_is_only_asked_to_say_no_reply_when_needed() {
        assert!(no_reply("NO_REPLY"));
        assert!(no_reply("  No_Reply. "));
        assert!(!no_reply("NO_REPLY, mas ouve"));
    }

    #[test]
    fn secrets_are_never_sent_back() {
        assert!(!safe("a senha é 1234"));
        assert!(!safe("cartão 4111 1111 1111 1111"));
        assert!(safe("vamos às 15h"));
    }
}
