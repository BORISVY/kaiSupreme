// Local retrieval for the agent: find the few passages in the user's allowed
// folders that matter for a question, so the model answers from their own files
// instead of guessing. Pure Rust and lexical (BM25-style): nothing is uploaded,
// no embedding model is downloaded, no extra service is contacted.
//
// Windows first, like the agent that calls it. The index lives in memory only
// and is rebuilt a minute after the last build, so a file the user just saved
// is seen without a restart.

use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

use serde_json::{json, Value};
use tauri::AppHandle;

/// A passage small enough to fit in a prompt with a few others.
const CHARS: usize = 900;
const OVERLAP: usize = 120;
const MAX_FILES: usize = 500;
const MAX_BYTES: usize = 20 * 1024 * 1024;
const MAX_DEPTH: usize = 6;
const KEEP: Duration = Duration::from_secs(60);

const EXTENSIONS: &[&str] = &[
    "txt", "md", "rs", "ts", "tsx", "js", "jsx", "py", "json", "csv", "html", "css",
    "yaml", "yml", "toml", "ini", "sql", "sh",
];

/// Directories never walked, even inside a folder the user allowed.
const SKIP: &[&str] = &[".git", "node_modules", "target", "dist", ".venv", "venv", "__pycache__"];

#[derive(Clone)]
struct Chunk {
    path: String,
    text: String,
    words: Vec<String>,
}

static INDEX: OnceLock<Mutex<Option<(Instant, Vec<Chunk>)>>> = OnceLock::new();

fn cache() -> &'static Mutex<Option<(Instant, Vec<Chunk>)>> {
    INDEX.get_or_init(|| Mutex::new(None))
}

/// The top passages for `query`, as JSON the model can read: path and text.
pub fn search(app: &AppHandle, query: &str, limit: usize) -> Value {
    let query = query.trim();
    if query.is_empty() { return json!("Give me something to look for."); }
    let terms = words(query);
    if terms.is_empty() { return json!("Give me something to look for."); }
    let limit = limit.clamp(1, 8);

    let chunks = {
        let mut slot = cache().lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        let fresh = slot.as_ref().is_some_and(|(at, _)| at.elapsed() < KEEP);
        if !fresh { *slot = Some((Instant::now(), build(app))); }
        slot.as_ref().map(|(_, c)| c.clone()).unwrap_or_default()
    };
    if chunks.is_empty() {
        return json!("No searchable text files in the folders you allowed in Settings → Chat.");
    }

    let total = chunks.len();
    let mut docs: Vec<(&Chunk, f64)> = chunks.iter().filter_map(|chunk| {
        let score = score(&terms, &chunk.words, total, &chunks);
        (score > 0.0).then_some((chunk, score))
    }).collect();
    docs.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap_or(std::cmp::Ordering::Equal));
    if docs.is_empty() { return json!("Nothing in your files matched those words."); }

    let rows: Vec<Value> = docs.into_iter().take(limit).map(|(chunk, score)| {
        json!({ "path": chunk.path, "score": (score * 100.0).round() / 100.0, "text": chunk.text })
    }).collect();
    json!(rows)
}

/// Two passes over the chunks: document frequency for IDF, then the score.
fn score(terms: &[String], words: &[String], total: usize, all: &[Chunk]) -> f64 {
    let n = total.max(1) as f64;
    terms.iter().map(|term| {
        let df = all.iter().filter(|c| c.words.iter().any(|w| w == term)).count() as f64;
        let idf = ((n - df + 0.5) / (df + 0.5) + 1.0).ln();
        let tf = words.iter().filter(|w| *w == term).count() as f64;
        if tf == 0.0 { return 0.0; }
        // Cap a repeated word: a file that says "meeting" 40 times is not 40× better.
        (1.0 + tf.min(5.0).ln()) * idf
    }).sum()
}

