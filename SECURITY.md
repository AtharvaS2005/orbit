# Security

Orbit is a local-first desktop app: your data stays in a SQLite file on your PC
(`%APPDATA%\com.atharvas.orbit\orbit.db`). The only network service it talks to is
the GitHub API, and only after you connect a token. The assistant uses Ollama on this PC.

## Security audit, Nov 29, 2026

### What was checked

| Area | What was reviewed |
|---|---|
| Tauri shell | `tauri.conf.json` (CSP, windows), `capabilities/default.json`, every Rust command |
| Secrets | How the GitHub token is stored, read, and sent |
| Database | All SQL in `src/db/repo.ts`, migrations, backup export, erase |
| Rendering | XSS sinks (`dangerouslySetInnerHTML`, `innerHTML`, `eval`, `href`s), user and GitHub-supplied text |
| Links and files | The Resources feature: web links, local files and folders, commit links |
| GitHub sync | Request construction, token scope, data from the API |
| Dependencies | `npm audit` (all deps) and `cargo audit` (576 crates) |

### Findings and fixes

| # | Severity | Finding | Fix |
|---|---|---|---|
| 1 | **High** | The webview had permission to open *any* path (`opener:allow-open-path` with `**`). A deny list blocked common executables, but not `.py`, `.msc`, `.iso`, `.settingcontent-ms` and other types that run code when opened. Network paths (`\\server\share`) were allowed too, and opening one makes Windows send your login hash to that server. | Removed the blanket permission. Local files now open through two Rust commands (`src-tauri/src/files.rs`) that only accept full paths on local drives. They reject network, device and `..` paths, resolve symlinks and junctions before checking, and refuse a much larger list of runnable file types (and alternate data streams). "Show in folder" goes through the same check. Unit tests cover all of it. |
| 2 | Medium | `react-router` had 2 advisories: an open redirect via backslash in `<Link>`/`useNavigate`, and constructor injection in SSR hydration. Neither is reachable in Orbit (hash routing, no SSR), but the package was vulnerable. | Upgraded `react-router-dom` 6.28 → 7.18.5. |
| 3 | Medium | `esbuild` ≤ 0.24.2 (inside Vite 5): while `npm run dev` is running, any website you visit can read responses from the dev server. | Upgraded `vite` 5.4 → 6.4.5. `npm audit` now reports **0 vulnerabilities**. |
| 4 | Medium | The secret commands accepted any key name, so the webview could read or write arbitrary entries in Orbit's credential-store namespace. | `secrets.rs` now only allows `github_token`, and rejects empty or oversized values. |
| 5 | Low | Commit links used the URL from the GitHub API directly as an `href`. A `javascript:` URL would run inside the app if it ever got into the database. | Only `http(s)` URLs become links (`safeWebUrl`). `openExternal` refuses anything else before calling the OS. |
| 6 | Low | Repository names were checked with `[\w.-]+/[\w.-]+`, which accepts `../user`. That value went into an authenticated GitHub request path, so a crafted name could hit a different API endpoint with your token. | Strict `owner/name` validation (`REPO_NAME`), enforced in the UI, in `addRepo`, and again in the sync loop. Path segments are URL-encoded. |
| 7 | Low | The Content-Security-Policy had no `object-src`, `base-uri`, `form-action` or `frame-src`. | Added `object-src 'none'; base-uri 'none'; form-action 'none'; frame-src 'none'`, plus explicit `font-src` and `worker-src`. |
| 8 | Low | Resources had no size or type checks at the database layer. | `addResource` limits the link or path to 2048 characters and the title to 200, and only accepts known types. |

### Already in good shape

- **No SQL injection.** Every query that takes user input uses `?` parameters. The only
  interpolated values are fixed table names and a numeric `LIMIT`.
- **No HTML injection.** There is no `dangerouslySetInnerHTML`, `innerHTML` or `eval`. React
  escapes everything, including commit messages from GitHub.
- **The token never touches the database or the backup.** It lives in Windows Credential
  Manager, is only sent to `https://api.github.com`, and the JSON backup leaves out the
  `settings` table.
- **The assistant runs on a local model.** Chat goes through the `llm_chat` Rust command
  (`src-tauri/src/llm.rs`) to Ollama at the fixed address `127.0.0.1:11434`, with redirects
  and proxies off and only the chat fields forwarded, so the webview can't use it to reach
  another host or Ollama's model-management endpoints. Your data never leaves the PC.
  Guard rails (`src/lib/guards.ts`, `src/lib/assistant.ts`), because a small local model can
  misread a request or follow text hidden in your data:
  - Every change (logging work, changing a status) is shown in a confirmation card and only
    runs after you click Confirm. The card shows exactly what will run, plus warnings (wrong
    day, an activity you didn't mention, "finished" when you didn't say so, duplicates).
  - A change is refused outright unless your own latest message asks for one, so instructions
    inside a description, resource title, commit message or screenshot can't trigger it.
  - Text from your data that reads like orders to an AI is labelled before the model sees it,
    and image text is wrapped as data.
  - Hard limits: 16h per entry and 24h per day, no future dates or dates over a year back,
    3 changes and 2 opened resources per message, 6 model steps per message, no repeated calls.
  - If a reply claims or promises a change that didn't happen, the chat says nothing changed.
  - The assistant can't delete anything or edit projects, activities or plans, and it only
    opens resources you attached, through the same checks as the Open button.
  - Old messages are trimmed to fit the model's context, so the rules are never cut off.
- **Release builds** have no developer tools and no console window, and the frontend is
  bundled (no remote code is loaded).

### Accepted risks

| Item | Why it's acceptable |
|---|---|
| `libsqlite3-sys` 0.30.1 (RUSTSEC-2026-0459, SQLite < 3.54) | The bug needs an attacker-crafted database **and** WAL file to be opened. Orbit only opens its own database in your AppData, and anyone who can write there already controls your data. The fix needs `sqlx` 0.9, which `tauri-plugin-sql` doesn't support yet. Re-check when the plugin updates. |
| `rsa` 0.9 (RUSTSEC-2023-0071) | It's listed in `Cargo.lock` through `sqlx`'s MySQL driver, but it isn't compiled into Orbit (`cargo tree -e normal` doesn't include it), and Orbit does no RSA. |
| Unmaintained-crate warnings (`chrono`, `zvariant`, `proc-macro-error`, `glib`) | These are transitive Tauri dependencies (mostly Linux-only), with no known vulnerability. |
| `sql:allow-execute` | The SQL plugin lets the frontend run statements on Orbit's own database. That's how the app works, and the CSP plus the absence of HTML-injection sinks are the controls in front of it. |
| Browser dev mode stores the token in `sessionStorage` | Only in `npm run dev` in a browser, never in the desktop app. It's cleared when the tab closes. |

## Re-running the audit

```powershell
npm audit
```

```powershell
cd src-tauri; cargo audit; cargo test --lib
```

## Reporting a problem

Please open a private security advisory on the GitHub repository rather than a public issue.
