import { useNavigate } from "react-router-dom";
import { useDialogs } from "../components/dialogs";
import { Dot, Empty, HealthPill, ProgressBar, StatusPill } from "../components/ui";
import { fmtShort } from "../lib/dates";
import { fmtHours, fmtSigned } from "../lib/metrics";
import { useWorkspace } from "../lib/workspace";

export default function Projects() {
  const ws = useWorkspace();
  const nav = useNavigate();
  const { newProject } = useDialogs();
  if (!ws) return null;

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Projects</h1>
          <p>
            {ws.projects.length} projects · {ws.activities.length} activities
          </p>
        </div>
        <div className="actions">
          <button className="btn primary" onClick={newProject}>
            + New project
          </button>
        </div>
      </div>
      <div className="panel">
        {ws.projects.length === 0 ? (
          <Empty title="No projects yet">Create one to start planning activities by week.</Empty>
        ) : (
          <table className="data">
            <thead>
              <tr>
                <th>Project</th>
                <th>Status</th>
                <th>Health</th>
                <th style={{ width: 160 }}>Progress</th>
                <th className="num">Planned to date</th>
                <th className="num">Actual</th>
                <th className="num">Variance</th>
                <th className="num">Activities</th>
                <th>Target</th>
              </tr>
            </thead>
            <tbody>
              {ws.projects.map((p) => {
                const r = ws.rollups.get(p.id)!;
                const n = ws.activities.filter((a) => a.project_id === p.id).length;
                return (
                  <tr key={p.id} className="clickable" onClick={() => nav(`/projects/${p.id}`)}>
                    <td>
                      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                        <Dot color={p.color} />
                        <span className="mono faint">{p.code}</span>
                        <b style={{ fontWeight: 500 }}>{p.name}</b>
                      </div>
                    </td>
                    <td>
                      <StatusPill status={p.status} />
                    </td>
                    <td>
                      <HealthPill health={r.health} />
                    </td>
                    <td>
                      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                        <div style={{ flex: 1 }}>
                          <ProgressBar value={r.progress} color={p.color} />
                        </div>
                        <span className="mono faint">{r.progress}%</span>
                      </div>
                    </td>
                    <td className="num mono">{fmtHours(r.plannedToDate)}</td>
                    <td className="num mono">{fmtHours(r.actualToDate)}</td>
                    <td className="num mono" style={{ color: r.variance < -2 ? "var(--bad)" : r.variance > 2 ? "var(--ok)" : undefined }}>
                      {fmtSigned(r.variance)}
                    </td>
                    <td className="num mono">{n}</td>
                    <td className="dim">{p.target_date ? fmtShort(p.target_date) : "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}