/// Lowercase words, Unicode-aware. Accents are kept: pt-BR files stay findable
/// by the words the user actually wrote.
fn words(text: &str) -> Vec<String> {
    text.split(|c: char| !c.is_alphanumeric())
        .filter(|w| w.chars().count() > 1)
        .map(|w| w.to_lowercase())
        .collect()
}

fn build(app: &AppHandle) -> Vec<Chunk> {
    let mut out = Vec::new();
    let mut used = 0usize;
    for root in crate::desktools::roots(app) {
        if out.len() >= MAX_FILES || used >= MAX_BYTES { break; }
        walk(&root, 0, &mut out, &mut used);
    }
    out
}

fn walk(dir: &Path, depth: usize, out: &mut Vec<Chunk>, used: &mut usize) {
    if depth > MAX_DEPTH || out.len() >= MAX_FILES || *used >= MAX_BYTES { return; }
    let Ok(entries) = std::fs::read_dir(dir) else { return };
    let mut paths: Vec<PathBuf> = entries.flatten().map(|e| e.path()).collect();
    paths.sort();
    for path in paths {
        if out.len() >= MAX_FILES || *used >= MAX_BYTES { return; }
        let Ok(kind) = std::fs::symlink_metadata(&path).map(|m| m.file_type()) else { continue };
        if kind.is_symlink() { continue; }
        if kind.is_dir() {
            let name = path.file_name().and_then(|n| n.to_str()).unwrap_or("");
            if name.starts_with('.') || SKIP.contains(&name) { continue; }
            walk(&path, depth + 1, out, used);
        } else if kind.is_file() {
            // Same rule as read_file: a key or credential is never indexed,
            // even if it sits in a folder the user allowed.
            if crate::desktools::secret_file(&path) { continue; }
            let ext = path.extension().and_then(|e| e.to_str()).unwrap_or("").to_ascii_lowercase();
            if !EXTENSIONS.contains(&ext.as_str()) { continue; }
            let Ok(bytes) = std::fs::read(&path) else { continue };
            if bytes.len() > 512 * 1024 || bytes.contains(&0) { continue; }
            *used += bytes.len();
            let text = String::from_utf8_lossy(&bytes).into_owned();
            let shown = path.to_string_lossy().to_string();
            for piece in split(&text) {
                out.push(Chunk { path: shown.clone(), text: piece.clone(), words: words(&piece) });
            }
        }
    }
}

/// Character-based windows with an overlap, on char boundaries so accents are
/// never cut in half. A short file is one chunk.
fn split(text: &str) -> Vec<String> {
    let clean = text.split_whitespace().collect::<Vec<_>>().join(" ");
    let chars: Vec<char> = clean.chars().collect();
    if chars.len() <= CHARS { return vec![clean]; }
    let mut out = Vec::new();
    let mut at = 0usize;
    while at < chars.len() {
        let end = (at + CHARS).min(chars.len());
        out.push(chars[at..end].iter().collect());
        if end == chars.len() { break; }
        at = end.saturating_sub(OVERLAP);
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_short_file_is_one_chunk_and_a_long_one_overlaps() {
        assert_eq!(split("hello  world"), vec!["hello world"]);
        let long = "word ".repeat(400);
        let parts = split(&long);
        assert!(parts.len() > 1);
        assert!(parts[0].chars().count() <= CHARS);
        assert!(parts[1].contains("word"));
    }

    #[test]
    fn words_keep_accents_and_drop_short_noise() {
        assert_eq!(words("Oi, João! a 2 anos"), vec!["oi", "joão", "anos"]);
    }

    #[test]
    fn a_repeated_term_does_not_drown_out_a_rarer_one() {
        let all = vec![
            Chunk { path: "a.md".into(), text: "meeting meeting meeting".into(), words: words("meeting meeting meeting") },
            Chunk { path: "b.md".into(), text: "budget".into(), words: words("budget") },
        ];
        assert!(score(&words("budget"), &all[1].words, 2, &all) > 0.0);
        assert_eq!(score(&words("nothing"), &all[0].words, 2, &all), 0.0);
    }
}
