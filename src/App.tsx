import { useEffect, useState, type ReactNode } from "react";
import {
  ChartGantt,
  FolderKanban,
  GitCommitHorizontal,
  LayoutDashboard,
  NotebookPen,
  Plus,
  Search,
  Settings as SettingsIcon,
  Timer,
  Waypoints,
  type LucideIcon,
} from "lucide-react";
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
import { addDays, fmtShort, weekStart } from "./lib/dates";
import { ThemeProvider, UiSwitch, useTheme } from "./lib/theme";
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

const NAV: { to: string; label: string; icon: LucideIcon; key: string }[] = [
  { to: "/", label: "Overview", icon: LayoutDashboard, key: "O" },
  { to: "/projects", label: "Projects", icon: FolderKanban, key: "P" },
  { to: "/timeline", label: "Timeline", icon: ChartGantt, key: "T" },
  { to: "/graph", label: "Graph", icon: Waypoints, key: "G" },
  { to: "/log", label: "Work log", icon: NotebookPen, key: "L" },
  { to: "/github", label: "GitHub", icon: GitCommitHorizontal, key: "H" },
];

type BootState = "loading" | "welcome" | "ready" | { error: string };

export default function App() {
  const [state, setState] = useState<BootState>("loading");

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

  let body: ReactNode;
  if (state === "loading") body = <div className="empty">Opening database…</div>;
  else if (typeof state === "object")
    body = (
      <div className="empty">
        <b>Could not open the database</b>
        <span className="mono">{state.error}</span>
      </div>
    );
  else if (state === "welcome") body = <Welcome onDone={() => setState("ready")} />;
  else
    body = (
      <DialogProvider>
        <Shell />
      </DialogProvider>
    );
  return <ThemeProvider>{body}</ThemeProvider>;
}

function Welcome({ onDone }: { onDone: () => void }) {
  return (
    <div className="welcome">
      <div className="welcome-card">
        <img src="/orbit.svg" alt="" width={64} height={64} />
        <h1>Welcome to Orbit</h1>
        <p className="dim">
          Plan projects by week, log the work you actually do, and see where you stand. Your data stays on this
          machine{isTauri() ? "" : " (browser dev mode: stored in IndexedDB)"}.
        </p>
        <div className="welcome-actions">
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
        <div className="welcome-ui">
          <span className="faint">Interface</span>
          <UiSwitch />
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
  const { ui } = useTheme();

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

  const routes = (
    <div className={loc.pathname === "/graph" ? "content flush" : "content"}>
      <ErrorBoundary resetKey={loc.pathname}>
        <div className="page" key={loc.pathname}>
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
        </div>
      </ErrorBoundary>
    </div>
  );
  const chrome: ChromeProps = {
    ws,
    path: loc.pathname,
    openPalette: () => setPaletteOpen(true),
    logWork: () => logWork(),
    newProject,
    children: routes,
  };

  return (
    <>
      {ui === "atlas" ? <AtlasShell {...chrome} /> : <NebulaShell {...chrome} />}
      <CommandPalette ws={ws} open={paletteOpen} setOpen={setPaletteOpen} />
    </>
  );
}

interface ChromeProps {
  ws?: Workspace;
  path: string;
  openPalette: () => void;
  logWork: () => void;
  newProject: () => void;
  children: ReactNode;
}

function weekLabel() {
  const w = weekStart();
  return `${fmtShort(w)} – ${fmtShort(addDays(w, 6))}`;
}

const openCount = (ws: Workspace, projectId: number) =>
  ws.activities.filter((a) => a.project_id === projectId && a.status !== "done").length;

/* ---------- Version A: Nebula — floating glass sidebar ---------- */

function NebulaShell({ ws, path, openPalette, logWork, newProject, children }: ChromeProps) {
  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">
          <img src="/orbit.svg" alt="" />
          <div>
            <b>Orbit</b>
            <small>project command center</small>
          </div>
        </div>
        <button className="btn primary block" onClick={logWork}>
          <Timer size={17} /> Log work <kbd>L</kbd>
        </button>
        <nav className="nav">
          <div className="nav-section">Workspace</div>
          {NAV.map((n) => (
            <NavLink key={n.to} to={n.to} end={n.to === "/"}>
              <n.icon size={18} strokeWidth={1.8} />
              {n.label}
              <span className="nav-key">G {n.key}</span>
            </NavLink>
          ))}
          <div className="nav-section with-action">
            Projects
            <button className="icon-btn" onClick={newProject} title="New project" aria-label="New project">
              <Plus size={15} />
            </button>
          </div>
          {ws?.projects.length === 0 && (
            <button className="nav-empty" onClick={newProject}>
              <Plus size={14} /> Create your first project
            </button>
          )}
          {ws?.projects.map((p) => (
            <NavLink key={p.id} to={`/projects/${p.id}`}>
              <span className="dot" style={{ background: p.color, color: p.color }} />
              <span className="ellipsis">{p.name}</span>
              <span className="count">{openCount(ws, p.id)}</span>
            </NavLink>
          ))}
        </nav>
        <div className="sidebar-foot">
          <NavLink to="/settings" className="foot-link">
            <SettingsIcon size={16} /> Settings
          </NavLink>
          <UiSwitch />
          <div className="foot-meta">{isTauri() ? "Local SQLite · offline" : "Browser dev mode · IndexedDB"}</div>
        </div>
      </aside>
      <main className="main">
        <header className="topbar">
          <Crumbs ws={ws} path={path} variant="nebula" />
          <span className="week-chip">Week of {weekLabel()}</span>
          <button className="search-trigger" onClick={openPalette}>
            <Search size={16} /> Search or jump to… <kbd>Ctrl K</kbd>
          </button>
        </header>
        {children}
      </main>
    </div>
  );
}

