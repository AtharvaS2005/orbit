import { Command } from "cmdk";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { activityKey } from "../db/types";
import { HEALTH_COLOR, HEALTH_LABEL } from "../lib/metrics";
import type { Workspace } from "../lib/workspace";
import { useDialogs } from "./dialogs";
import { Dot } from "./ui";

const PAGES: [string, string, string][] = [
  ["Overview", "/", "G O"],
  ["Projects", "/projects", "G P"],
  ["Timeline", "/timeline", "G T"],
  ["Graph", "/graph", "G G"],
  ["Work log", "/log", "G L"],
  ["GitHub", "/github", "G H"],
  ["Settings", "/settings", ""],
];

/** Ctrl/Cmd+K palette: jump to any object or run an action. */
export function CommandPalette({ ws, open, setOpen }: { ws?: Workspace; open: boolean; setOpen: (v: boolean) => void }) {
  const nav = useNavigate();
  const dialogs = useDialogs();
  const [search, setSearch] = useState("");

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === "k" && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        setOpen(!open);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, setOpen]);

  useEffect(() => {
    if (!open) setSearch("");
  }, [open]);

  if (!open) return null;
  const run = (fn: () => void) => {
    setOpen(false);
    fn();
  };

  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && setOpen(false)}>
      <Command label="Command palette" loop onKeyDown={(e) => e.key === "Escape" && setOpen(false)}>
        <Command.Input autoFocus value={search} onValueChange={setSearch} placeholder="Search projects, activities, actions…" />
        <Command.List>
          <Command.Empty>No results.</Command.Empty>
          <Command.Group heading="Actions">
            <Command.Item onSelect={() => run(() => dialogs.logWork())}>
              Log work <span className="hint">L</span>
            </Command.Item>
            <Command.Item onSelect={() => run(dialogs.newProject)}>New project</Command.Item>
            <Command.Item onSelect={() => run(() => dialogs.newActivity())}>New activity</Command.Item>
          </Command.Group>
          <Command.Group heading="Go to">
            {PAGES.map(([label, to, hint]) => (
              <Command.Item key={to} value={`go ${label}`} onSelect={() => run(() => nav(to))}>
                {label}
                {hint && <span className="hint">{hint}</span>}
              </Command.Item>
            ))}
          </Command.Group>
          {ws && (
            <Command.Group heading="Projects">
              {ws.projects.map((p) => (
                <Command.Item key={p.id} value={`project ${p.code} ${p.name}`} onSelect={() => run(() => nav(`/projects/${p.id}`))}>
                  <Dot color={p.color} />
                  <span className="mono faint">{p.code}</span> {p.name}
                </Command.Item>
              ))}
            </Command.Group>
          )}
          {ws && (
            <Command.Group heading="Activities">
              {ws.activities.map((a) => {
                const h = ws.metrics.get(a.id)!.health;
                return (
                  <Command.Item
                    key={a.id}
                    value={`activity ${activityKey(a)} ${a.name} ${a.project_name}`}
                    onSelect={() => run(() => nav(`/activities/${a.id}`))}
                  >
                    <Dot color={a.project_color} />
                    <span className="mono faint">{activityKey(a)}</span> {a.name}
                    <span className="hint" style={{ color: HEALTH_COLOR[h] }}>
                      {HEALTH_LABEL[h]}
                    </span>
                  </Command.Item>
                );
              })}
            </Command.Group>
          )}
        </Command.List>
      </Command>
    </div>
  );
}
