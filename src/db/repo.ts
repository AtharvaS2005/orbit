import { db, notifyChange } from "./index";
import type {
  Activity,
  ActivityRow,
  ActivityStatus,
  Allocation,
  Commit,
  Contribution,
  Dependency,
  Project,
  ProjectStatus,
  Repo,
  Resource,
  ResourceKind,
  WorkLogRow,
} from "./types";
import { addWeeks, weeksBetween } from "../lib/dates";

const ACTIVITY_SELECT = `
  SELECT a.*, p.code AS project_code, p.name AS project_name, p.color AS project_color
  FROM activities a JOIN projects p ON p.id = a.project_id`;

async function write<T>(fn: () => Promise<T>): Promise<T> {
  const r = await fn();
  notifyChange();
  return r;
}

// ---------- Projects ----------

export async function listProjects(): Promise<Project[]> {
  return (await db()).select<Project>("SELECT * FROM projects ORDER BY status = 'done', created_at");
}

export async function getProject(id: number): Promise<Project | undefined> {
  return (await (await db()).select<Project>("SELECT * FROM projects WHERE id = ?", [id]))[0];
}

export interface ProjectInput {
  code: string;
  name: string;
  description: string;
  color: string;
  status: ProjectStatus;
  start_date: string;
  target_date: string | null;
}

export async function createProject(p: ProjectInput): Promise<number> {
  return write(async () => {
    const r = await (await db()).execute(
      "INSERT INTO projects (code, name, description, color, status, start_date, target_date) VALUES (?, ?, ?, ?, ?, ?, ?)",
      [p.code.toUpperCase(), p.name, p.description, p.color, p.status, p.start_date, p.target_date],
    );
    return r.lastInsertId;
  });
}

export async function updateProject(id: number, p: ProjectInput): Promise<void> {
  await write(async () =>
    (await db()).execute(
      "UPDATE projects SET code=?, name=?, description=?, color=?, status=?, start_date=?, target_date=? WHERE id=?",
      [p.code.toUpperCase(), p.name, p.description, p.color, p.status, p.start_date, p.target_date, id],
    ),
  );
}

export async function deleteProject(id: number): Promise<void> {
  await write(async () => (await db()).execute("DELETE FROM projects WHERE id = ?", [id]));
}

// ---------- Activities ----------

export async function listActivities(projectId?: number): Promise<ActivityRow[]> {
  const d = await db();
  return projectId == null
    ? d.select<ActivityRow>(`${ACTIVITY_SELECT} ORDER BY p.created_at, a.start_week, a.seq`)
    : d.select<ActivityRow>(`${ACTIVITY_SELECT} WHERE a.project_id = ? ORDER BY a.start_week, a.seq`, [projectId]);
}

export async function getActivity(id: number): Promise<ActivityRow | undefined> {
  return (await (await db()).select<ActivityRow>(`${ACTIVITY_SELECT} WHERE a.id = ?`, [id]))[0];
}

export interface ActivityInput {
  project_id: number;
  name: string;
  description: string;
  status: ActivityStatus;
  start_week: string;
  end_week: string;
  estimate_hours: number;
  progress: number;
}

/**
 * Creates an activity and spreads its estimate evenly across its weeks as the
 * initial weekly plan (editable afterwards in the allocation grid).
 */
export async function createActivity(a: ActivityInput): Promise<number> {
  return write(async () => {
    const d = await db();
    const [{ next }] = await d.select<{ next: number }>(
      "SELECT COALESCE(MAX(seq), 0) + 1 AS next FROM activities WHERE project_id = ?",
      [a.project_id],
    );
    const r = await d.execute(
      "INSERT INTO activities (project_id, seq, name, description, status, start_week, end_week, estimate_hours, progress) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
      [a.project_id, next, a.name, a.description, a.status, a.start_week, a.end_week, a.estimate_hours, a.progress],
    );
    const weeks = weeksBetween(a.start_week, a.end_week);
    if (a.estimate_hours > 0 && weeks.length) {
      const per = Math.round((a.estimate_hours / weeks.length) * 2) / 2;
      for (const w of weeks) {
        await d.execute("INSERT INTO allocations (activity_id, week_start, planned_hours) VALUES (?, ?, ?)", [
          r.lastInsertId,
          w,
          per,
        ]);
      }
    }
    return r.lastInsertId;
  });
}

