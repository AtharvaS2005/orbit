import { useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { Bar, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useDialogs } from "../components/dialogs";
import { ResourcesPanel } from "../components/Resources";
import { Dot, Empty, HealthPill, Kpi, ProgressBar, StatusPill } from "../components/ui";
import { addDependency, deleteLog, listCommits, removeDependency, setActivityStatus } from "../db/repo";
import { activityKey } from "../db/types";
import { fmtShort, fmtSpan, weekStart, weeksBetween } from "../lib/dates";
import { HEALTH_COLOR, finishText, fmtHours, fmtPct, fmtSigned } from "../lib/metrics";
import { openExternal, safeWebUrl } from "../lib/links";
import { useData } from "../lib/useData";
import { useWorkspace } from "../lib/workspace";

export const CHART_THEME = {
  grid: "var(--border)",
  axis: "var(--text-faint)",
  planned: "var(--chart-planned)",
  actual: "var(--accent)",
  tooltip: { background: "var(--bg-panel-solid)", border: "1px solid var(--border-strong)", borderRadius: 10, color: "var(--text)", fontSize: 13 },
};

export default function ActivityDetail() {
  const id = Number(useParams().id);
  const ws = useWorkspace();
  const { editActivity, logWork, toast } = useDialogs();
  const { data: commits } = useData(() => listCommits({ activityId: id, limit: 50 }), [id]);
  const [depPick, setDepPick] = useState(0);

  const a = ws?.activities.find((x) => x.id === id);
  const series = useMemo(() => {
    if (!ws || !a) return [];
    const last = [a.end_week, weekStart()].sort()[1];
    return weeksBetween(a.start_week, last).map((w) => {
      const planned = ws.allocations.find((x) => x.activity_id === a.id && x.week_start === w)?.planned_hours ?? 0;
      const actual = ws.logs.filter((l) => l.activity_id === a.id && weekStart(l.date) === w).reduce((s, l) => s + l.hours, 0);
      return { week: fmtShort(w), planned, actual };
    });
  }, [ws, a]);

  const cumulative = useMemo(() => {
    let p = 0,
      x = 0;
    return series.map((s) => ({ ...s, cumPlanned: (p += s.planned), cumActual: (x += s.actual) }));
  }, [series]);

  if (!ws) return null;
  if (!a) return <Empty title="Activity not found" />;
  const m = ws.metrics.get(a.id)!;
  const logs = ws.logs.filter((l) => l.activity_id === a.id);
  const upstream = ws.dependencies.filter((d) => d.to_id === a.id).map((d) => ws.activities.find((x) => x.id === d.from_id)!);
  const downstream = ws.dependencies.filter((d) => d.from_id === a.id).map((d) => ws.activities.find((x) => x.id === d.to_id)!);
  const candidates = ws.activities.filter((x) => x.id !== a.id && !upstream.some((u) => u?.id === x.id));

  return (
    <>
      <div className="page-head">
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <span className="mono faint">{activityKey(a)}</span>
            <h1>{a.name}</h1>
            <StatusPill status={a.status} />
            <HealthPill health={m.health} />
          </div>
          <p>
            <Link to={`/projects/${a.project_id}`} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
              <Dot color={a.project_color} /> {a.project_name}
            </Link>{" "}
            · {fmtSpan(a.start_week, a.end_week)} · {a.description}
          </p>
        </div>
        <div className="actions">
          {a.status !== "done" && (
            <button
              className="btn"
              onClick={async () => {
                await setActivityStatus(a.id, "done", 100);
                toast(`${activityKey(a)} marked done`);
              }}
            >
              ✓ Mark done
            </button>
          )}
          <button className="btn" onClick={() => editActivity(a)}>
            Edit
          </button>
          <button className="btn primary" onClick={() => logWork(a.id)}>
            Log work
          </button>
        </div>
      </div>

      <div className="grid kpis" style={{ marginBottom: 18 }}>
        <Kpi
          label="Progress"
          value={`${a.status === "done" ? 100 : a.progress}%`}
          sub={<ProgressBar value={a.status === "done" ? 100 : a.progress} color={HEALTH_COLOR[m.health]} />}
        />
        <Kpi label="This week" value={`${fmtHours(m.actualThisWeek)} / ${fmtHours(m.plannedThisWeek)}`} sub="logged / planned" />
        {a.status === "done" ? (
          <>
            <Kpi label="Total time" value={fmtHours(m.actualToDate)} sub={`planned ${fmtHours(m.plannedTotal)} · used ${fmtPct(m.pace)} of plan`} />
            <Kpi
              label="vs budget"
              value={fmtSigned(m.variance)}
              tone={m.variance > 1 ? "var(--warn)" : "var(--ok)"}
              sub={m.variance > 0.05 ? "over the planned hours" : m.variance < -0.05 ? "under the planned hours" : "exactly on budget"}
            />
          </>
        ) : (
          <>
            <Kpi label="To date" value={fmtHours(m.actualToDate)} sub={`planned ${fmtHours(m.plannedToDate)} · pace ${fmtPct(m.pace)}`} />
            <Kpi label="Variance" value={fmtSigned(m.variance)} tone={m.variance < -1 ? "var(--bad)" : undefined} sub={`plan total ${fmtHours(m.plannedTotal)}`} />
          </>
        )}
        {a.status === "done" ? (
          <Kpi
            label="Finished"
            value={m.completedOn ? fmtShort(m.completedOn) : "Done"}
            tone={m.finishDays !== null && m.finishDays > 0 ? "var(--bad)" : "var(--ok)"}
            sub={finishText(m.finishDays)}
          />
        ) : (
          <Kpi
            label="Projected end"
            value={m.projectedEnd ? fmtShort(m.projectedEnd) : "—"}
            tone={m.slipWeeks > 0 ? "var(--bad)" : undefined}
            sub={m.slipWeeks > 0 ? `${m.slipWeeks} wk late vs plan` : m.projectedEnd ? "on plan" : "needs logged hours"}
          />
        )}
      </div>

      <div className="grid halves" style={{ marginBottom: 18 }}>
        <div className="panel">
          <div className="panel-head">
            <h3>Weekly planned vs actual</h3>
          </div>
          <div className="panel-body" style={{ height: 240 }}>
            <ResponsiveContainer>
              <ComposedChart data={series}>
                <CartesianGrid stroke={CHART_THEME.grid} vertical={false} />
                <XAxis dataKey="week" stroke={CHART_THEME.axis} fontSize={12} />
                <YAxis stroke={CHART_THEME.axis} fontSize={12} width={30} />
                <Tooltip contentStyle={CHART_THEME.tooltip} cursor={{ fill: "var(--hover-veil)" }} />
                <Legend wrapperStyle={{ fontSize: 13.5 }} />
                <Bar dataKey="planned" name="Planned" fill={CHART_THEME.planned} radius={[3, 3, 0, 0]} />
                <Bar dataKey="actual" name="Actual" fill={a.project_color} radius={[3, 3, 0, 0]} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </div>
        <div className="panel">
          <div className="panel-head">
            <h3>Cumulative burn-up</h3>
          </div>
          <div className="panel-body" style={{ height: 240 }}>
            <ResponsiveContainer>
              <ComposedChart data={cumulative}>
                <CartesianGrid stroke={CHART_THEME.grid} vertical={false} />
                <XAxis dataKey="week" stroke={CHART_THEME.axis} fontSize={12} />
                <YAxis stroke={CHART_THEME.axis} fontSize={12} width={30} />
                <Tooltip contentStyle={CHART_THEME.tooltip} />
                <Legend wrapperStyle={{ fontSize: 13.5 }} />
                <Line dataKey="cumPlanned" name="Planned" stroke="var(--text-faint)" strokeDasharray="4 4" dot={false} />
                <Line dataKey="cumActual" name="Actual" stroke={a.project_color} strokeWidth={2} dot={false} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      <div className="grid two">
        <div className="panel">
          <div className="panel-head">
            <h3>Work log</h3>
            <div className="right faint">{logs.length} entries</div>
          </div>
          {logs.length === 0 ? (
            <Empty title="No work logged yet" />
          ) : (
            <table className="data">
              <tbody>
                {logs.map((l) => (
                  <tr key={l.id}>
                    <td className="mono dim" style={{ width: 100 }}>
                      {l.date}
                    </td>
                    <td className="num mono" style={{ width: 60 }}>
                      {l.hours}h
                    </td>
                    <td className="dim">
                      {l.completed ? <span className="done-tag">✓ Finished</span> : null}
                      {l.note}
                    </td>
                    <td style={{ width: 40 }}>
                      <button className="btn ghost sm" title="Delete entry" onClick={() => deleteLog(l.id)}>
                        ✕
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <ResourcesPanel activityId={a.id} />

          <div className="panel">
            <div className="panel-head">
              <h3>Dependencies</h3>
            </div>
            <div className="panel-body form">
              <div>
                <div className="faint" style={{ fontSize: 12.5, marginBottom: 4 }}>
                  BLOCKED BY
                </div>
                {upstream.length === 0 && <div className="faint">Nothing</div>}
                {upstream.map((u) => (
                  <DepRow key={u.id} a={u} health={ws.metrics.get(u.id)!.health} onRemove={() => removeDependency(u.id, a.id)} />
                ))}
              </div>
              <div>
                <div className="faint" style={{ fontSize: 12.5, marginBottom: 4 }}>
                  BLOCKS
                </div>
                {downstream.length === 0 && <div className="faint">Nothing</div>}
                {downstream.map((d) => (
                  <DepRow key={d.id} a={d} health={ws.metrics.get(d.id)!.health} onRemove={() => removeDependency(a.id, d.id)} />
                ))}
              </div>
              <div style={{ display: "flex", gap: 6 }}>
                <select className="input" value={depPick} onChange={(e) => setDepPick(Number(e.target.value))}>
                  <option value={0}>Add “blocked by”…</option>
                  {candidates.map((c) => (
                    <option key={c.id} value={c.id}>
                      {activityKey(c)} · {c.name}
                    </option>
                  ))}
                </select>
                <button
                  className="btn"
                  disabled={!depPick}
                  onClick={async () => {
                    await addDependency(depPick, a.id);
                    setDepPick(0);
                  }}
                >
                  Add
                </button>
              </div>
            </div>
          </div>

          <div className="panel">
            <div className="panel-head">
              <h3>Linked commits</h3>
              <div className="right faint mono">{activityKey(a)}</div>
            </div>
            {commits && commits.length > 0 ? (
              <table className="data">
                <tbody>
                  {commits.map((c) => (
                    <tr key={c.sha}>
                      <td className="mono">
                        <a
                          href={safeWebUrl(c.url) ?? undefined}
                          onClick={(e) => {
                            e.preventDefault();
                            void openExternal(c.url).catch(() => undefined);
                          }}
                        >
                          {c.sha.slice(0, 7)}
                        </a>
                      </td>
                      <td className="dim">{c.message.split("\n")[0]}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <div className="panel-body faint" style={{ fontSize: 13.5 }}>
                Mention <span className="mono">{activityKey(a)}</span> in a commit message and sync GitHub to link commits here.
              </div>
            )}
          </div>
        </div>
      </div>
    </>
  );
}

function DepRow({ a, health, onRemove }: { a: { id: number; name: string; project_code: string; seq: number }; health: Parameters<typeof HealthPill>[0]["health"]; onRemove: () => void }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "3px 0" }}>
      <Link to={`/activities/${a.id}`}>
        <span className="mono">{activityKey(a)}</span> {a.name}
      </Link>
      <span style={{ marginLeft: "auto" }}>
        <HealthPill health={health} />
      </span>
      <button className="btn ghost sm" onClick={onRemove} title="Remove dependency">
        ✕
      </button>
    </div>
  );
}
