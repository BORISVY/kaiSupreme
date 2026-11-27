// Web search for chat models that speak the OpenAI API (Settings → Chat → Web
// search in chat). Off by default: nothing here runs while the switch is off.
//
// No arbitrary URL comes from the model. Two fixed hosts, no account and no
// key: DuckDuckGo's instant answers first, Bing's public RSS when DuckDuckGo
// has nothing (a stock quote, for instance). Every search puts a card on the
// island and waits for Allow — never a silent request, never a hidden timer.

use std::time::Duration;

use reqwest::Url;
use serde_json::{json, Value};
use tauri::AppHandle;

use crate::i18n::{t, tf};
use crate::{net, voice};

const DUCKDUCKGO: &str = "https://api.duckduckgo.com/";
const BING: &str = "https://www.bing.com/search";
/// A query longer than this is cut: it is a search phrase, not a document.
const MAX_QUERY: usize = 200;
/// A result line longer than this is cut before it reaches the model.
const MAX_LINE: usize = 400;
const MAX_RESULTS: usize = 5;
const MAX_TEXT: usize = 4000;
const MAX_BODY: usize = 1024 * 1024;

/// The OpenAI function tool, handed to the model only while the switch is on.
pub fn tool() -> Value {
    json!({
        "type": "function",
        "function": {
            "name": "web_search",
            "description": "Look up current information on the web: prices, quotes, news, weather, facts you are unsure about. The user is asked to allow each search before it runs. Returns short results with their source links.",
            "parameters": {
                "type": "object",
                "properties": {
                    "query": { "type": "string", "description": "The search phrase" }
                },
                "required": ["query"],
                "additionalProperties": false
            }
        }
    })
}