export async function updateActivity(id: number, a: ActivityInput): Promise<void> {
  await write(async () => {
    const d = await db();
    await d.execute(
      "UPDATE activities SET project_id=?, name=?, description=?, status=?, start_week=?, end_week=?, estimate_hours=?, progress=? WHERE id=?",
      [a.project_id, a.name, a.description, a.status, a.start_week, a.end_week, a.estimate_hours, a.progress, id],
    );
    // Drop allocations that now fall outside the activity's window.
    await d.execute("DELETE FROM allocations WHERE activity_id = ? AND (week_start < ? OR week_start > ?)", [
      id,
      a.start_week,
      a.end_week,
    ]);
  });
}

export async function setActivityStatus(id: number, status: ActivityStatus, progress?: number): Promise<void> {
  await write(async () =>
    progress == null
      ? (await db()).execute("UPDATE activities SET status=? WHERE id=?", [status, id])
      : (await db()).execute("UPDATE activities SET status=?, progress=? WHERE id=?", [status, progress, id]),
  );
}

export async function deleteActivity(id: number): Promise<void> {
  await write(async () => (await db()).execute("DELETE FROM activities WHERE id = ?", [id]));
}

// ---------- Weekly allocations ----------

export async function listAllocations(projectId?: number): Promise<Allocation[]> {
  const d = await db();
  return projectId == null
    ? d.select<Allocation>("SELECT * FROM allocations")
    : d.select<Allocation>(
        "SELECT al.* FROM allocations al JOIN activities a ON a.id = al.activity_id WHERE a.project_id = ?",
        [projectId],
      );
}

export async function setAllocation(activityId: number, week: string, hours: number, deliverable?: string): Promise<void> {
  await write(async () => {
    const d = await db();
    if (hours <= 0 && !deliverable) {
      await d.execute("DELETE FROM allocations WHERE activity_id = ? AND week_start = ?", [activityId, week]);
      return;
    }
    await d.execute(
      `INSERT INTO allocations (activity_id, week_start, planned_hours, deliverable) VALUES (?, ?, ?, ?)
       ON CONFLICT (activity_id, week_start) DO UPDATE SET planned_hours = excluded.planned_hours,
         deliverable = COALESCE(NULLIF(excluded.deliverable, ''), allocations.deliverable)`,
      [activityId, week, Math.max(0, hours), deliverable ?? ""],
    );
  });
}

// ---------- Work logs ----------

const LOG_SELECT = `
  SELECT l.*, a.name AS activity_name, a.seq AS activity_seq, p.id AS project_id, p.code AS project_code, p.color AS project_color
  FROM work_logs l JOIN activities a ON a.id = l.activity_id JOIN projects p ON p.id = a.project_id`;

export async function listLogs(opts: { projectId?: number; activityId?: number; limit?: number } = {}): Promise<WorkLogRow[]> {
  const where: string[] = [];
  const params: (number | string)[] = [];
  if (opts.projectId != null) {
    where.push("p.id = ?");
    params.push(opts.projectId);
  }
  if (opts.activityId != null) {
    where.push("a.id = ?");
    params.push(opts.activityId);
  }
  const sql = `${LOG_SELECT} ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY l.date DESC, l.id DESC ${
    opts.limit ? "LIMIT " + Number(opts.limit) : ""
  }`;
  return (await db()).select<WorkLogRow>(sql, params);
}

/**
 * Record a work session. `completes` marks this as the session that finished the
 * activity: it becomes done (100%). Otherwise a not-started activity moves to active.
 */
export async function addLog(activityId: number, date: string, hours: number, note: string, completes = false): Promise<void> {
  await write(async () => {
    const d = await db();
    await d.execute("INSERT INTO work_logs (activity_id, date, hours, note, completed) VALUES (?, ?, ?, ?, ?)", [
      activityId,
      date,
      hours,
      note,
      completes ? 1 : 0,
    ]);
    if (completes) await d.execute("UPDATE activities SET status = 'done', progress = 100 WHERE id = ?", [activityId]);
    else await d.execute("UPDATE activities SET status = 'active' WHERE id = ? AND status = 'todo'", [activityId]);
  });
}

