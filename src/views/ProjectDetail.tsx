import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { AllocationGrid } from "../components/AllocationGrid";
import { useDialogs } from "../components/dialogs";
import { ForecastPanel } from "../components/Forecast";
import { Dot, Empty, HealthPill, Kpi, ProgressBar, StatusPill } from "../components/ui";
import { activityKey } from "../db/types";
import { fmtShort, fmtSpan } from "../lib/dates";
import { HEALTH_COLOR, fmtHours, fmtPct, fmtSigned } from "../lib/metrics";
import { useWorkspace } from "../lib/workspace";

type Tab = "activities" | "plan" | "log";

export default function ProjectDetail() {
  const id = Number(useParams().id);
  const ws = useWorkspace();
  const nav = useNavigate();
  const { editProject, newActivity, logWork } = useDialogs();
  const [tab, setTab] = useState<Tab>("activities");
  if (!ws) return null;
  const p = ws.projects.find((x) => x.id === id);
  if (!p) return <Empty title="Project not found" />;

  const r = ws.rollups.get(p.id)!;
  const acts = ws.activities.filter((a) => a.project_id === p.id);
  const actIds = new Set(acts.map((a) => a.id));
  const allocs = ws.allocations.filter((x) => actIds.has(x.activity_id));
  const logs = ws.logs.filter((l) => actIds.has(l.activity_id));

  return (
    <>
      <div className="page-head">
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <Dot color={p.color} size={12} />
            <h1>{p.name}</h1>
            <span className="mono faint">{p.code}</span>
            <StatusPill status={p.status} />
            <HealthPill health={r.health} />
          </div>
          <p>{p.description || "No description."}</p>
        </div>
        <div className="actions">
          <button className="btn" onClick={() => logWork()}>
            Log work
          </button>
          <button className="btn" onClick={() => editProject(p)}>
            Edit
          </button>
          <button className="btn primary" onClick={() => newActivity(p.id)}>
            + Activity
          </button>
        </div>
      </div>

      <div className="grid kpis" style={{ marginBottom: 18 }}>
        <Kpi label="Progress" value={`${r.progress}%`} sub={<ProgressBar value={r.progress} color={p.color} />} />
        <Kpi label="Planned to date" value={fmtHours(r.plannedToDate)} sub={`of ${fmtHours(r.plannedTotal)} total plan`} />
        <Kpi label="Logged" value={fmtHours(r.actualToDate)} sub={`pace ${fmtPct(r.pace)}`} />
        <Kpi
          label="Variance"
          value={fmtSigned(r.variance)}
          tone={r.variance < -2 ? "var(--bad)" : r.variance > 2 ? "var(--ok)" : undefined}
          sub={r.slipWeeks > 0 ? `worst slip ${r.slipWeeks} wk` : "no projected slip"}
        />
        <Kpi
          label="Timeline"
          value={p.target_date ? fmtShort(p.target_date) : "—"}
          sub={`started ${fmtShort(p.start_date)}`}
        />
      </div>

      <ForecastPanel f={r.forecast} color={p.color} />

      <div className="tabs">
        {(
          [
            ["activities", `Activities (${acts.length})`],
            ["plan", "Weekly plan"],
            ["log", `Work log (${logs.length})`],
          ] as [Tab, string][]
        ).map(([k, label]) => (
          <button key={k} className={tab === k ? "active" : ""} onClick={() => setTab(k)}>
            {label}
          </button>
        ))}
      </div>

      {tab === "activities" && (
        <div className="panel">
          {acts.length === 0 ? (
            <Empty title="No activities">Break this project into activities and allot hours per week.</Empty>
          ) : (
            <table className="data">
              <thead>
                <tr>
                  <th>Key</th>
                  <th>Activity</th>
                  <th>Status</th>
                  <th>Health</th>
                  <th>Window</th>
                  <th style={{ width: 130 }}>Progress</th>
                  <th className="num">Planned</th>
                  <th className="num">Actual</th>
                  <th className="num">Var.</th>
                  <th>Projected end</th>
                </tr>
              </thead>
              <tbody>
                {acts.map((a) => {
                  const m = ws.metrics.get(a.id)!;
                  return (
                    <tr key={a.id} className="clickable" onClick={() => nav(`/activities/${a.id}`)}>
                      <td className="mono faint">{activityKey(a)}</td>
                      <td>{a.name}</td>
                      <td>
                        <StatusPill status={a.status} />
                      </td>
                      <td>
                        <HealthPill health={m.health} />
                      </td>
                      <td className="dim">
                        {fmtSpan(a.start_week, a.end_week)}
                      </td>
                      <td>
                        <ProgressBar value={a.status === "done" ? 100 : a.progress} color={HEALTH_COLOR[m.health]} />
                      </td>
                      <td className="num mono">{fmtHours(m.plannedToDate)}</td>
                      <td className="num mono">{fmtHours(m.actualToDate)}</td>
                      <td className="num mono" style={{ color: m.variance < -1 ? "var(--bad)" : undefined }}>
                        {fmtSigned(m.variance)}
                      </td>
                      <td className="dim">
                        {m.projectedEnd ? fmtShort(m.projectedEnd) : "—"}
                        {m.slipWeeks > 0 && <span style={{ color: "var(--bad)" }}> (+{m.slipWeeks}w)</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      )}

      {tab === "plan" && (
        <div className="panel">
          {acts.length ? (
            <AllocationGrid activities={acts} allocations={allocs} logs={logs} />
          ) : (
            <Empty title="Nothing to plan yet" />
          )}
        </div>
      )}

      {tab === "log" && (
        <div className="panel">
          {logs.length === 0 ? (
            <Empty title="No work logged" />
          ) : (
            <table className="data">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Activity</th>
                  <th className="num">Hours</th>
                  <th>Note</th>
                </tr>
              </thead>
              <tbody>
                {logs.slice(0, 200).map((l) => (
                  <tr key={l.id}>
                    <td className="mono dim">{l.date}</td>
                    <td>
                      <Link to={`/activities/${l.activity_id}`}>
                        <span className="mono">{l.project_code}-{l.activity_seq}</span> {l.activity_name}
                      </Link>
                    </td>
                    <td className="num mono">{l.hours}</td>
                    <td className="dim">{l.note}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </>
  );
}
