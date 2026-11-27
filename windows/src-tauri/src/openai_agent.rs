// The chat's own agent loop for a model server that speaks the OpenAI API
// (Settings → Local models → "OpenAI-compatible server", e.g. NVIDIA NIM or a
// local Ollama): the same eyes and hands as the voice brain, told in the OpenAI
// dialect. Windows only, like agent.rs — the tools are.
//
// Two things differ from the Anthropic loop (claude::send_with_tools):
//   * a tool is {"type":"function","function":{"name","description","parameters"}};
//   * a tool result carries text only, so the screenshot the eye returns cannot
//     ride inside it: the text goes in the `tool` message, the picture follows
//     as a `user` message right after it.
//
// Every acting tool still puts its card on the island first (agent.rs): the
// model asks, the user answers, and only then does anything move.

use std::time::Duration;

use reqwest::Url;
use serde_json::{json, Value};
use tauri::AppHandle;

use crate::chat::{self, Chat, ChatContext, ChatReply};
use crate::i18n::{t, tf};
use crate::local_chat::{self, Server};
use crate::{net, voice, web_search};

/// Ceiling for one answer, as local_chat's.
const MAX_TOKENS: u32 = 4096;
/// Steps of the loop: enough for look → act → look again.
const STEPS: usize = 8;

/// brain::agent_tools(), in the OpenAI dialect, plus web search when the user
/// switched it on in Settings → Chat. The model never sees a tool that would
/// fail: with the switch off, neither the prompt nor the tool list claims web.
fn tools(web: bool) -> Vec<Value> {
    let mut list: Vec<Value> = voice::brain::agent_tools()
        .into_iter()
        .map(|tool| {
            json!({
                "type": "function",
                "function": {
                    "name": tool["name"],
                    "description": tool["description"],
                    "parameters": tool["input_schema"],
                },
            })
        })
        .collect();
    if web {
        list.push(web_search::tool());
    }
    list
}

/// One chat turn with the server's tools; the answer is whatever text the model
/// wrote along the way, and every wire message is kept for the next turn.
pub async fn send(
    app: &AppHandle,
    chat: &Chat,
    server: &Server,
    model: &str,
    query: String,
    context: Option<ChatContext>,
    web: bool,
) -> Result<ChatReply, String> {
    let base = local_chat::base_url(server)?;
    if model.is_empty() {
        return Err(t("Pick a model above the chat box first."));
    }
    let key = server.key.as_deref();

    let turn = chat.begin(server.id);
    let user = json!({ "role": "user", "content": local_chat::user_text(turn.first, context.as_ref(), &query) });
    let mut messages = vec![json!({ "role": "system", "content": chat::system_prompt(web) })];
    messages.extend(turn.history.iter().cloned());
    messages.push(user.clone());

    let tools = tools(web);
    let mut offer_tools = true;
    // What the model saw this turn, in order, for the history it keeps.
    let mut wire = vec![user];
    let mut answer = String::new();
    let mut stopped = false;

    for _ in 0..STEPS {
        // The Stop button (or Ctrl+Alt+P): break between two steps, so the
        // history never ends mid tool call.
        if crate::stop::asked() {
            stopped = true;
            break;
        }
        let reply = match ask(&base, key, model, &messages, offer_tools.then_some(tools.as_slice())).await {
            Ok(reply) => reply,
            // A server that does not know tools answers the turn as plain chat.
            Err(err) if offer_tools && mentions_tools(&err) => {
                offer_tools = false;
                ask(&base, key, model, &messages, None).await?
            }
            Err(err) => return Err(err),
        };
        let message = reply.pointer("/choices/0/message").cloned().unwrap_or_else(|| json!({}));
        let text = content_text(&message);
        if !text.trim().is_empty() {
            if !answer.is_empty() {
                answer.push('\n');
            }
            answer.push_str(text.trim());
        }

        let calls = tool_calls(&message);
        let mut assistant = json!({ "role": "assistant", "content": message.get("content").cloned().unwrap_or(Value::Null) });
        if !calls.is_empty() {
            assistant["tool_calls"] = json!(calls);
        }
        messages.push(assistant.clone());
        wire.push(assistant);
        if calls.is_empty() {
            break;
        }

        for call in &calls {
            let id = call["id"].as_str().unwrap_or("").to_string();
            let name = call["function"]["name"].as_str().unwrap_or("");
            let args = arguments(call);
            // Web search is the one tool that reaches a third party, so it is
            // only callable while its switch is on. Turning the switch on is
            // the permission; there is no card on each call.
            let result = if web && name == "web_search" {
                let query = args["query"].as_str().unwrap_or("");
                json!(web_search::run(query).await.unwrap_or_else(|e| e))
            } else {
                voice::run_tool(app, name, &args).0
            };
            let (tool_message, picture) = result_messages(&id, &result);
            messages.push(tool_message.clone());
            wire.push(tool_message);
            if let Some(picture) = picture {
                messages.push(picture.clone());
                wire.push(picture);
            }
        }
    }

    if answer.trim().is_empty() {
        answer = if stopped { t("Stopped") } else { t("Done") };
    }
    let plain = chat::plain_question(turn.first, context.as_ref(), &query);
    chat.commit_chain(&turn, wire, &plain, &answer);
    Ok(ChatReply { text: answer })
}