/** Delete a log entry. Deleting the session that finished an activity reopens it. */
export async function deleteLog(id: number): Promise<void> {
  await write(async () => {
    const d = await db();
    const [row] = await d.select<{ activity_id: number; completed: number }>("SELECT activity_id, completed FROM work_logs WHERE id = ?", [id]);
    await d.execute("DELETE FROM work_logs WHERE id = ?", [id]);
    if (row?.completed) {
      const [still] = await d.select<{ n: number }>("SELECT COUNT(*) AS n FROM work_logs WHERE activity_id = ? AND completed = 1", [row.activity_id]);
      if (!still?.n) await d.execute("UPDATE activities SET status = 'active' WHERE id = ? AND status = 'done'", [row.activity_id]);
    }
  });
}

// ---------- Dependencies ----------

export async function listDependencies(): Promise<Dependency[]> {
  return (await db()).select<Dependency>("SELECT * FROM dependencies");
}

export async function addDependency(fromId: number, toId: number): Promise<void> {
  if (fromId === toId) return;
  await write(async () =>
    (await db()).execute("INSERT OR IGNORE INTO dependencies (from_id, to_id) VALUES (?, ?)", [fromId, toId]),
  );
}

export async function removeDependency(fromId: number, toId: number): Promise<void> {
  await write(async () => (await db()).execute("DELETE FROM dependencies WHERE from_id = ? AND to_id = ?", [fromId, toId]));
}

// ---------- Resources (links attached to an activity) ----------

export async function listResources(activityId: number): Promise<Resource[]> {
  return (await db()).select<Resource>("SELECT * FROM resources WHERE activity_id = ? ORDER BY id", [activityId]);
}

const RESOURCE_KINDS: ResourceKind[] = ["book", "video", "repo", "notebook", "paper", "link", "file", "folder"];

export async function addResource(activityId: number, url: string, title: string, kind: ResourceKind): Promise<void> {
  if (!url || url.length > 2048) throw new Error("Link or path is empty or too long");
  if (!RESOURCE_KINDS.includes(kind)) throw new Error(`Unknown resource type "${kind}"`);
  title = title.slice(0, 200);
  await write(async () =>
    (await db()).execute("INSERT INTO resources (activity_id, url, title, kind) VALUES (?, ?, ?, ?)", [activityId, url, title, kind]),
  );
}

export async function removeResource(id: number): Promise<void> {
  await write(async () => (await db()).execute("DELETE FROM resources WHERE id = ?", [id]));
}

// ---------- GitHub data ----------

export async function listRepos(): Promise<Repo[]> {
  return (await db()).select<Repo>("SELECT * FROM repos ORDER BY full_name");
}

/** GitHub "owner/name": letters, digits, - _ . only, and no "." or ".." segments. */
export const REPO_NAME = /^(?!\.{1,2}\/)[A-Za-z0-9-]{1,39}\/(?!\.{1,2}$)[A-Za-z0-9._-]{1,100}$/;

export async function addRepo(fullName: string, projectId: number | null): Promise<void> {
  if (!REPO_NAME.test(fullName.trim())) throw new Error(`"${fullName}" isn't a GitHub repository name (owner/name)`);
  await write(async () =>
    (await db()).execute(
      "INSERT INTO repos (full_name, project_id) VALUES (?, ?) ON CONFLICT (full_name) DO UPDATE SET project_id = excluded.project_id",
      [fullName.trim(), projectId],
    ),
  );
}

export async function removeRepo(id: number): Promise<void> {
  await write(async () => (await db()).execute("DELETE FROM repos WHERE id = ?", [id]));
}

export async function markRepoSynced(fullName: string, when: string): Promise<void> {
  await (await db()).execute("UPDATE repos SET synced_at = ? WHERE full_name = ?", [when, fullName]);
}

