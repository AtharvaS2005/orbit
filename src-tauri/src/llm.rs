//! Bridge to a local Ollama server for the Orbit assistant.
//!
//! The address is fixed to this computer (127.0.0.1:11434), redirects are refused,
//! and only the chat fields Orbit uses are forwarded, so the webview can't use this
//! command to reach any other host or Ollama endpoint (pulling or deleting models, etc.).

use serde_json::{json, Map, Value};
use std::time::Duration;

const OLLAMA: &str = "http://127.0.0.1:11434";
/// Images are sent base64-encoded; keep a whole request well under what a local model can use.
const MAX_REQUEST_BYTES: usize = 24 * 1024 * 1024;
const CHAT_FIELDS: [&str; 6] = ["model", "messages", "tools", "think", "options", "keep_alive"];

fn client(timeout: Duration) -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .connect_timeout(Duration::from_secs(3))
        .timeout(timeout)
        .no_proxy()
        .build()
        .map_err(|e| e.to_string())
}

fn not_running(e: reqwest::Error) -> String {
    if e.is_connect() {
        "Ollama isn't running. Start the Ollama app, then try again.".into()
    } else if e.is_timeout() {
        "The local model took too long to answer.".into()
    } else {
        format!("Couldn't reach Ollama: {e}")
    }
}

/// Is Ollama running, and which models are installed?
#[tauri::command]
pub async fn llm_status() -> Result<Value, String> {
    let c = client(Duration::from_secs(5))?;
    let version: Value = match c.get(format!("{OLLAMA}/api/version")).send().await {
        Ok(r) => r.json().await.unwrap_or(Value::Null),
        Err(_) => return Ok(json!({ "running": false, "models": [] })),
    };
    let tags: Value = c
        .get(format!("{OLLAMA}/api/tags"))
        .send()
        .await
        .map_err(not_running)?
        .json()
        .await
        .map_err(|e| e.to_string())?;
    // Add each model's capabilities ("tools", "vision", "thinking"…) so the app can pick sensible defaults.
    let mut models = tags.get("models").and_then(Value::as_array).cloned().unwrap_or_default();
    for m in models.iter_mut() {
        let Some(name) = m.get("name").and_then(Value::as_str).map(str::to_owned) else { continue };
        let caps = match c.post(format!("{OLLAMA}/api/show")).json(&json!({ "model": name })).send().await {
            Ok(r) => r.json::<Value>().await.ok().and_then(|v| v.get("capabilities").cloned()).unwrap_or(json!([])),
            Err(_) => json!([]),
        };
        if let Value::Object(obj) = m {
            obj.insert("capabilities".into(), caps);
        }
    }
    Ok(json!({ "running": true, "version": version.get("version"), "models": models }))
}

/// Only the fields Orbit uses are forwarded, and streaming is always off.
fn sanitize(request: Value) -> Result<Value, String> {
    let Value::Object(input) = request else {
        return Err("Invalid request".into());
    };
    let mut out = Map::new();
    for key in CHAT_FIELDS {
        if let Some(v) = input.get(key) {
            out.insert(key.to_string(), v.clone());
        }
    }
    match out.get("model") {
        Some(Value::String(m)) if !m.is_empty() && m.len() <= 200 => {}
        _ => return Err("Pick a model first".into()),
    }
    if !matches!(out.get("messages"), Some(Value::Array(_))) {
        return Err("Invalid request".into());
    }
    out.insert("stream".into(), Value::Bool(false));
    let body = Value::Object(out);
    if body.to_string().len() > MAX_REQUEST_BYTES {
        return Err("That conversation is too large. Start a new chat or attach a smaller image.".into());
    }
    Ok(body)
}

/// One chat turn against the local model (non-streaming; tool calls come back in the message).
#[tauri::command]
pub async fn llm_chat(request: Value) -> Result<Value, String> {
    let body = sanitize(request)?;
    let res = client(Duration::from_secs(600))?
        .post(format!("{OLLAMA}/api/chat"))
        .json(&body)
        .send()
        .await
        .map_err(not_running)?;
    let status = res.status();
    let value: Value = res.json().await.map_err(|e| e.to_string())?;
    if !status.is_success() {
        let msg = value.get("error").and_then(Value::as_str).unwrap_or("request failed");
        return Err(format!("Ollama: {msg}"));
    }
    Ok(value)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn drops_unknown_fields_and_forces_no_stream() {
        let body = sanitize(json!({ "model": "qwen3:8b", "messages": [], "stream": true, "insecure": true, "name": "x" })).unwrap();
        assert_eq!(body["stream"], json!(false));
        assert!(body.get("insecure").is_none());
        assert!(body.get("name").is_none());
    }

    #[test]
    fn needs_model_and_messages() {
        assert!(sanitize(json!({ "messages": [] })).is_err());
        assert!(sanitize(json!({ "model": "qwen3:8b" })).is_err());
        assert!(sanitize(json!("hello")).is_err());
    }
}