/// One request to the server: the whole reply, or the message to show. `tools`
/// is None for a plain chat turn.
async fn ask(
    base: &Url,
    key: Option<&str>,
    model: &str,
    messages: &[Value],
    tools: Option<&[Value]>,
) -> Result<Value, String> {
    let mut body = json!({ "model": model, "messages": messages, "max_tokens": MAX_TOKENS });
    if let Some(tools) = tools {
        body["tools"] = json!(tools);
    }
    let response = net::client(base, Duration::from_secs(180))?
        .post(net::join(base, "v1/chat/completions"))
        .header("Authorization", local_chat::bearer(key))
        .json(&body)
        .send()
        .await
        .map_err(|_| local_chat::unreachable(base))?;

    let status = response.status();
    if status.as_u16() == 404 {
        return Err(tf("{model} isn't installed. Pick another model above the chat box.", &[("model", model)]));
    }
    if !status.is_success() {
        let body = net::read_capped(response, net::MAX_ERROR_BODY).await.unwrap_or_default();
        let detail = net::error_detail(&body);
        return Err(if detail.is_empty() { format!("HTTP {}", status.as_u16()) } else { detail });
    }
    let bytes = net::read_capped(response, net::MAX_BODY).await?;
    let reply: Value = serde_json::from_slice(&bytes).map_err(|_| t("No response text."))?;
    if reply.pointer("/choices/0/message").is_none() {
        // Some servers put the failure in a 200 reply (OpenRouter does).
        if let Some(message) = reply.pointer("/error/message").and_then(Value::as_str) {
            return Err(message.to_string());
        }
        return Err(t("No response text."));
    }
    Ok(reply)
}

/// Does this error read like "this server has no tools"? Then the turn is
/// answered as a plain chat rather than failing.
fn mentions_tools(message: &str) -> bool {
    let lower = message.to_lowercase();
    ["tool", "function"].iter().any(|word| lower.contains(word))
}

/// The text of one assistant message: a string, or the text parts of an array.
fn content_text(message: &Value) -> String {
    match message.get("content") {
        Some(Value::String(text)) => text.clone(),
        Some(Value::Array(parts)) => parts.iter().filter_map(|p| p["text"].as_str()).collect::<Vec<_>>().join(""),
        _ => String::new(),
    }
}

fn tool_calls(message: &Value) -> Vec<Value> {
    message.get("tool_calls").and_then(Value::as_array).cloned().unwrap_or_default()
}

/// A tool call's arguments: a JSON string, or an object already. Nonsense reads
/// as no arguments, which the tool then answers as a missing one.
fn arguments(call: &Value) -> Value {
    match &call["function"]["arguments"] {
        Value::String(text) => {
            let parsed = serde_json::from_str(text).ok().or_else(|| {
                let start = text.find('{')?;
                let end = text.rfind('}')?;
                serde_json::from_str(&text[start..=end]).ok()
            });
            parsed.unwrap_or_else(|| json!({}))
        }
        other if other.is_object() => other.clone(),
        _ => json!({}),
    }
}

/// A tool result split for the OpenAI dialect: the text for the `tool` message,
/// and the picture — which a `tool` message cannot carry — as a `user` message
/// right after it.
fn result_messages(id: &str, result: &Value) -> (Value, Option<Value>) {
    let (text, pictures) = split(result);
    let tool = json!({ "role": "tool", "tool_call_id": id, "content": text });
    if pictures.is_empty() {
        return (tool, None);
    }
    let mut parts = vec![json!({ "type": "text", "text": text })];
    parts.extend(pictures);
    (tool, Some(json!({ "role": "user", "content": parts })))
}