/// One line of search text: whitespace collapsed, controls dropped, capped.
pub fn clean_query(raw: &str) -> String {
    // Cut by characters, not bytes: a 200th byte could fall inside an accent.
    let single: String = raw
        .chars()
        .map(|c| if c.is_control() { ' ' } else { c })
        .take(MAX_QUERY)
        .collect();
    single.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// One search, behind the island's Allow/Deny card. The returned text is for
/// the model, not a user-facing message: the chat answers in the user's tongue.
pub async fn run(app: &AppHandle, raw: &str) -> Result<String, String> {
    let query = clean_query(raw);
    if query.is_empty() {
        return Err("Ask what to search for first.".into());
    }
    let title = t("Allow web search?");
    let detail = tf(
        "Search the web for {query}? DuckDuckGo (or Bing) will receive the query.",
        &[("query", &query)],
    );
    if !voice::confirm_action(app, &title, &detail) {
        return Err("The web search was not allowed.".into());
    }

    let mut ddg = Url::parse(DUCKDUCKGO).map_err(|e| e.to_string())?;
    ddg.query_pairs_mut()
        .append_pair("q", &query)
        .append_pair("format", "json")
        .append_pair("no_html", "1")
        .append_pair("skip_disambig", "1");
    let mut results = match get(ddg).await {
        Ok(bytes) => instant_answers(&bytes),
        Err(_) => Vec::new(),
    };
    let mut source = "DuckDuckGo";
    if results.is_empty() {
        let mut bing = Url::parse(BING).map_err(|e| e.to_string())?;
        bing.query_pairs_mut()
            .append_pair("q", &query)
            .append_pair("format", "rss");
        let bytes = get(bing).await?;
        results = rss_results(&bytes);
        source = "Bing";
    }
    if results.is_empty() {
        return Ok(format!("No web results for {query}."));
    }
    let mut text = format!("Web results from {source}:\n");
    for line in results {
        if text.len() + line.len() > MAX_TEXT {
            break;
        }
        text.push_str("- ");
        text.push_str(&line);
        text.push('\n');
    }
    Ok(text)
}

/// A GET to one of the two fixed hosts, with a cap on body and time.
async fn get(url: Url) -> Result<Vec<u8>, String> {
    let client = net::client(&url, Duration::from_secs(20))?;
    let response = client
        .get(url.clone())
        .header("User-Agent", "KAI/0.5 (personal assistant)")
        .send()
        .await
        .map_err(|e| tf("Network error: {error}", &[("error", &e.to_string())]))?;
    if !response.status().is_success() {
        return Err(format!("HTTP {}", response.status().as_u16()));
    }
    net::read_capped(response, MAX_BODY).await
}

/// DuckDuckGo's instant answer: an answer, an abstract, then related topics.
fn instant_answers(bytes: &[u8]) -> Vec<String> {
    let Ok(value) = serde_json::from_slice::<Value>(bytes) else { return Vec::new() };
    let mut out = Vec::new();
    for key in ["Answer", "AbstractText"] {
        let text = value[key].as_str().unwrap_or("").trim();
        if !text.is_empty() {
            out.push(cut(text));
        }
    }
    if let Some(topics) = value["RelatedTopics"].as_array() {
        for topic in topics {
            let text = topic["Text"].as_str().unwrap_or("").trim();
            if text.is_empty() {
                continue;
            }
            let url = topic["FirstURL"].as_str().unwrap_or("").trim();
            let line = if url.is_empty() { text.to_string() } else { format!("{text} — {url}") };
            out.push(cut(&line));
            if out.len() >= MAX_RESULTS {
                break;
            }
        }
    }
    out.truncate(MAX_RESULTS);
    out
}

/// Bing's public RSS: title, description and link of each item.
fn rss_results(bytes: &[u8]) -> Vec<String> {
    let Ok(xml) = std::str::from_utf8(bytes) else { return Vec::new() };
    let mut out = Vec::new();
    for item in xml.split("<item>").skip(1) {
        let item = item.split("</item>").next().unwrap_or(item);
        let title = tag(item, "title");
        if title.is_empty() {
            continue;
        }
        let link = tag(item, "link");
        let description = tag(item, "description");
        let line = if description.is_empty() {
            format!("{title} — {link}")
        } else {
            format!("{title}: {description} — {link}")
        };
        out.push(cut(&line));
        if out.len() >= MAX_RESULTS {
            break;
        }
    }
    out
}

fn cut(text: &str) -> String {
    let mut short: String = text.chars().take(MAX_LINE).collect();
    if text.chars().count() > MAX_LINE {
        short.push('…');
    }
    short
}

fn tag(item: &str, name: &str) -> String {
    let open = format!("<{name}>");
    let close = format!("</{name}>");
    let Some(start) = item.find(&open) else { return String::new() };
    let rest = &item[start + open.len()..];
    let Some(end) = rest.find(&close) else { return String::new() };
    strip_tags(&rest[..end])
}

fn strip_tags(text: &str) -> String {
    let mut plain = String::new();
    let mut inside = false;
    for c in text.chars() {
        match c {
            '<' => inside = true,
            '>' => inside = false,
            _ if !inside => plain.push(c),
            _ => {}
        }
    }
    decode(plain.trim())
}

fn decode(text: &str) -> String {
    text.replace("&amp;", "&")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&apos;", "'")
        .replace("&nbsp;", " ")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn query_is_one_short_line() {
        assert_eq!(clean_query("  cotação\n PETR4 \t hoje  "), "cotação PETR4 hoje");
        assert_eq!(clean_query(""), "");
        assert!(clean_query(&"x".repeat(500)).chars().count() <= MAX_QUERY);
        assert!(clean_query(&"é".repeat(500)).chars().count() <= MAX_QUERY);
    }

    #[test]
    fn instant_answers_keep_only_text() {
        let json = json!({
            "Answer": "",
            "AbstractText": "Nemotron is a family of models.",
            "RelatedTopics": [
                { "Text": "NVIDIA", "FirstURL": "https://example.com/n" },
                { "Text": "", "FirstURL": "https://example.com/empty" }
            ]
        });
        let out = instant_answers(json.to_string().as_bytes());
        assert_eq!(out.len(), 2);
        assert!(out[0].contains("Nemotron"));
        assert!(out[1].contains("https://example.com/n"));
    }

    #[test]
    fn rss_results_decode_entities_and_drop_tags() {
        let xml = "<?xml?><channel><item><title>Dólar &amp; euro</title><link>https://example.com/a</link><description><b>Cotação</b> hoje</description></item></channel>";
        let out = rss_results(xml.as_bytes());
        assert_eq!(out.len(), 1);
        assert!(out[0].starts_with("Dólar & euro"));
        assert!(out[0].contains("Cotação hoje"));
        assert!(out[0].contains("https://example.com/a"));
    }

    #[test]
    fn a_missing_answer_reads_as_no_results() {
        assert!(instant_answers(b"{}").is_empty());
        assert!(rss_results(b"<rss></rss>").is_empty());
    }

    #[test]
    fn the_tool_is_offered_by_name() {
        assert_eq!(tool()["function"]["name"], "web_search");
    }
}
