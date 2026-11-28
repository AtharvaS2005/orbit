import { getDriver, type Driver } from "./driver";
import { MIGRATIONS } from "./schema";

let ready: Promise<Driver> | null = null;

async function migrate(db: Driver): Promise<void> {
  await db.execute(
    "CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL DEFAULT (datetime('now')))",
  );
  const done = new Set(
    (await db.select<{ version: number }>("SELECT version FROM schema_migrations")).map((r) => r.version),
  );
  for (const m of MIGRATIONS) {
    if (done.has(m.version)) continue;
    await db.batch(m.sql);
    await db.execute("INSERT INTO schema_migrations (version, name) VALUES (?, ?)", [m.version, m.name]);
  }
}

/** Returns the migrated database. Safe to call from anywhere; initialises once. */
export function db(): Promise<Driver> {
  if (!ready) {
    ready = (async () => {
      const d = await getDriver();
      await migrate(d);
      return d;
    })();
  }
  return ready;
}

// ---------- Change notifications so views can refresh ----------

type Listener = () => void;
const listeners = new Set<Listener>();

export function onDataChange(fn: Listener): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function notifyChange(): void {
  listeners.forEach((fn) => fn());
}
