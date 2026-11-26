// Model routing and the decisions panel.
//
// By default every request uses the provider and model chosen in the chat
// picker. The user can opt into rules that send a *task* (a chat turn, an agent
// turn, voice, WhatsApp or Telegram replies) to a different provider or model.
// Each resolution is remembered for the panel, with the reason it was picked.
// No extra network call: this only chooses between providers already configured.

use std::collections::VecDeque;
use std::sync::{Mutex, OnceLock};

use serde::{Deserialize, Serialize};

use crate::settings::Settings;

/// Where a request came from. The call site is the only reliable task type:
/// each of these already has its own entry point and prompt.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Task {
    Chat,
    Agent,
    Voice,
    WhatsApp,
    Telegram,
}

impl Task {
    pub fn key(self) -> &'static str {
        match self {
            Task::Chat => "chat",
            Task::Agent => "agent",
            Task::Voice => "voice",
            Task::WhatsApp => "whatsapp",
            Task::Telegram => "telegram",
        }
    }
    pub fn label(self) -> &'static str {
        match self {
            Task::Chat => "Chat",
            Task::Agent => "Agent",
            Task::Voice => "Voice",
            Task::WhatsApp => "WhatsApp",
            Task::Telegram => "Telegram",
        }
    }
}

/// One user-authored rule. An empty field means "keep the chat's choice".
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Rule {
    pub provider: String,
    pub model: String,
}

impl Rule {
    pub fn is_set(&self) -> bool {
        !self.provider.trim().is_empty() || !self.model.trim().is_empty()
    }
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Choice {
    pub provider: String,
    pub model: String,
    pub reason: String,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Decision {
    pub task: &'static str,
    pub task_label: &'static str,
    pub provider: String,
    pub model: String,
    pub reason: String,
    pub at: i64,
}

const KEEP: usize = 60;

static HISTORY: OnceLock<Mutex<VecDeque<Decision>>> = OnceLock::new();
fn history() -> &'static Mutex<VecDeque<Decision>> {
    HISTORY.get_or_init(|| Mutex::new(VecDeque::new()))
}

pub fn decisions() -> Vec<Decision> {
    history().lock().unwrap_or_else(std::sync::PoisonError::into_inner).iter().rev().cloned().collect()
}

pub fn clear_decisions() {
    history().lock().unwrap_or_else(std::sync::PoisonError::into_inner).clear();
}

fn record(task: Task, choice: &Choice) {
    let mut list = history().lock().unwrap_or_else(std::sync::PoisonError::into_inner);
    list.push_back(Decision {
        task: task.key(),
        task_label: task.label(),
        provider: choice.provider.clone(),
        model: choice.model.clone(),
        reason: choice.reason.clone(),
        at: crate::platform::now_ms(),
    });
    while list.len() > KEEP {
        list.pop_front();
    }
}

/// The provider/model a task should use right now, and why. Records one line in
/// the decisions panel. Call this once per model turn.
pub fn resolve(settings: &Settings, task: Task) -> Choice {
    let configured = settings.chat_provider.as_str();
    let choice = if settings.routing_enabled {
        match settings.routing.get(task.key()).filter(|r| r.is_set()) {
            Some(rule) => {
                let provider = if rule.provider.trim().is_empty() {
                    configured.to_string()
                } else {
                    rule.provider.trim().to_string()
                };
                let model = if rule.model.trim().is_empty() {
                    crate::chat::model_for(settings, &provider)
                } else {
                    rule.model.trim().to_string()
                };
                Choice { provider, model, reason: format!("Your {} rule", task.label()) }
            }
            None => Choice {
                provider: configured.to_string(),
                model: crate::chat::model_for(settings, configured),
                reason: "No rule — your chat choice".to_string(),
            },
        }
    } else {
        Choice {
            provider: configured.to_string(),
            model: crate::chat::model_for(settings, configured),
            reason: "Routing off — your chat choice".to_string(),
        }
    };
    record(task, &choice);
    choice
}

/// The last model choices, newest first, for the Decisions panel.
#[tauri::command]
pub fn routing_decisions() -> Vec<Decision> {
    decisions()
}

#[tauri::command]
pub fn routing_clear() {
    clear_decisions();
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn task_keys_are_stable() {
        assert_eq!(Task::Chat.key(), "chat");
        assert_eq!(Task::Agent.key(), "agent");
        assert_eq!(Task::Voice.key(), "voice");
        assert_eq!(Task::WhatsApp.key(), "whatsapp");
        assert_eq!(Task::Telegram.key(), "telegram");
    }

    #[test]
    fn a_rule_wins_only_when_routing_is_on() {
        clear_decisions();
        let mut settings = Settings::default();
        let plain = resolve(&settings, Task::Telegram);
        assert_eq!(plain.reason, "Routing off — your chat choice");

        settings.routing_enabled = true;
        settings.routing.insert(
            "telegram".into(),
            Rule { provider: "openai".into(), model: "gpt-4o-mini".into() },
        );
        let routed = resolve(&settings, Task::Telegram);
        assert_eq!((routed.provider.as_str(), routed.model.as_str()), ("openai", "gpt-4o-mini"));
        assert_eq!(routed.reason, "Your Telegram rule");

        let chat = resolve(&settings, Task::Chat);
        assert_ne!(chat.provider, "openai");
        let log = decisions();
        assert_eq!(log.len(), 3);
        assert_eq!(log[0].task, "chat");
    }
}
