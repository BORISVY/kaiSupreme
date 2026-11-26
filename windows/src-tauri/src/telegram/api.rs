// The official Telegram Bot API. No third-party gateway, no local server, no
// webhook to expose: KAI walks to api.telegram.org and asks for new updates.
//
// The token is in the URL path, as Telegram requires. It is never logged, never
// stored in settings.json, and every error that could echo it is redacted first.

use std::time::Duration;

use reqwest::redirect::Policy;
use serde_json::{json, Value};

const MAX_ANSWER: usize = 2 * 1024 * 1024;
const SHORT_TIMEOUT: Duration = Duration::from_secs(12);

fn base(token: &str) -> String {
    format!("https://api.telegram.org/bot{token}/")
}

/// Every error goes through here, so a token that made it into a server message
/// can never reach a log or the island.
fn redact(token: &str, error: &str) -> String {
    if token.is_empty() {
        error.to_string()
    } else {
        error.replace(token, "[redacted]")
    }
}

fn client(timeout: Duration) -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .redirect(Policy::none())
        .timeout(timeout)
        .build()
        .map_err(|e| e.to_string())
}

/// Calls a Bot API method and returns its `result`. `query` is added to the URL;
/// `body` is sent as JSON when given.
async fn call(
    token: &str,
    method: &str,
    query: &[(&str, String)],
    body: Option<Value>,
    timeout: Duration,
) -> Result<Value, String> {
    if token.is_empty() {
        return Err("Save a bot token in Settings first.".into());
    }
    let mut url = reqwest::Url::parse(&format!("{}{}", base(token), method))
        .map_err(|e| redact(token, &e.to_string()))?;
    {
        let mut pairs = url.query_pairs_mut();
        for (key, value) in query {
            pairs.append_pair(key, value);
        }
    }
    let http = client(timeout)?;
    let mut request = if body.is_some() { http.post(url) } else { http.get(url) };
    if let Some(value) = body {
        request = request.json(&value);
    }
    let response = request.send().await.map_err(|e| redact(token, &e.to_string()))?;
    let status = response.status();
    let bytes = crate::net::read_capped(response, MAX_ANSWER)
        .await
        .map_err(|e| redact(token, &e))?;
    let value: Value = serde_json::from_slice(&bytes).map_err(|e| redact(token, &e.to_string()))?;
    if value.get("ok") != Some(&Value::Bool(true)) {
        let detail = value
            .get("description")
            .and_then(|d| d.as_str())
            .map(str::to_string)
            .unwrap_or_else(|| crate::net::error_detail(&bytes));
        return Err(redact(token, &format!("Telegram: {detail} (HTTP {status})")));
    }
    Ok(value.get("result").cloned().unwrap_or(Value::Null))
}

/// New updates since `offset`. `: 0` means "from the very beginning"; callers
/// drain that first batch without showing it so only *new* messages are seen.
pub async fn get_updates(token: &str, offset: i64, timeout: u64) -> Result<Vec<Value>, String> {
    let timeout = timeout.min(20);
    let allowed = json!(["message"]).to_string();
    let result = call(
        token,
        "getUpdates",
        &[
            ("offset", offset.to_string()),
            ("timeout", timeout.to_string()),
            ("allowed_updates", allowed),
        ],
        None,
        Duration::from_secs(timeout + SHORT_TIMEOUT.as_secs()),
    )
    .await?;
    Ok(result.as_array().cloned().unwrap_or_default())
}

/// The bot's own `@username` and display name, used to spot mentions in groups.
pub async fn get_me(token: &str) -> Result<(String, String), String> {
    let result = call(token, "getMe", &[], None, SHORT_TIMEOUT).await?;
    let username = result.get("username").and_then(|u| u.as_str()).unwrap_or("").trim().to_string();
    let name = result
        .get("first_name")
        .and_then(|n| n.as_str())
        .unwrap_or("KAI")
        .trim()
        .to_string();
    Ok((username, name))
}

/// Sends a plain-text reply. No parse mode: a message the model wrote must never
/// be interpreted as markup by the client.
pub async fn send_message(token: &str, chat_id: &str, text: &str) -> Result<(), String> {
    call(
        token,
        "sendMessage",
        &[],
        Some(json!({ "chat_id": chat_id, "text": text })),
        SHORT_TIMEOUT,
    )
    .await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_token_stays_out_of_errors() {
        let secret = "123456:ABC-hush-hush";
        let message = "401 Unauthorized for bot123456:ABC-hush-hush";
        let shown = redact(secret, message);
        assert!(!shown.contains(secret));
        assert!(shown.contains("[redacted]"));
    }

    #[test]
    fn the_endpoint_is_the_official_api() {
        assert_eq!(base("tok"), "https://api.telegram.org/bottok/");
    }
}