/// The text of a tool result and its pictures, as OpenAI image parts. A list of
/// content blocks (the eye's answer) is taken apart; anything else — a plain
/// string, a list that is not blocks — reads as text.
fn split(result: &Value) -> (String, Vec<Value>) {
    let Value::Array(blocks) = result else {
        return (plain_text(result), Vec::new());
    };
    let is_blocks = blocks.iter().any(|b| matches!(b["type"].as_str(), Some("text") | Some("image")));
    if !is_blocks {
        return (plain_text(result), Vec::new());
    }
    let mut texts = Vec::new();
    let mut pictures = Vec::new();
    for block in blocks {
        match block["type"].as_str() {
            Some("text") => {
                if let Some(text) = block["text"].as_str() {
                    texts.push(text.to_string());
                }
            }
            Some("image") => {
                let media = block["source"]["media_type"].as_str().unwrap_or("image/png");
                if let Some(data) = block["source"]["data"].as_str() {
                    pictures.push(json!({
                        "type": "image_url",
                        "image_url": { "url": format!("data:{media};base64,{data}") },
                    }));
                }
            }
            _ => {}
        }
    }
    (texts.join("\n"), pictures)
}

/// A result that is not a list of blocks: a string as it is, anything else as JSON.
fn plain_text(result: &Value) -> String {
    match result {
        Value::String(text) => text.clone(),
        other => other.to_string(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_tools_are_wrapped_the_way_the_openai_api_wants_them() {
        let list = tools(false);
        assert_eq!(list.len(), voice::brain::agent_tools().len());
        assert!(list.iter().all(|t| t["function"]["name"] != "web_search"));
        let with_web = tools(true);
        assert_eq!(with_web.len(), list.len() + 1);
        assert!(with_web.iter().any(|t| t["function"]["name"] == "web_search"));
        for tool in &list {
            assert_eq!(tool["type"], "function");
            assert!(tool["function"]["name"].as_str().is_some_and(|n| !n.is_empty()));
            assert!(tool["function"]["description"].as_str().is_some());
            assert_eq!(tool["function"]["parameters"]["type"], "object");
        }
        let click = list.iter().find(|t| t["function"]["name"] == "click").expect("click");
        assert_eq!(click["function"]["parameters"]["required"], json!(["x", "y"]));
        let open = list.iter().find(|t| t["function"]["name"] == "open_app").expect("open_app");
        assert_eq!(open["function"]["parameters"]["required"], json!(["name"]));
    }

    #[test]
    fn a_screenshot_becomes_a_tool_message_and_a_picture_message() {
        let result = json!([
            { "type": "text", "text": "The screen right now." },
            { "type": "image", "source": { "type": "base64", "media_type": "image/png", "data": "AAAA" } }
        ]);
        let (tool, picture) = result_messages("call_1", &result);
        assert_eq!(tool["role"], "tool");
        assert_eq!(tool["tool_call_id"], "call_1");
        assert_eq!(tool["content"], "The screen right now.");
        let picture = picture.expect("a picture message");
        assert_eq!(picture["role"], "user");
        assert_eq!(picture["content"][0]["text"], "The screen right now.");
        assert_eq!(picture["content"][1]["type"], "image_url");
        assert_eq!(picture["content"][1]["image_url"]["url"], "data:image/png;base64,AAAA");
    }

    #[test]
    fn a_text_result_stays_in_its_tool_message() {
        let (tool, picture) = result_messages("c", &json!("Done."));
        assert_eq!(tool["content"], "Done.");
        assert!(picture.is_none());
        // A list, a string and an object all read as text.
        assert_eq!(split(&json!(["a", "b"])) .0, "[\"a\",\"b\"]");
        assert_eq!(split(&json!({ "title": "Notepad" })).0, "{\"title\":\"Notepad\"}");
        assert_eq!(split(&json!("plain")).0, "plain");
    }

    #[test]
    fn arguments_are_read_from_a_string_an_object_or_nonsense() {
        assert_eq!(arguments(&json!({ "function": { "arguments": "{\"x\":1}" } })), json!({ "x": 1 }));
        assert_eq!(arguments(&json!({ "function": { "arguments": { "y": 2 } } })), json!({ "y": 2 }));
        assert_eq!(arguments(&json!({ "function": { "arguments": "trailing junk {\"z\":3} oops" } })), json!({ "z": 3 }));
        assert_eq!(arguments(&json!({ "function": { "arguments": "not json" } })), json!({}));
        assert_eq!(arguments(&json!({})), json!({}));
    }

    #[test]
    fn an_answer_that_talks_about_tools_is_not_mistaken_for_one() {
        assert!(mentions_tools("tools are not supported by this model"));
        assert!(mentions_tools("unsupported function call"));
        assert!(!mentions_tools("The model is overloaded."));
        assert!(!mentions_tools("invalid image"));
    }
}