/* ---------- Version B: Atlas — command-center top navigation ---------- */

function AtlasShell({ ws, path, openPalette, logWork, newProject, children }: ChromeProps) {
  return (
    <div className="shell">
      <header className="atlas-top">
        <Link to="/" className="brand">
          <img src="/orbit.svg" alt="" />
          <b>ORBIT</b>
        </Link>
        <nav className="atlas-nav">
          {NAV.map((n) => (
            <NavLink key={n.to} to={n.to} end={n.to === "/"} title={`${n.label} (G then ${n.key})`}>
              <n.icon size={17} strokeWidth={1.8} />
              <span>{n.label}</span>
            </NavLink>
          ))}
        </nav>
        <button className="search-trigger" onClick={openPalette}>
          <Search size={16} /> <span className="st-label">Search…</span> <kbd>Ctrl K</kbd>
        </button>
        <button className="btn primary" onClick={logWork}>
          <Timer size={16} /> Log work
        </button>
        <NavLink to="/settings" className="icon-btn lg" title="Settings" aria-label="Settings">
          <SettingsIcon size={18} />
        </NavLink>
        <UiSwitch compact />
      </header>
      <div className="atlas-strip">
        <Crumbs ws={ws} path={path} variant="atlas" />
        <div className="strip-projects">
          {ws?.projects.map((p) => (
            <NavLink key={p.id} to={`/projects/${p.id}`} className="proj-chip" title={p.name}>
              <span className="dot" style={{ background: p.color }} />
              {p.code}
              <span className="count">{openCount(ws, p.id)}</span>
            </NavLink>
          ))}
          <button className="proj-chip add" onClick={newProject} title="New project">
            <Plus size={14} /> Project
          </button>
        </div>
        <span className="week-chip">W/C {weekLabel()}</span>
      </div>
      <main className="main">{children}</main>
    </div>
  );
}

function Crumbs({ ws, path, variant }: { ws?: Workspace; path: string; variant: "nebula" | "atlas" }) {
  const parts: { label: ReactNode; to?: string }[] = [];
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
  } else if (section === "settings") {
    parts.push({ label: "Settings" });
  } else {
    // Top-level page: the page itself shows the title, so the bar shows context instead.
    if (variant === "nebula") {
      const h = new Date().getHours();
      const greet = h < 5 ? "Burning the midnight oil" : h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
      return (
        <div className="crumbs greet">
          <b>{greet}</b>
          <span className="faint">{new Date().toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })}</span>
        </div>
      );
    }
    const n = NAV.find((x) => x.to === `/${section ?? ""}`);
    parts.push({ label: "Workspace", to: "/" });
    parts.push({ label: n?.label ?? "Overview" });
  }
  return (
    <div className="crumbs">
      {parts.map((p, i) => (
        <span key={i} className="crumb">
          {i > 0 && <span className="sep">/</span>}
          {p.to && i < parts.length - 1 ? <Link to={p.to}>{p.label}</Link> : <b>{p.label}</b>}
        </span>
      ))}
    </div>
  );
}
