import { db, notifyChange } from "./index";
import { addDays, addWeeks, today, weekStart } from "../lib/dates";

/**
 * Loads a realistic demo workspace relative to the current week so a fresh
 * install has something to explore. Only runs on an empty database.
 */
export async function seedDemo(): Promise<void> {
  const d = await db();
  const w0 = weekStart();
  const W = (n: number) => addWeeks(w0, n);

  const projects = [
    { code: "ORB", name: "Orbit", desc: "This app: local-first project command center.", color: "#3b82f6", start: W(-4), target: addDays(W(6), 4) },
    { code: "ML", name: "Thesis ML pipeline", desc: "Data pipeline and model experiments for the research project.", color: "#a855f7", start: W(-6), target: addDays(W(4), 4) },
    { code: "WEB", name: "Portfolio site", desc: "Personal site with case studies and blog.", color: "#14b8a6", start: W(-2), target: addDays(W(5), 4) },
  ];

  type Act = { p: number; name: string; desc: string; from: number; to: number; est: number; status: string; progress: number; pace: number };
  const acts: Act[] = [
    { p: 0, name: "Data model & SQLite layer", desc: "Schema, migrations, typed queries.", from: -4, to: -3, est: 12, status: "done", progress: 100, pace: 1.1 },
    { p: 0, name: "Planning UI", desc: "Projects, activities, weekly allocation grid.", from: -2, to: 0, est: 18, status: "active", progress: 70, pace: 0.9 },
    { p: 0, name: "Timeline & dashboard", desc: "Gantt view, planned vs actual charts.", from: -1, to: 1, est: 14, status: "active", progress: 40, pace: 0.6 },
    { p: 0, name: "GitHub sync", desc: "Contributions calendar and commit linking.", from: 1, to: 2, est: 10, status: "todo", progress: 0, pace: 0 },
    { p: 0, name: "Graph navigation", desc: "Object graph canvas with drill-down.", from: 2, to: 4, est: 16, status: "todo", progress: 0, pace: 0 },
    { p: 1, name: "Dataset cleaning", desc: "Normalize, dedupe and split the dataset.", from: -6, to: -4, est: 15, status: "done", progress: 100, pace: 1.0 },
    { p: 1, name: "Baseline models", desc: "Logistic regression + gradient boosting baselines.", from: -3, to: -1, est: 18, status: "active", progress: 80, pace: 0.85 },
    { p: 1, name: "Transformer experiments", desc: "Fine-tune and compare against baselines.", from: -1, to: 2, est: 30, status: "blocked", progress: 15, pace: 0.4 },
    { p: 1, name: "Write-up", desc: "Results chapter draft.", from: 3, to: 4, est: 12, status: "todo", progress: 0, pace: 0 },
    { p: 2, name: "Design system", desc: "Type scale, colors, components.", from: -2, to: -1, est: 8, status: "done", progress: 100, pace: 1.2 },
    { p: 2, name: "Case study pages", desc: "Three project write-ups.", from: 0, to: 2, est: 12, status: "active", progress: 25, pace: 1.0 },
    { p: 2, name: "Deploy & analytics", desc: "Hosting, domain, privacy-friendly analytics.", from: 4, to: 5, est: 4, status: "todo", progress: 0, pace: 0 },
  ];

  const projectIds: number[] = [];
  for (const p of projects) {
    const r = await d.execute(
      "INSERT INTO projects (code, name, description, color, status, start_date, target_date) VALUES (?, ?, ?, ?, 'active', ?, ?)",
      [p.code, p.name, p.desc, p.color, p.start, p.target],
    );
    projectIds.push(r.lastInsertId);
  }

  const seqs = [0, 0, 0];
  const actIds: number[] = [];
  const t = today();
  const notes = ["Implementation", "Debugging", "Research & reading", "Refactor", "Review & cleanup", "Pairing / notes"];
  let noteIx = 0;

  for (const a of acts) {
    seqs[a.p] += 1;
    const r = await d.execute(
      "INSERT INTO activities (project_id, seq, name, description, status, start_week, end_week, estimate_hours, progress) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
      [projectIds[a.p], seqs[a.p], a.name, a.desc, a.status, W(a.from), W(a.to), a.est, a.progress],
    );
    actIds.push(r.lastInsertId);
    const weeks = a.to - a.from + 1;
    const per = Math.round((a.est / weeks) * 2) / 2;
    for (let i = a.from; i <= a.to; i++) {
      await d.execute("INSERT INTO allocations (activity_id, week_start, planned_hours, deliverable) VALUES (?, ?, ?, ?)", [
        r.lastInsertId,
        W(i),
        per,
        i === a.to ? "Wrap up & review" : "",
      ]);
      // Simulated actuals for past/current weeks: spread hours over Mon/Wed/Fri.
      if (i <= 0 && a.pace > 0) {
        const actual = per * a.pace;
        for (const [k, day] of [0, 2, 4].entries()) {
          const date = addDays(W(i), day);
          if (date > t) continue;
          const hours = Math.round((actual / 3) * 2) / 2;
          if (hours <= 0) continue;
          await d.execute("INSERT INTO work_logs (activity_id, date, hours, note) VALUES (?, ?, ?, ?)", [
            r.lastInsertId,
            date,
            hours,
            notes[(noteIx++ + k) % notes.length],
          ]);
        }
      }
    }
  }

  // A few dependencies to make the graph interesting.
  const dep = (a: number, b: number) =>
    d.execute("INSERT INTO dependencies (from_id, to_id) VALUES (?, ?)", [actIds[a], actIds[b]]);
  await dep(0, 1);
  await dep(1, 2);
  await dep(2, 4);
  await dep(5, 6);
  await dep(6, 7);
  await dep(7, 8);
  await dep(9, 10);
  await dep(10, 11);

  await d.execute("INSERT INTO settings (key, value) VALUES ('demo', '1') ON CONFLICT (key) DO UPDATE SET value = '1'");
  notifyChange();
}

/** Wipes every table (keeps the schema). */
export async function resetAll(): Promise<void> {
  const d = await db();
  for (const t of ["commits", "contributions", "repos", "dependencies", "work_logs", "allocations", "activities", "projects", "settings"]) {
    await d.execute(`DELETE FROM ${t}`);
  }
  notifyChange();
}
