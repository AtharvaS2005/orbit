import { useMemo } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Bar, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useDialogs } from "../components/dialogs";
import { Dot, Empty, HealthPill, Kpi, ProgressBar } from "../components/ui";
import { activityKey } from "../db/types";
import { addDays, addWeeks, fmtShort, today, weekStart } from "../lib/dates";
import { HEALTH_COLOR, fmtHours, fmtPct, fmtSigned, type Health } from "../lib/metrics";
import { useWorkspace } from "../lib/workspace";
import { CHART_THEME } from "./ActivityDetail";

const ATTENTION: Health[] = ["blocked", "behind", "at-risk"];

export default function Overview() {
  const ws = useWorkspace();
  const nav = useNavigate();
  const { logWork } = useDialogs();
  const cur = weekStart();
  const t = today();

  const stats = useMemo(() => {
    if (!ws) return null;
    const plannedWeek = ws.allocations.filter((a) => a.week_start === cur).reduce((s, a) => s + a.planned_hours, 0);
    const loggedWeek = ws.logs.filter((l) => l.date >= cur && l.date <= t).reduce((s, l) => s + l.hours, 0);
    const last7 = ws.logs.filter((l) => l.date > addDays(t, -7) && l.date <= t).reduce((s, l) => s + l.hours, 0);
    const days = new Set(ws.logs.map((l) => l.date));
    let streak = 0;
    for (let d = days.has(t) ? t : addDays(t, -1); days.has(d); d = addDays(d, -1)) streak++;

    const weeks = Array.from({ length: 12 }, (_, i) => addWeeks(cur, i - 9));
    const series = weeks.map((w) => {
      const planned = ws.allocations.filter((a) => a.week_start === w).reduce((s, a) => s + a.planned_hours, 0);
      const actual = ws.logs.filter((l) => weekStart(l.date) === w).reduce((s, l) => s + l.hours, 0);
      return {
        week: fmtShort(w),
        planned,
        actual: w <= cur ? actual : null,
        pace: w <= cur && planned > 0 ? Math.round((actual / planned) * 100) : null,
      };
    });

    const thisWeek = ws.activities
      .filter((a) => a.start_week <= cur && a.end_week >= cur && a.status !== "done")
      .map((a) => ({ a, m: ws.metrics.get(a.id)! }))
      .sort((x, y) => y.m.plannedThisWeek - x.m.plannedThisWeek);

    const attention = ws.activities
      .map((a) => ({ a, m: ws.metrics.get(a.id)! }))
      .filter((x) => ATTENTION.includes(x.m.health))
      .sort((x, y) => x.m.variance - y.m.variance);

    const upcoming = ws.activities
      .filter((a) => a.status === "todo" && a.start_week > cur && a.start_week <= addWeeks(cur, 2))
      .sort((x, y) => x.start_week.localeCompare(y.start_week));

    return { plannedWeek, loggedWeek, last7, streak, series, thisWeek, attention, upcoming };
  }, [ws, cur, t]);

  if (!ws || !stats) return null;
  if (!ws.projects.length)
    return (
      <Empty title="No projects yet">
        <Link to="/projects">Create your first project</Link>
      </Empty>
    );

  const weekPace = stats.plannedWeek > 0 ? stats.loggedWeek / stats.plannedWeek : 0;
  const activeCount = ws.activities.filter((a) => a.status === "active").length;

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Overview</h1>
          <p>
            Week of {fmtShort(cur)} – {fmtShort(addDays(cur, 6))}
          </p>
        </div>
        <div className="actions">
          <button className="btn primary" onClick={() => logWork()}>
            + Log work
          </button>
        </div>
      </div>

      <div className="grid kpis" style={{ marginBottom: 18 }}>
        <Kpi
          label="This week"
          value={`${fmtHours(stats.loggedWeek)} / ${fmtHours(stats.plannedWeek)}`}
          sub={<ProgressBar value={weekPace * 100} color={weekPace >= 0.9 ? "var(--ok)" : weekPace >= 0.6 ? "var(--warn)" : "var(--bad)"} />}
        />
        <Kpi label="Last 7 days" value={fmtHours(stats.last7)} sub={`${stats.streak}-day logging streak`} />
        <Kpi label="Active activities" value={activeCount} sub={`${ws.activities.length} total across ${ws.projects.length} projects`} />
        <Kpi
          label="Need attention"
          value={stats.attention.length}
          tone={stats.attention.length ? "var(--warn)" : "var(--ok)"}
          sub="blocked, behind or at risk"
        />
      </div>

      <div className="grid two" style={{ marginBottom: 18 }}>
        <div className="panel">
          <div className="panel-head">
            <h3>Planned vs logged · 12 weeks</h3>
          </div>
          <div className="panel-body" style={{ height: 260 }}>
            <ResponsiveContainer>
              <ComposedChart data={stats.series}>
                <CartesianGrid stroke={CHART_THEME.grid} vertical={false} />
                <XAxis dataKey="week" stroke={CHART_THEME.axis} fontSize={12} />
                <YAxis yAxisId="h" stroke={CHART_THEME.axis} fontSize={12} width={30} />
                <YAxis yAxisId="p" orientation="right" stroke={CHART_THEME.axis} fontSize={12} width={36} unit="%" />
                <Tooltip contentStyle={CHART_THEME.tooltip} cursor={{ fill: "var(--hover-veil)" }} />
                <Legend wrapperStyle={{ fontSize: 13.5 }} />
                <Bar yAxisId="h" dataKey="planned" name="Planned h" fill={CHART_THEME.planned} radius={[3, 3, 0, 0]} />
                <Bar yAxisId="h" dataKey="actual" name="Logged h" fill={CHART_THEME.actual} radius={[3, 3, 0, 0]} />
                <Line yAxisId="p" dataKey="pace" name="Pace %" stroke="var(--warn)" dot={{ r: 2 }} connectNulls />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="panel">
          <div className="panel-head">
            <h3>Needs attention</h3>
          </div>
          {stats.attention.length === 0 ? (
            <Empty title="All clear">Everything is on track.</Empty>
          ) : (
            <table className="data">
              <tbody>
                {stats.attention.slice(0, 8).map(({ a, m }) => (
                  <tr key={a.id} className="clickable" onClick={() => nav(`/activities/${a.id}`)}>
                    <td>
                      <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                        <Dot color={a.project_color} />
                        <span className="mono faint">{activityKey(a)}</span>
                      </div>
                      <div>{a.name}</div>
                    </td>
                    <td>
                      <HealthPill health={m.health} />
                    </td>
                    <td className="num mono" style={{ color: "var(--bad)" }}>
                      {fmtSigned(m.variance)}
                      {m.slipWeeks > 0 && <div className="faint">+{m.slipWeeks}w</div>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      <div className="grid two" style={{ marginBottom: 18 }}>
        <div className="panel">
          <div className="panel-head">
            <h3>This week’s plan</h3>
            <div className="right faint">{stats.thisWeek.length} activities in window</div>
          </div>
          {stats.thisWeek.length === 0 ? (
            <Empty title="Nothing planned this week" />
          ) : (
            <table className="data">
              <thead>
                <tr>
                  <th>Activity</th>
                  <th style={{ width: 180 }}>Week progress</th>
                  <th className="num">Logged</th>
                  <th className="num">Planned</th>
                  <th>Health</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {stats.thisWeek.map(({ a, m }) => {
                  const pct = m.plannedThisWeek > 0 ? (m.actualThisWeek / m.plannedThisWeek) * 100 : 0;
                  return (
                    <tr key={a.id}>
                      <td>
                        <Link to={`/activities/${a.id}`} style={{ color: "var(--text)", display: "inline-flex", gap: 8, alignItems: "center" }}>
                          <Dot color={a.project_color} />
                          <span className="mono faint">{activityKey(a)}</span> {a.name}
                        </Link>
                      </td>
                      <td>
                        <ProgressBar value={pct} color={HEALTH_COLOR[m.health]} />
                      </td>
                      <td className="num mono">{fmtHours(m.actualThisWeek)}</td>
                      <td className="num mono dim">{fmtHours(m.plannedThisWeek)}</td>
                      <td>
                        <HealthPill health={m.health} />
                      </td>
                      <td style={{ width: 60 }}>
                        <button className="btn sm" onClick={() => logWork(a.id)}>
                          Log
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div className="panel">
            <div className="panel-head">
              <h3>Projects</h3>
            </div>
            <div className="panel-body" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              {ws.projects.map((p) => {
                const r = ws.rollups.get(p.id)!;
                return (
                  <Link key={p.id} to={`/projects/${p.id}`} style={{ color: "var(--text)" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 5 }}>
                      <Dot color={p.color} />
                      <span>{p.name}</span>
                      <span style={{ marginLeft: "auto" }}>
                        <HealthPill health={r.health} />
                      </span>
                    </div>
                    <ProgressBar value={r.progress} color={p.color} />
                    <div className="faint mono" style={{ fontSize: 12.5, marginTop: 3 }}>
                      {r.progress}% · pace {fmtPct(r.pace)} · {fmtSigned(r.variance)}
                    </div>
                  </Link>
                );
              })}
            </div>
          </div>
          <div className="panel">
            <div className="panel-head">
              <h3>Starting soon</h3>
            </div>
            {stats.upcoming.length === 0 ? (
              <div className="panel-body faint">Nothing in the next two weeks.</div>
            ) : (
              <table className="data">
                <tbody>
                  {stats.upcoming.map((a) => (
                    <tr key={a.id} className="clickable" onClick={() => nav(`/activities/${a.id}`)}>
                      <td>
                        <span className="mono faint">{activityKey(a)}</span> {a.name}
                      </td>
                      <td className="dim" style={{ whiteSpace: "nowrap" }}>
                        {fmtShort(a.start_week)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      </div>
    </>
  );
}
