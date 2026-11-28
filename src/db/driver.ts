/**
 * Storage driver abstraction.
 *
 * - Inside the Tauri desktop app we use tauri-plugin-sql (real SQLite file in
 *   the OS app-data dir).
 * - In a plain browser (npm run dev) we fall back to sql.js (SQLite compiled to
 *   WASM) and persist the database bytes to IndexedDB.
 *
 * Both drivers run the exact same SQL with positional `?` parameters.
 */

export type Param = string | number | null;

export interface Driver {
  kind: "tauri" | "browser";
  execute(sql: string, params?: Param[]): Promise<{ lastInsertId: number; rowsAffected: number }>;
  select<T>(sql: string, params?: Param[]): Promise<T[]>;
  /** Run several statements as one unit (used by migrations and imports). */
  batch(statements: string): Promise<void>;
}

export const isTauri = (): boolean =>
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

async function tauriDriver(): Promise<Driver> {
  const { default: Database } = await import("@tauri-apps/plugin-sql");
  const db = await Database.load("sqlite:orbit.db");
  await db.execute("PRAGMA foreign_keys = ON");
  return {
    kind: "tauri",
    async execute(sql, params = []) {
      const r = await db.execute(sql, params);
      return { lastInsertId: Number(r.lastInsertId ?? 0), rowsAffected: r.rowsAffected };
    },
    select: <T>(sql: string, params: Param[] = []) => db.select<T[]>(sql, params),
    async batch(statements) {
      for (const stmt of splitStatements(statements)) await db.execute(stmt);
    },
  };
}

// ---------- Browser fallback (sql.js + IndexedDB) ----------

const IDB_NAME = "orbit";
const IDB_STORE = "db";
const IDB_KEY = "orbit.sqlite";

function idb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(IDB_STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbGet(): Promise<Uint8Array | undefined> {
  const store = (await idb()).transaction(IDB_STORE).objectStore(IDB_STORE);
  return new Promise((resolve, reject) => {
    const req = store.get(IDB_KEY);
    req.onsuccess = () => resolve(req.result as Uint8Array | undefined);
    req.onerror = () => reject(req.error);
  });
}

async function idbPut(bytes: Uint8Array): Promise<void> {
  const tx = (await idb()).transaction(IDB_STORE, "readwrite");
  tx.objectStore(IDB_STORE).put(bytes, IDB_KEY);
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function browserDriver(): Promise<Driver> {
  const [{ default: initSqlJs }, { default: wasmUrl }] = await Promise.all([
    import("sql.js"),
    import("sql.js/dist/sql-wasm.wasm?url"),
  ]);
  const SQL = await initSqlJs({ locateFile: () => wasmUrl });
  const saved = await idbGet().catch(() => undefined);
  const db = saved ? new SQL.Database(saved) : new SQL.Database();
  db.run("PRAGMA foreign_keys = ON");

  let timer: number | undefined;
  const persist = () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => void idbPut(db.export()), 250);
  };

  return {
    kind: "browser",
    async execute(sql, params = []) {
      db.run(sql, params);
      const id = db.exec("SELECT last_insert_rowid()")[0]?.values[0]?.[0] ?? 0;
      const changed = db.getRowsModified();
      persist();
      return { lastInsertId: Number(id), rowsAffected: changed };
    },
    async select<T>(sql: string, params: Param[] = []) {
      const stmt = db.prepare(sql);
      stmt.bind(params);
      const rows: T[] = [];
      while (stmt.step()) rows.push(stmt.getAsObject() as T);
      stmt.free();
      return rows;
    },
    async batch(statements) {
      db.exec(statements);
      persist();
    },
  };
}

/** Naive splitter — fine for our migration files (no semicolons inside strings). */
export function splitStatements(sql: string): string[] {
  return sql
    .split(/;\s*(?:\r?\n|$)/)
    .map((s) => s.trim())
    .filter(Boolean);
}

let driverPromise: Promise<Driver> | null = null;

export function getDriver(): Promise<Driver> {
  if (!driverPromise) driverPromise = isTauri() ? tauriDriver() : browserDriver();
  return driverPromise;
}
