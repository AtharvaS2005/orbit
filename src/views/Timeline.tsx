import { useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Dot, Empty, HealthPill } from "../components/ui";
import { shiftActivity } from "../db/repo";
import { activityKey, type ActivityRow } from "../db/types";
import { addWeeks, diffDays, fmtShort, isoWeekNumber, today, weekStart, weeksBetween } from "../lib/dates";
import { HEALTH_COLOR, HEALTH_LABEL, fmtHours } from "../lib/metrics";
import { useWorkspace } from "../lib/workspace";

const ROW = 40;
const HEAD = 44;
const LABEL_W = 280;

type Row = { kind: "project"; id: number; name: string; color: string; code: string } | { kind: "activity"; a: ActivityRow };

export default function Timeline() {
  const ws = useWorkspace();
  const nav = useNavigate();
  const [colW, setColW] = useState(64);
  const [collapsed, setCollapsed] = useState<Set<number>>(new Set());
  const [showDeps, setShowDeps] = useState(true);
  const [drag, setDrag] = useState<{ id: number; startX: number; dx: number } | null>(null);
  const moved = useRef(false);

  const layout = useMemo(() => {
    if (!ws || !ws.activities.length) return null;
    const minStart = ws.activities.reduce((m, a) => (a.start_week < m ? a.start_week : m), ws.activities[0].start_week);
    const maxEnd = ws.activities.reduce((m, a) => (a.end_week > m ? a.end_week : m), ws.activities[0].end_week);
    const weeks = weeksBetween(addWeeks(minStart, -1), addWeeks(maxEnd, 2));
    const rows: Row[] = [];
    for (const p of ws.projects) {
      rows.push({ kind: "project", id: p.id, name: p.name, color: p.color, code: p.code });
      if (collapsed.has(p.id)) continue;
      for (const a of ws.activities.filter((x) => x.project_id === p.id)) rows.push({ kind: "activity", a });
    }
    return { weeks, rows, origin: weeks[0] };
  }, [ws, collapsed]);

  if (!ws) return null;
  if (!layout) return <Empty title="No activities to show">Add activities to a project to see them on the timeline.</Empty>;

  const { weeks, rows, origin } = layout;
  const x = (week: string) => (diffDays(origin, week) / 7) * colW;
  const rowIndex = new Map<number, number>();
  rows.forEach((r, i) => r.kind === "activity" && rowIndex.set(r.a.id, i));
  const width = weeks.length * colW;
  const height = rows.length * ROW;
  const t = today();
  const todayX = (diffDays(origin, t) / 7) * colW;

  const onPointerDown = (e: React.PointerEvent, a: ActivityRow) => {
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    moved.current = false;
    setDrag({ id: a.id, startX: e.clientX, dx: 0 });
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (!drag) return;
    const dx = e.clientX - drag.startX;
    if (Math.abs(dx) > 3) moved.current = true;
    setDrag({ ...drag, dx });
  };
  const onPointerUp = async (a: ActivityRow) => {
    if (!drag) return;
    const shift = Math.round(drag.dx / colW);
    setDrag(null);
    if (moved.current && shift) await shiftActivity(a, shift);
    else if (!moved.current) nav(`/activities/${a.id}`);
  };

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Timeline</h1>
          <p>Drag a bar to reschedule it (its weekly plan moves with it). Click to open.</p>
        </div>
        <div className="actions" style={{ alignItems: "center" }}>
          <label className="dim" style={{ display: "flex", gap: 6, alignItems: "center" }}>
            <input type="checkbox" checked={showDeps} onChange={(e) => setShowDeps(e.target.checked)} /> Dependencies
          </label>
          <button className="btn sm" onClick={() => setColW((w) => Math.max(28, w - 12))}>
            −
          </button>
          <button className="btn sm" onClick={() => setColW((w) => Math.min(140, w + 12))}>
            +
          </button>
        </div>
      </div>

      <div className="panel" style={{ display: "flex", overflow: "hidden" }}>
        {/* Labels */}
        <div style={{ width: LABEL_W, flex: "none", borderRight: "1px solid var(--border)" }}>
          <div style={{ height: HEAD, borderBottom: "1px solid var(--border)" }} />
          {rows.map((r) =>
            r.kind === "project" ? (
              <div
                key={`p${r.id}`}
                onClick={() =>
                  setCollapsed((s) => {
                    const n = new Set(s);
                    n.has(r.id) ? n.delete(r.id) : n.add(r.id);
                    return n;
                  })
                }
                style={{
                  height: ROW,
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                  padding: "0 12px",
                  background: "var(--bg-elev)",
                  borderBottom: "1px solid var(--border)",
                  cursor: "pointer",
                  fontWeight: 600,
                }}
              >
                <span className="faint" style={{ width: 10 }}>
                  {collapsed.has(r.id) ? "▸" : "▾"}
                </span>
                <Dot color={r.color} />
                {r.name}
                <span className="mono faint" style={{ marginLeft: "auto", fontWeight: 400 }}>
                  {r.code}
                </span>
              </div>
            ) : (
              <div
                key={r.a.id}
                onClick={() => nav(`/activities/${r.a.id}`)}
                style={{
                  height: ROW,
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                  padding: "0 12px 0 30px",
                  borderBottom: "1px solid var(--border)",
                  cursor: "pointer",
                  whiteSpace: "nowrap",
                  overflow: "hidden",
                }}
              >
                <span className="mono faint">{activityKey(r.a)}</span>
                <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{r.a.name}</span>
              </div>
            ),
          )}
        </div>

        {/* Chart */}
        <div style={{ overflow: "auto", flex: 1 }}>
          <div style={{ width, position: "relative" }}>
            <div style={{ display: "flex", height: HEAD, borderBottom: "1px solid var(--border)", position: "sticky", top: 0 }}>
              {weeks.map((w) => (
                <div
                  key={w}
                  style={{
                    width: colW,
                    flex: "none",
                    borderLeft: "1px solid var(--border)",
                    padding: "6px 6px",
                    fontSize: 12.5,
                    color: w === weekStart(t) ? "var(--accent)" : "var(--text-faint)",
                    overflow: "hidden",
                    whiteSpace: "nowrap",
                  }}
                >
                  <div className="mono">W{isoWeekNumber(w)}</div>
                  <div>{fmtShort(w)}</div>
                </div>
              ))}
            </div>

            <svg width={width} height={height} style={{ display: "block" }}>
              {weeks.map((w, i) => (
                <rect
                  key={w}
                  x={i * colW}
                  y={0}
                  width={colW}
                  height={height}
                  fill={w === weekStart(t) ? "var(--accent-faint)" : "transparent"}
                  stroke="var(--grid-line)"
                />
              ))}
              {rows.map((r, i) =>
                r.kind === "project" ? <rect key={`pb${r.id}`} x={0} y={i * ROW} width={width} height={ROW} fill="var(--band)" /> : null,
              )}
              {showDeps &&
                ws.dependencies.map((d) => {
                  const from = ws.activities.find((a) => a.id === d.from_id);
                  const to = ws.activities.find((a) => a.id === d.to_id);
                  const fi = rowIndex.get(d.from_id);
                  const ti = rowIndex.get(d.to_id);
                  if (!from || !to || fi == null || ti == null) return null;
                  const x1 = x(addWeeks(from.end_week, 1)) - 2;
                  const y1 = fi * ROW + ROW / 2;
                  const x2 = x(to.start_week) + 2;
                  const y2 = ti * ROW + ROW / 2;
                  const mid = Math.max(x1 + 8, (x1 + x2) / 2);
                  const late = to.start_week <= from.end_week;
                  return (
                    <path
                      key={`${d.from_id}-${d.to_id}`}
                      d={`M${x1},${y1} H${mid} V${y2} H${x2}`}
                      fill="none"
                      stroke={late ? "var(--bad)" : "var(--line)"}
                      strokeDasharray={late ? "3 3" : undefined}
                      markerEnd="url(#arrow)"
                    />
                  );
                })}
              <defs>
                <marker id="arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="6" markerHeight="6" orient="auto">
                  <path d="M0,0 L8,4 L0,8 z" fill="var(--idle)" />
                </marker>
              </defs>
              {todayX >= 0 && todayX <= width && <line x1={todayX} x2={todayX} y1={0} y2={height} stroke="var(--warn)" strokeWidth={1.5} />}
            </svg>

            {/* Bars (HTML for pointer handling + text) */}
            {rows.map((r, i) => {
              if (r.kind !== "activity") return null;
              const a = r.a;
              const m = ws.metrics.get(a.id)!;
              const left = x(a.start_week) + 3 + (drag?.id === a.id ? drag.dx : 0);
              const w = x(addWeeks(a.end_week, 1)) - x(a.start_week) - 6;
              const progress = a.status === "done" ? 100 : a.progress;
              return (
                <div
                  key={a.id}
                  title={`${activityKey(a)} ${a.name}\n${fmtShort(a.start_week)} → ${fmtShort(a.end_week)}\n${HEALTH_LABEL[m.health]} · ${fmtHours(m.actualToDate)} / ${fmtHours(m.plannedToDate)} planned to date`}
                  onPointerDown={(e) => onPointerDown(e, a)}
                  onPointerMove={onPointerMove}
                  onPointerUp={() => onPointerUp(a)}
                  style={{
                    position: "absolute",
                    left,
                    top: HEAD + i * ROW + 7,
                    width: Math.max(w, 8),
                    height: ROW - 14,
                    borderRadius: 4,
                    background: `${a.project_color}33`,
                    border: `1px solid ${a.project_color}`,
                    cursor: drag?.id === a.id ? "grabbing" : "grab",
                    overflow: "hidden",
                    userSelect: "none",
                    boxShadow: drag?.id === a.id ? "0 4px 14px rgba(0,0,0,0.5)" : undefined,
                  }}
                >
                  <div style={{ position: "absolute", inset: 0, width: `${progress}%`, background: `${a.project_color}88` }} />
                  <div
                    style={{
                      position: "absolute",
                      right: 0,
                      top: 0,
                      bottom: 0,
                      width: 4,
                      background: HEALTH_COLOR[m.health],
                    }}
                  />
                  <div style={{ position: "relative", fontSize: 12.5, padding: "1px 8px", whiteSpace: "nowrap", lineHeight: `${ROW - 16}px` }}>
                    {progress}% · {a.name}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      <div style={{ display: "flex", gap: 14, marginTop: 10, flexWrap: "wrap" }} className="faint">
        {(["on-track", "ahead", "at-risk", "behind", "not-started", "done"] as const).map((h) => (
          <HealthPill key={h} health={h} />
        ))}
        <span>Right edge of each bar = health · fill = progress · amber line = today · red dashed arrow = dependency overlap</span>
      </div>
    </>
  );
}
