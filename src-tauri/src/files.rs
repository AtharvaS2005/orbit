//! Opening resources that live on this PC.
//!
//! The webview never gets a blanket "open any path" permission. Instead these
//! commands check every path in Rust first:
//! - it must be a full path on a local drive (no network shares, device paths
//!   or `..` segments), so a saved link can't reach out to another machine;
//! - it must exist; symlinks and junctions are resolved before checking;
//! - files that would *run* something when opened (programs, scripts,
//!   installers, shortcuts, disk images…) are refused. They can still be shown
//!   in File Explorer, which never runs anything.

use std::path::{Component, Path, PathBuf};
use tauri::{AppHandle, Runtime};
use tauri_plugin_opener::OpenerExt;

/// Extensions whose default Windows action executes code or mounts something.
const BLOCKED_EXTENSIONS: &[&str] = &[
    // programs and installers
    "exe", "com", "scr", "pif", "msi", "msp", "mst", "appx", "appxbundle", "msix", "msixbundle", "application", "appref-ms",
    "gadget", "cpl", "msc", "dll", "ocx", "sys", "drv", "jar",
    // scripts
    "bat", "cmd", "ps1", "psm1", "psd1", "ps1xml", "psc1", "vbs", "vbe", "js", "jse", "wsf", "wsh", "ws", "hta", "py", "pyw",
    "pyz", "pyc", "rb", "pl", "sh",
    // shortcuts and shell objects that redirect elsewhere
    "lnk", "url", "website", "scf", "shb", "shs", "settingcontent-ms", "library-ms", "search-ms", "searchconnector-ms",
    // system configuration
    "reg", "inf", "ins", "isp", "diagcab", "chm", "hlp", "theme", "themepack",
    // disk images (mounting one can autorun content)
    "iso", "img", "vhd", "vhdx",
    // Office add-ins load code without the usual macro prompt
    "xll", "xlam", "ppam", "wll",
];

fn err(msg: &str) -> String {
    msg.to_string()
}

/// True for `C:\…` style paths (and their `\\?\C:\…` canonical form) only.
fn is_local_drive(p: &Path) -> bool {
    #[cfg(windows)]
    {
        use std::path::Prefix;
        matches!(
            p.components().next(),
            Some(Component::Prefix(pre)) if matches!(pre.kind(), Prefix::Disk(_) | Prefix::VerbatimDisk(_))
        )
    }
    #[cfg(not(windows))]
    {
        p.is_absolute()
    }
}

/// `\\?\C:\x` → `C:\x`, so Explorer and file associations get an ordinary path.
fn strip_verbatim(p: PathBuf) -> PathBuf {
    let s = p.to_string_lossy();
    match s.strip_prefix(r"\\?\") {
        Some(rest) if !rest.starts_with("UNC\\") => PathBuf::from(rest),
        _ => p,
    }
}

fn is_blocked_file(p: &Path) -> bool {
    let name = p.file_name().map(|n| n.to_string_lossy().to_lowercase()).unwrap_or_default();
    // Alternate data streams ("notes.txt:evil.exe") are never legitimate here.
    if name.contains(':') {
        return true;
    }
    BLOCKED_EXTENSIONS.iter().any(|ext| name.ends_with(&format!(".{ext}")))
}

/// Validate a user-supplied path and return the resolved, safe-to-open path.
pub fn check_local_path(raw: &str) -> Result<PathBuf, String> {
    let raw = raw.trim();
    if raw.is_empty() || raw.len() > 1024 || raw.contains('\0') {
        return Err(err("That isn't a valid path."));
    }
    let p = Path::new(raw);
    if !p.is_absolute() || !is_local_drive(p) {
        return Err(err("Only full paths on this PC's drives can be opened (like C:\\…). Network paths are not allowed."));
    }
    if p.components().any(|c| matches!(c, Component::ParentDir)) {
        return Err(err("Paths with \"..\" are not allowed."));
    }
    let resolved = std::fs::canonicalize(p).map_err(|_| err("Not found. It may have been moved, renamed or deleted."))?;
    // A junction or symlink could point at a network share; check the target too.
    if !is_local_drive(&resolved) {
        return Err(err("That path points to a network location, which Orbit won't open."));
    }
    Ok(strip_verbatim(resolved))
}

#[tauri::command]
pub fn open_local_path<R: Runtime>(app: AppHandle<R>, path: String) -> Result<(), String> {
    let target = check_local_path(&path)?;
    if target.is_file() && is_blocked_file(&target) {
        return Err(err("Programs, scripts and shortcuts can't be launched from Orbit. Use \"Show in folder\" instead."));
    }
    app.opener().open_path(target.to_string_lossy(), None::<&str>).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn reveal_local_path<R: Runtime>(app: AppHandle<R>, path: String) -> Result<(), String> {
    let target = check_local_path(&path)?;
    app.opener().reveal_item_in_dir(target).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn blocks_runnable_files() {
        for f in ["setup.EXE", "x.ps1", "a.lnk", "b.Url", "run.py", "disk.iso", "notes.txt:evil.exe", "x.settingcontent-ms"] {
            assert!(is_blocked_file(Path::new(f)), "{f}");
        }
        for f in ["ch3.pdf", "notes.md", "model.ipynb", "data.csv", "paper.docx", "exe.txt"] {
            assert!(!is_blocked_file(Path::new(f)), "{f}");
        }
    }

    #[cfg(windows)]
    #[test]
    fn rejects_remote_and_relative_paths() {
        for p in [r"\\server\share\x.pdf", r"\\?\UNC\server\share", r"\\.\PhysicalDrive0", r"notes\x.pdf", r"C:\Users\..\Windows", "", "C:"] {
            assert!(check_local_path(p).is_err(), "{p}");
        }
    }

    #[cfg(windows)]
    #[test]
    fn accepts_existing_local_paths() {
        let dir = std::env::temp_dir();
        let got = check_local_path(&dir.to_string_lossy()).expect("temp dir should be allowed");
        assert!(!got.to_string_lossy().starts_with(r"\\?\"));
    }
}
