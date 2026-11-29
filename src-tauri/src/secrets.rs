//! Secrets (e.g. the GitHub token) live in the OS credential store,
//! never in the SQLite database or on disk in plain text.

const SERVICE: &str = "com.atharvas.orbit";

/// The only secrets the app stores. Anything else is refused, so the webview
/// can't use these commands as a general credential-store reader or writer.
const ALLOWED_KEYS: &[&str] = &["github_token"];
const MAX_SECRET_LEN: usize = 4096;

fn entry(key: &str) -> Result<keyring::Entry, String> {
    if !ALLOWED_KEYS.contains(&key) {
        return Err(format!("unknown secret \"{key}\""));
    }
    keyring::Entry::new(SERVICE, key).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn set_secret(key: String, value: String) -> Result<(), String> {
    if value.is_empty() || value.len() > MAX_SECRET_LEN {
        return Err("secret is empty or too long".into());
    }
    entry(&key)?.set_password(&value).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_secret(key: String) -> Result<Option<String>, String> {
    match entry(&key)?.get_password() {
        Ok(v) => Ok(Some(v)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}

#[tauri::command]
pub fn delete_secret(key: String) -> Result<(), String> {
    match entry(&key)?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(e.to_string()),
    }
}
