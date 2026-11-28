# Orbit

Local-first project command center: plan projects and activities on weekly timelines, track actual progress against the plan, and link GitHub commits to your work. Everything stays on your laptop.

> Status: early prototype (v0.1).

## Features

- **Projects → activities → weekly plan.** Each activity has a week window and an hour estimate, spread across weeks as an editable allocation grid.
- **Work log.** Log hours against an activity (press `L` anywhere). Orbit compares planned-to-date with logged hours to compute pace, variance, health (ahead / on track / at risk / behind / blocked) and a projected finish date.
- **Overview dashboard.** This week's plan vs logged, a 12-week planned/logged/pace chart, a needs-attention list and project health.
- **Timeline.** Gantt view grouped by project with dependency arrows and a today marker. Drag a bar to reschedule it; its weekly plan moves with it.
- **Graph.** Projects, activities and repos as linked objects on a time axis. Click any node for an inspector with its properties and neighbours, and drill down from there.
- **Command palette.** `Ctrl+K` jumps to any project or activity, or runs an action.
- **GitHub.** 12-month contribution calendar (overlaid with days you logged work), streaks, trend, weekday rhythm, and a consistency level. Mention an activity key such as `ORB-3` in a commit message and the commit links to that activity on sync.

### Keyboard

| Key | Action |
|---|---|
| `Ctrl+K` | Command palette |
| `L` | Log work |
| `G` then `O` / `P` / `T` / `G` / `L` / `H` | Overview / Projects / Timeline / Graph / Log / GitHub |

## Stack

- **Tauri 2** desktop shell (Rust), with `tauri-plugin-sql` (SQLite) and `keyring` for secrets
- **React 18 + TypeScript + Vite**
- React Flow (graph), Recharts (charts), cmdk (palette)

## Getting started

Prerequisites: Node 20+, Rust (stable), and on Windows the MSVC C++ build tools plus WebView2.

```bash
npm install
npm run tauri dev     # desktop app
npm run dev           # browser-only dev mode at http://localhost:1420 (data kept in IndexedDB)
npx tauri build       # release build + installers
```

On first launch you can load a demo workspace or start empty. **Settings → Replace with demo data / Erase** switches between them.

### Connecting GitHub

Open **GitHub** and paste a personal access token (classic: `read:user`, plus `repo` if you want commits from private repositories). The desktop app stores it in the OS credential manager. It is never written to the database or to this repository, and it is only sent to `api.github.com`.

## Where is my data?

The desktop app stores its database in the OS app-data folder (Windows: `%APPDATA%\com.atharvas.orbit\orbit.db`). It is never written inside this repository, and `*.db` is git-ignored. **Settings → Export JSON backup** saves a full copy.

## Project layout

```
src/
  db/          driver (Tauri SQL / sql.js), migrations, typed queries, demo seed
  lib/         dates, schedule metrics, GitHub sync, secrets, data hooks
  components/  dialogs, command palette, allocation grid, heatmap, UI primitives
  views/       Overview, Projects, ProjectDetail, ActivityDetail, Timeline, Graph, WorkLog, GitHub, Settings
src-tauri/     Rust shell: SQL plugin + keychain commands
```
