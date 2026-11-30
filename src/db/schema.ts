/**
 * Versioned migrations. Append new entries; never edit a shipped one.
 */
export const MIGRATIONS: { version: number; name: string; sql: string }[] = [
  {
    version: 1,
    name: "core planning model",
    sql: `
CREATE TABLE projects (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  code        TEXT NOT NULL UNIQUE,
  name        TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  color       TEXT NOT NULL DEFAULT '#3b82f6',
  status      TEXT NOT NULL DEFAULT 'active',
  start_date  TEXT NOT NULL,
  target_date TEXT,
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE activities (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id     INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  seq            INTEGER NOT NULL,
  name           TEXT NOT NULL,
  description    TEXT NOT NULL DEFAULT '',
  status         TEXT NOT NULL DEFAULT 'todo',
  start_week     TEXT NOT NULL,
  end_week       TEXT NOT NULL,
  estimate_hours REAL NOT NULL DEFAULT 0,
  progress       INTEGER NOT NULL DEFAULT 0,
  created_at     TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (project_id, seq)
);

CREATE TABLE allocations (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  activity_id   INTEGER NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
  week_start    TEXT NOT NULL,
  planned_hours REAL NOT NULL DEFAULT 0,
  deliverable   TEXT NOT NULL DEFAULT '',
  UNIQUE (activity_id, week_start)
);

CREATE TABLE work_logs (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  activity_id INTEGER NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
  date        TEXT NOT NULL,
  hours       REAL NOT NULL,
  note        TEXT NOT NULL DEFAULT '',
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE dependencies (
  from_id INTEGER NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
  to_id   INTEGER NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
  PRIMARY KEY (from_id, to_id)
);

CREATE TABLE repos (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  full_name  TEXT NOT NULL UNIQUE,
  project_id INTEGER REFERENCES projects(id) ON DELETE SET NULL,
  synced_at  TEXT
);

CREATE TABLE commits (
  sha         TEXT PRIMARY KEY,
  repo        TEXT NOT NULL,
  date        TEXT NOT NULL,
  message     TEXT NOT NULL,
  url         TEXT NOT NULL DEFAULT '',
  activity_id INTEGER REFERENCES activities(id) ON DELETE SET NULL
);

CREATE TABLE contributions (
  date  TEXT PRIMARY KEY,
  count INTEGER NOT NULL
);

CREATE TABLE settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE INDEX idx_activities_project ON activities(project_id);
CREATE INDEX idx_allocations_week ON allocations(week_start);
CREATE INDEX idx_logs_date ON work_logs(date);
CREATE INDEX idx_logs_activity ON work_logs(activity_id);
CREATE INDEX idx_commits_date ON commits(date);
`,
  },
  {
    version: 2,
    name: "activity resources",
    sql: `
CREATE TABLE resources (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  activity_id INTEGER NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
  title       TEXT NOT NULL DEFAULT '',
  url         TEXT NOT NULL,
  kind        TEXT NOT NULL DEFAULT 'link',
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX idx_resources_activity ON resources(activity_id);
`,
  },
  {
    version: 3,
    name: "work log completion flag",
    sql: `
ALTER TABLE work_logs ADD COLUMN completed INTEGER NOT NULL DEFAULT 0;
`,
  },
];
