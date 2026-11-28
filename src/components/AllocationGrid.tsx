import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { setAllocation } from "../db/repo";
import { activityKey, type ActivityRow, type Allocation, type WorkLog } from "../db/types";
import { addDays, fmtShort, isoWeekNumber, weekStart, weeksBetween } from "../lib/dates";

/**
 * Week-by-week planning grid: planned hours (editable) over logged actuals.
 * Cells outside an activity's window are disabled.
 */
export function AllocationGrid({
  activities,
  allocations,
  logs,
}: {
  activities: ActivityRow[];
  allocations: Allocation[];
  logs: WorkLog[];
}) {
  const cur = weekStart();
  const weeks = useMemo(() => {
    if (!activities.length) return [];
    const start = activities.reduce((m, a) => (a.start_week < m ? a.start_week : m), activities[0].start_week);
    const end = activities.reduce((m, a) => (a.end_week > m ? a.end_week : m), activities[0].end_week);
    return weeksBetween(start, end);
  }, [activities]);

  const plan = useMemo(() => {
    const m = new Map<string, Allocation>();
    for (const x of allocations) m.set(`${x.activity_id}:${x.week_start}`, x);
    return m;
  }, [allocations]);

  const actual = useMemo(() => {
    const m = new Map<string, number>();
    for (const l of logs) {
      const k = `${l.activity_id}:${weekStart(l.date)}`;
      m.set(k, (m.get(k) ?? 0) + l.hours);
    }
    return m;
  }, [logs]);

  if (!activities.length) return null;

  const colTotal = (w: string, src: "plan" | "actual") =>
    activities.reduce((s, a) => {
      const k = `${a.id}:${w}`;
      return s + (src === "plan" ? (plan.get(k)?.planned_hours ?? 0) : (actual.get(k) ?? 0));
    }, 0);

  return (
    <div style={{ overflow: "auto" }}>
      <table className="data alloc">
        <thead>
          <tr>
            <th style={{ minWidth: 240, position: "sticky", left: 0, zIndex: 2 }}>Activity</th>
            {weeks.map((w) => (
              <th
                key={w}
                className="num"
                title={`${fmtShort(w)} – ${fmtShort(addDays(w, 6))}`}
                style={{ minWidth: 72, color: w === cur ? "var(--accent)" : undefined }}
              >
                W{isoWeekNumber(w)}
                <div style={{ fontSize: 10, textTransform: "none", letterSpacing: 0 }}>{fmtShort(w)}</div>
              </th>
            ))}
            <th className="num">Total</th>
          </tr>
        </thead>
        <tbody>
          {activities.map((a) => {
            const total = weeks.reduce((s, w) => s + (plan.get(`${a.id}:${w}`)?.planned_hours ?? 0), 0);
            const totalActual = weeks.reduce((s, w) => s + (actual.get(`${a.id}:${w}`) ?? 0), 0);
            return (
              <tr key={a.id}>
                <td style={{ position: "sticky", left: 0, background: "var(--bg-panel)", zIndex: 1 }}>
                  <Link to={`/activities/${a.id}`} style={{ color: "var(--text)" }}>
                    <span className="mono faint">{activityKey(a)}</span> {a.name}
                  </Link>
                </td>
                {weeks.map((w) => (
                  <Cell
                    key={w}
                    activityId={a.id}
                    week={w}
                    inWindow={w >= a.start_week && w <= a.end_week}
                    isCurrent={w === cur}
                    isPast={w < cur}
                    planned={plan.get(`${a.id}:${w}`)?.planned_hours ?? 0}
                    deliverable={plan.get(`${a.id}:${w}`)?.deliverable ?? ""}
                    actual={actual.get(`${a.id}:${w}`) ?? 0}
                  />
                ))}
                <td className="num mono">
                  {round(total)}
                  <div className="faint">{round(totalActual)}</div>
                </td>
              </tr>
            );
          })}
          <tr>
            <td style={{ position: "sticky", left: 0, background: "var(--bg-panel)" }} className="dim">
              Weekly load
            </td>
            {weeks.map((w) => {
              const p = colTotal(w, "plan");
              return (
                <td key={w} className="num mono" style={{ color: p > 40 ? "var(--bad)" : p > 30 ? "var(--warn)" : undefined }}>
                  {round(p)}
                  <div className="faint">{round(colTotal(w, "actual"))}</div>
                </td>
              );
            })}
            <td />
          </tr>
        </tbody>
      </table>
      <div className="faint" style={{ padding: "8px 12px", fontSize: 12 }}>
        Top number = planned hours (click to edit) · bottom = logged hours · weekly load turns amber over 30h and red over 40h.
      </div>
    </div>
  );
}

function round(n: number) {
  return Math.round(n * 10) / 10;
}

function Cell(props: {
  activityId: number;
  week: string;
  inWindow: boolean;
  isCurrent: boolean;
  isPast: boolean;
  planned: number;
  deliverable: string;
  actual: number;
}) {
  const { activityId, week, inWindow, isCurrent, isPast, planned, deliverable, actual } = props;
  const [draft, setDraft] = useState<string | null>(null);
  const tone = !isPast && !isCurrent ? undefined : actual >= planned * 0.9 ? "var(--ok)" : actual >= planned * 0.7 ? "var(--warn)" : "var(--bad)";
  const style = {
    background: isCurrent ? "rgba(59,130,246,0.07)" : inWindow ? undefined : "repeating-linear-gradient(135deg, transparent 0 6px, rgba(255,255,255,0.02) 6px 12px)",
  };
  if (!inWindow && !planned && !actual) return <td style={style} />;

  const commit = async () => {
    if (draft == null) return;
    const v = Number(draft);
    setDraft(null);
    if (!Number.isNaN(v) && v !== planned) await setAllocation(activityId, week, v);
  };

  return (
    <td className="num" style={style} title={deliverable || undefined}>
      <input
        className="mono"
        value={draft ?? (planned ? String(round(planned)) : "")}
        placeholder="·"
        onFocus={(e) => {
          setDraft(planned ? String(planned) : "");
          e.currentTarget.select();
        }}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
          if (e.key === "Escape") {
            setDraft(null);
            e.currentTarget.blur();
          }
        }}
        style={{
          width: 48,
          textAlign: "right",
          background: "transparent",
          border: "1px solid transparent",
          borderRadius: 4,
          padding: "1px 4px",
          outline: "none",
        }}
      />
      <div className="mono" style={{ fontSize: 11, color: actual || isPast ? tone : "var(--text-faint)", paddingRight: 5 }}>
        {actual ? round(actual) : planned && (isPast || isCurrent) ? "0" : ""}
      </div>
    </td>
  );
}
