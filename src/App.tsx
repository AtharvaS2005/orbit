import { useEffect, useState } from "react";
import { Link, NavLink, Navigate, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { CommandPalette } from "./components/CommandPalette";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { DialogProvider, useDialogs } from "./components/dialogs";
import { Dot } from "./components/ui";
import { db } from "./db";
import { isTauri } from "./db/driver";
import { isEmpty, setSetting } from "./db/repo";
import { activityKey } from "./db/types";
import { seedDemo } from "./db/seed";
import { useWorkspace, type Workspace } from "./lib/workspace";
import ActivityDetail from "./views/ActivityDetail";
import GitHub from "./views/GitHub";
import Graph from "./views/Graph";
import Overview from "./views/Overview";
import ProjectDetail from "./views/ProjectDetail";
import Projects from "./views/Projects";
import Settings from "./views/Settings";
import Timeline from "./views/Timeline";
import WorkLog from "./views/WorkLog";

const NAV = [
  { to: "/", label: "Overview", icon: "◉" },
  { to: "/projects", label: "Projects", icon: "▤" },
  { to: "/timeline", label: "Timeline", icon: "▬" },
  { to: "/graph", label: "Graph", icon: "⬡" },
  { to: "/log", label: "Work log", icon: "≡" },
  { to: "/github", label: "GitHub", icon: "⎇" },
  { to: "/settings", label: "Settings", icon: "⚙" },
];

export default function App() {
  const [state, setState] = useState<"loading" | "welcome" | "ready" | { error: string }>("loading");

  useEffect(() => {
    (async () => {
      try {
        await db();
        setState((await isEmpty()) ? "welcome" : "ready");
      } catch (e) {
        console.error(e);
        setState({ error: String(e) });
      }
    })();
  }, []);

  if (state === "loading") return <div className="empty">Opening database…</div>;
  if (typeof state === "object")
    return (
      <div className="empty">
        <b>Could not open the database</b>
        <span className="mono">{state.error}</span>
      </div>
    );
  if (state === "welcome") return <Welcome onDone={() => setState("ready")} />;

  return (
    <DialogProvider>
      <Shell />
    </DialogProvider>
  );
}

function Welcome({ onDone }: { onDone: () => void }) {
  return (
    <div className="overlay" style={{ background: "var(--bg)", paddingTop: "18vh" }}>
      <div className="modal" style={{ width: 460 }}>
        <div className="panel-body" style={{ padding: 28, textAlign: "center" }}>
          <img src="/orbit.svg" alt="" width={56} height={56} />
          <h1 style={{ fontSize: 20, margin: "14px 0 6px" }}>Welcome to Orbit</h1>
          <p className="dim" style={{ margin: "0 0 20px" }}>
            Plan projects by week, log the work you actually do, and see where you stand. Your data stays on this
            machine{isTauri() ? "" : " (browser dev mode: stored in IndexedDB)"}.
          </p>
          <div style={{ display: "flex", gap: 8, justifyContent: "center" }}>
            <button
              className="btn primary"
              onClick={async () => {
                await seedDemo();
                onDone();
              }}
            >
              Explore with demo data
            </button>
            <button
              className="btn"
              onClick={async () => {
                await setSetting("onboarded", "1");
                onDone();
              }}
            >
              Start empty
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function Shell() {
  const ws = useWorkspace();
  const { logWork, newProject } = useDialogs();
  const loc = useLocation();
  const navigate = useNavigate();
  const [paletteOpen, setPaletteOpen] = useState(false);

  // Single-key shortcuts: L = log work, G then O/P/T/G/L/H = go to view.
  useEffect(() => {
    let gPressed = 0;
    const GO: Record<string, string> = { o: "/", p: "/projects", t: "/timeline", g: "/graph", l: "/log", h: "/github" };
    const onKey = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement)?.closest("input, textarea, select, [contenteditable]");
      if (typing || e.ctrlKey || e.metaKey || e.altKey || document.querySelector(".overlay")) return;
      const k = e.key.toLowerCase();
      if (Date.now() - gPressed < 800 && GO[k]) {
        gPressed = 0;
        navigate(GO[k]);
      } else if (k === "g") gPressed = Date.now();
      else if (k === "l") logWork();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [logWork, navigate]);

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">
          <img src="/orbit.svg" alt="" />
          <b>ORBIT</b>
          <small>v0.1</small>
        </div>
        <nav className="nav">
          {NAV.map((n) => (
            <NavLink key={n.to} to={n.to} end={n.to === "/"}>
              <span style={{ width: 14, textAlign: "center", opacity: 0.8 }}>{n.icon}</span>
              {n.label}
            </NavLink>
          ))}
          <div className="nav-section" style={{ display: "flex", alignItems: "center" }}>
            Projects
            <button className="btn ghost sm" style={{ marginLeft: "auto", padding: "0 6px" }} onClick={newProject} title="New project">
              +
            </button>
          </div>
          {ws?.projects.map((p) => (
            <NavLink key={p.id} to={`/projects/${p.id}`}>
              <span className="dot" style={{ background: p.color }} />
              <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{p.name}</span>
              <span className="count">{ws.activities.filter((a) => a.project_id === p.id && a.status !== "done").length}</span>
            </NavLink>
          ))}
        </nav>
        <div className="sidebar-foot">
          {isTauri() ? "Local SQLite" : "Browser dev mode · IndexedDB"}
          <br />
          <kbd style={{ marginLeft: 0 }}>Ctrl K</kbd> search · <kbd style={{ marginLeft: 0 }}>L</kbd> log · <kbd style={{ marginLeft: 0 }}>G</kbd> go
        </div>
      </aside>
      <main className="main">
        <header className="topbar">
          <Crumbs ws={ws} path={loc.pathname} />
          <button className="search-trigger" onClick={() => setPaletteOpen(true)}>
            Search or jump to… <kbd>Ctrl K</kbd>
          </button>
        </header>
        <CommandPalette ws={ws} open={paletteOpen} setOpen={setPaletteOpen} />
        <div className={loc.pathname === "/graph" ? "content flush" : "content"}>
          <ErrorBoundary resetKey={loc.pathname}>
          <Routes>
            <Route path="/" element={<Overview />} />
            <Route path="/timeline" element={<Timeline />} />
            <Route path="/graph" element={<Graph />} />
            <Route path="/projects" element={<Projects />} />
            <Route path="/projects/:id" element={<ProjectDetail />} />
            <Route path="/activities/:id" element={<ActivityDetail />} />
            <Route path="/log" element={<WorkLog />} />
            <Route path="/github" element={<GitHub />} />
            <Route path="/settings" element={<Settings />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
          </ErrorBoundary>
        </div>
      </main>
    </div>
  );
}

function Crumbs({ ws, path }: { ws?: Workspace; path: string }) {
  const parts: { label: React.ReactNode; to?: string }[] = [];
  const [, section, id] = path.split("/");
  if (section === "projects") {
    parts.push({ label: "Projects", to: "/projects" });
    const p = ws?.projects.find((x) => x.id === Number(id));
    if (p) parts.push({ label: <><Dot color={p.color} /> {p.name}</> });
  } else if (section === "activities") {
    const a = ws?.activities.find((x) => x.id === Number(id));
    parts.push({ label: "Projects", to: "/projects" });
    if (a) {
      parts.push({ label: <><Dot color={a.project_color} /> {a.project_name}</>, to: `/projects/${a.project_id}` });
      parts.push({ label: <><span className="mono">{activityKey(a)}</span> {a.name}</> });
    }
  } else {
    const n = NAV.find((x) => x.to === `/${section ?? ""}`);
    parts.push({ label: n?.label ?? "Overview" });
  }
  return (
    <div className="crumbs">
      {parts.map((p, i) => (
        <span key={i} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
          {i > 0 && <span className="sep">/</span>}
          {p.to && i < parts.length - 1 ? (
            <Link to={p.to} style={{ color: "var(--text-dim)", display: "inline-flex", alignItems: "center", gap: 6 }}>
              {p.label}
            </Link>
          ) : (
            <b style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>{p.label}</b>
          )}
        </span>
      ))}
    </div>
  );
}