export async function upsertCommits(commits: Commit[]): Promise<void> {
  const d = await db();
  for (const c of commits) {
    await d.execute(
      `INSERT INTO commits (sha, repo, date, message, url, activity_id) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT (sha) DO UPDATE SET activity_id = COALESCE(commits.activity_id, excluded.activity_id)`,
      [c.sha, c.repo, c.date, c.message, c.url, c.activity_id],
    );
  }
  notifyChange();
}

export async function listCommits(opts: { activityId?: number; projectId?: number; limit?: number } = {}): Promise<Commit[]> {
  const d = await db();
  const lim = opts.limit ? `LIMIT ${Number(opts.limit)}` : "";
  if (opts.activityId != null)
    return d.select<Commit>(`SELECT * FROM commits WHERE activity_id = ? ORDER BY date DESC ${lim}`, [opts.activityId]);
  if (opts.projectId != null)
    return d.select<Commit>(
      `SELECT c.* FROM commits c LEFT JOIN activities a ON a.id = c.activity_id LEFT JOIN repos r ON r.full_name = c.repo
       WHERE a.project_id = ? OR r.project_id = ? ORDER BY c.date DESC ${lim}`,
      [opts.projectId, opts.projectId],
    );
  return d.select<Commit>(`SELECT * FROM commits ORDER BY date DESC ${lim}`);
}

export async function linkCommit(sha: string, activityId: number | null): Promise<void> {
  await write(async () => (await db()).execute("UPDATE commits SET activity_id = ? WHERE sha = ?", [activityId, sha]));
}

export async function replaceContributions(rows: Contribution[]): Promise<void> {
  const d = await db();
  for (const r of rows) {
    await d.execute(
      "INSERT INTO contributions (date, count) VALUES (?, ?) ON CONFLICT (date) DO UPDATE SET count = excluded.count",
      [r.date, r.count],
    );
  }
  notifyChange();
}

export async function listContributions(): Promise<Contribution[]> {
  return (await db()).select<Contribution>("SELECT * FROM contributions ORDER BY date");
}

// ---------- Settings ----------

export async function getSetting(key: string): Promise<string | undefined> {
  return (await (await db()).select<{ value: string }>("SELECT value FROM settings WHERE key = ?", [key]))[0]?.value;
}

export async function setSetting(key: string, value: string): Promise<void> {
  await write(async () =>
    (await db()).execute(
      "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value",
      [key, value],
    ),
  );
}

// ---------- Misc ----------

/** Delete every project, plan, log and synced GitHub row (the token lives in the OS keychain). */
export async function resetAll(): Promise<void> {
  const d = await db();
  for (const t of ["resources", "commits", "contributions", "repos", "dependencies", "work_logs", "allocations", "activities", "projects", "settings"]) {
    await d.execute(`DELETE FROM ${t}`);
  }
  notifyChange();
}

/** First run: no projects and the welcome screen has not been dismissed. */
export async function needsOnboarding(): Promise<boolean> {
  return (await isEmpty()) && !(await getSetting("onboarded"));
}

export async function isEmpty(): Promise<boolean> {
  const [{ n }] = await (await db()).select<{ n: number }>("SELECT COUNT(*) AS n FROM projects");
  return n === 0;
}

/** Shift an activity's window and its allocations by `weeks` (used by timeline drag). */
export async function shiftActivity(a: Activity, weeks: number): Promise<void> {
  if (!weeks) return;
  await write(async () => {
    const d = await db();
    await d.execute("UPDATE activities SET start_week = ?, end_week = ? WHERE id = ?", [
      addWeeks(a.start_week, weeks),
      addWeeks(a.end_week, weeks),
      a.id,
    ]);
    // Re-insert rather than UPDATE in place so the (activity, week) unique key never collides mid-shift.
    const rows = await d.select<Allocation>("SELECT * FROM allocations WHERE activity_id = ?", [a.id]);
    await d.execute("DELETE FROM allocations WHERE activity_id = ?", [a.id]);
    for (const r of rows) {
      await d.execute("INSERT INTO allocations (activity_id, week_start, planned_hours, deliverable) VALUES (?, ?, ?, ?)", [
        a.id,
        addWeeks(r.week_start, weeks),
        r.planned_hours,
        r.deliverable,
      ]);
    }
  });
}
