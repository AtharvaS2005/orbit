# Orbit

Local-first project command center: plan projects and activities on weekly timelines, track actual progress against the plan, and link GitHub commits to your work. Everything stays on your laptop.

> Status: early prototype.

## Stack

- **Tauri 2** desktop shell (Rust)
- **React 18 + TypeScript + Vite** front end
- **SQLite** for local storage (via `tauri-plugin-sql`; falls back to `sql.js` + IndexedDB when run in a plain browser for development)

## Getting started

Prerequisites: Node 20+, Rust (stable), and on Windows the MSVC C++ build tools + WebView2.

```bash
npm install
npm run tauri dev     # desktop app
npm run dev           # browser-only dev mode (data kept in IndexedDB)
```

## Where is my data?

The desktop app stores its database in the OS app-data folder (on Windows: `%APPDATA%\com.atharvas.orbit\orbit.db`). It is never written inside this repository, and `*.db` is git-ignored.
