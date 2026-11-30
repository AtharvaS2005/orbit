import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useDialogs } from "../components/dialogs";
import { Dot, Empty } from "../components/ui";
import { deleteLog } from "../db/repo";
import { addDays, fmtShort, today, weekStart } from "../lib/dates";
import { useWorkspace } from "../lib/workspace";

export default function WorkLog() {
  const ws = useWorkspace();
  const { logWork } = useDialogs();
  const [project, setProject] = useState(0);
  const [range, setRange] = useState<"week" | "30" | "all">("30");

  const logs = useMemo(() => {
    if (!ws) return [];
    const from = range === "week" ? weekStart() : range === "30" ? addDays(today(), -30) : "0000";
    return ws.logs.filter((l) => l.date >= from && (!project || l.project_id === project));
  }, [ws, project, range]);

  const byDay = useMemo(() => {
    const m = new Map<string, typeof logs>();
    for (const l of logs) m.set(l.date, [...(m.get(l.date) ?? []), l]);
    return [...m.entries()];
  }, [logs]);

  if (!ws) return null;
  const total = logs.reduce((s, l) => s + l.hours, 0);

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Work log</h1>
          <p>
            {logs.length} entries · {Math.round(total * 10) / 10}h
          </p>
        </div>
        <div className="actions">
          <select className="input" style={{ width: 180 }} value={project} onChange={(e) => setProject(Number(e.target.value))}>
            <option value={0}>All projects</option>
            {ws.projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.code} · {p.name}
              </option>
            ))}
          </select>
          <select className="input" style={{ width: 130 }} value={range} onChange={(e) => setRange(e.target.value as typeof range)}>
            <option value="week">This week</option>
            <option value="30">Last 30 days</option>
            <option value="all">All time</option>
          </select>
          <button className="btn primary" onClick={() => logWork()}>
            + Log work
          </button>
        </div>
      </div>
      <div className="panel">
        {byDay.length === 0 ? (
          <Empty title="Nothing logged in this range" />
        ) : (
          <table className="data">
            <thead>
              <tr>
                <th style={{ width: 120 }}>Date</th>
                <th>Activity</th>
                <th className="num" style={{ width: 80 }}>
                  Hours
                </th>
                <th>Note</th>
                <th style={{ width: 40 }} />
              </tr>
            </thead>
            <tbody>
              {byDay.map(([date, rows]) =>
                rows.map((l, i) => (
                  <tr key={l.id}>
                    <td className="dim">
                      {i === 0 && (
                        <>
                          <b style={{ color: "var(--text)", fontWeight: 500 }}>{fmtShort(date)}</b>{" "}
                          <span className="faint mono">{Math.round(rows.reduce((s, r) => s + r.hours, 0) * 10) / 10}h</span>
                        </>
                      )}
                    </td>
                    <td>
                      <Link to={`/activities/${l.activity_id}`} style={{ display: "inline-flex", gap: 8, alignItems: "center" }}>
                        <Dot color={l.project_color} />
                        <span className="mono">
                          {l.project_code}-{l.activity_seq}
                        </span>
                        <span style={{ color: "var(--text)" }}>{l.activity_name}</span>
                      </Link>
                    </td>
                    <td className="num mono">{l.hours}</td>
                    <td className="dim">
                      {l.completed ? <span className="done-tag">✓ Finished</span> : null}
                      {l.note}
                    </td>
                    <td>
                      <button className="btn ghost sm" title="Delete entry" onClick={() => deleteLog(l.id)}>
                        ✕
                      </button>
                    </td>
                  </tr>
                )),
              )}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}
