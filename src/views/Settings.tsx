import { useState } from "react";
import { useDialogs } from "../components/dialogs";
import { db } from "../db";
import { isTauri } from "../db/driver";
import { seedDemo, resetAll } from "../db/seed";
import { UI_VERSIONS, useTheme } from "../lib/theme";

const TABLES = ["projects", "activities", "allocations", "work_logs", "dependencies", "repos", "commits", "contributions"];

export default function Settings() {
  const { toast } = useDialogs();
  const [confirm, setConfirm] = useState("");
  const { ui, setUi } = useTheme();

  const exportJson = async () => {
    const d = await db();
    const out: Record<string, unknown[]> = {};
    for (const t of TABLES) out[t] = await d.select(`SELECT * FROM ${t}`);
    const blob = new Blob([JSON.stringify({ app: "orbit", version: 1, exportedAt: new Date().toISOString(), data: out }, null, 2)], {
      type: "application/json",
    });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `orbit-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
    toast("Backup exported");
  };

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Settings</h1>
          <p>Appearance, local data and maintenance.</p>
        </div>
      </div>
      <div className="panel" style={{ marginBottom: 18 }}>
        <div className="panel-head">
          <h3>Interface version</h3>
          <span className="faint" style={{ fontSize: 13 }}>Saved on this device · switch any time</span>
        </div>
        <div className="panel-body ui-cards">
          {UI_VERSIONS.map((v) => (
            <button key={v.id} className={`ui-card ${ui === v.id ? "on" : ""}`} onClick={() => setUi(v.id)} data-preview={v.id}>
              <div className="ui-thumb" aria-hidden>
                {v.id === "nebula" ? (
                  <>
                    <i className="t-side" />
                    <i className="t-top" />
                    <i className="t-card a" />
                    <i className="t-card b" />
                    <i className="t-card c" />
                  </>
                ) : (
                  <>
                    <i className="t-bar" />
                    <i className="t-strip" />
                    <i className="t-card a" />
                    <i className="t-card b" />
                    <i className="t-card c" />
                  </>
                )}
              </div>
              <div>
                <b>
                  {v.tag} · {v.name}
                  {ui === v.id && <span className="pill info" style={{ marginLeft: 10 }}>Active</span>}
                </b>
                <p className="dim">{v.blurb}</p>
              </div>
            </button>
          ))}
        </div>
      </div>
      <div className="grid halves">
        <div className="panel">
          <div className="panel-head">
            <h3>Storage</h3>
          </div>
          <div className="panel-body form">
            <div>
              {isTauri() ? (
                <>
                  SQLite database <span className="mono">orbit.db</span> in the app data folder (Windows:{" "}
                  <span className="mono">%APPDATA%\com.atharvas.orbit</span>). Nothing leaves this machine except GitHub API calls
                  you trigger.
                </>
              ) : (
                <>Browser dev mode: the SQLite database is kept in this browser's IndexedDB for localhost.</>
              )}
            </div>
            <div>
              <button className="btn" onClick={exportJson}>
                Export JSON backup
              </button>
            </div>
          </div>
        </div>
        <div className="panel">
          <div className="panel-head">
            <h3>Danger zone</h3>
          </div>
          <div className="panel-body form">
            <div className="dim">Erase all projects, plans, logs and GitHub data. Your GitHub token stays in the keychain.</div>
            <div style={{ display: "flex", gap: 8 }}>
              <input className="input" placeholder='Type "erase" to confirm' value={confirm} onChange={(e) => setConfirm(e.target.value)} />
              <button
                className="btn danger"
                disabled={confirm !== "erase"}
                onClick={async () => {
                  await resetAll();
                  setConfirm("");
                  toast("All data erased");
                }}
              >
                Erase
              </button>
            </div>
            <div>
              <button
                className="btn"
                onClick={async () => {
                  await resetAll();
                  await seedDemo();
                  toast("Demo workspace loaded");
                }}
              >
                Replace with demo data
              </button>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
