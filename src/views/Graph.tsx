import "@xyflow/react/dist/style.css";
import {
  Background,
  BackgroundVariant,
  Controls,
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  type Edge,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import { ArrowUpRight, Plus, Timer, Waypoints } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useDialogs } from "../components/dialogs";
import { ResourceList } from "../components/Resources";
import { Dot, HealthPill, ProgressBar, StatusPill } from "../components/ui";
import { listRepos, listResources } from "../db/repo";
import { activityKey, type ActivityRow, type Project, type Repo } from "../db/types";
import { addDays, diffDays, fmtShort, fmtSpan, isoWeekNumber, today, weekStart, weeksBetween } from "../lib/dates";
import { HEALTH_COLOR, HEALTH_LABEL, fmtHours, fmtPct, fmtSigned, type ActivityMetrics, type Health, type ProjectRollup } from "../lib/metrics";
import { useData } from "../lib/useData";
import { useWorkspace, type Workspace } from "../lib/workspace";

type ProjectData = { project: Project; rollup: ProjectRollup; dim: boolean; count: number; planned: number; logged: number };
type ActivityData = { a: ActivityRow; m: ActivityMetrics; dim: boolean; width: number; now: boolean; weeks: number };
type RepoData = { repo: Repo; dim: boolean };
type GridData = { weeks: string[]; height: number; today: number | null; current: string };
type BandData = { color: string; width: number; height: number; dim: boolean };

/* Layout: one column per week, one swimlane per project. */
const WEEK_PX = 236; // column width
const GAP = 16; // space between cards
const CARD_H = 100;
const LANE_X = 300; // where the week columns start (project cards sit to the left)
const HEADER_H = 56;
const BAND_PAD = 18;
const BAND_GAP = 26;

function ProjectNode({ data, selected }: NodeProps<Node<ProjectData>>) {
  const { project: p, rollup: r, dim, count, planned, logged } = data;
  return (
    <div
      className={`gnode gproject${selected ? " is-selected" : ""}`}
      style={{ ["--pc" as string]: p.color, opacity: dim ? 0.3 : 1 }}
    >
      <Handle type="source" position={Position.Right} />
      <div className="gp-top">
        <span className="gp-code mono">{p.code}</span>
        <span className="gp-health" style={{ color: HEALTH_COLOR[r.health] }}>
          <i style={{ background: HEALTH_COLOR[r.health] }} />
          {HEALTH_LABEL[r.health]}
        </span>
      </div>
      <div className="gp-name">{p.name}</div>
      <div className="gp-ring-row">
        <ProgressRing value={r.progress} color={p.color} />
        <div className="gp-stats">
          <div>
            <b className="mono">{count}</b> activities
          </div>
          <div>
            <b className="mono">{fmtHours(logged)}</b> of {fmtHours(planned)}
          </div>
          <div className="faint">pace {fmtPct(r.pace)}</div>
        </div>
      </div>
    </div>
  );
}

function ProgressRing({ value, color }: { value: number; color: string }) {
  const R = 22;
  const C = 2 * Math.PI * R;
  return (
    <svg width={56} height={56} viewBox="0 0 56 56" className="gp-ring" aria-label={`${value}% complete`}>
      <circle cx={28} cy={28} r={R} fill="none" stroke="var(--border-strong)" strokeWidth={5} />
      <circle
        cx={28}
        cy={28}
        r={R}
        fill="none"
        stroke={color}
        strokeWidth={5}
        strokeLinecap="round"
        strokeDasharray={`${(C * Math.min(100, value)) / 100} ${C}`}
        transform="rotate(-90 28 28)"
      />
      <text x={28} y={32.5} textAnchor="middle" fontSize={12.5} fontWeight={600} fill="var(--text)">
        {value}%
      </text>
    </svg>
  );
}

function ActivityNode({ data, selected }: NodeProps<Node<ActivityData>>) {
  const { a, m, dim, width, now, weeks } = data;
  const done = a.status === "done";
  const progress = done ? 100 : a.progress;
  return (
    <div
      className={`gnode gactivity${selected ? " is-selected" : ""}${now ? " is-now" : ""}${done ? " is-done" : ""}`}
      style={{ ["--pc" as string]: a.project_color, ["--hc" as string]: HEALTH_COLOR[m.health], width, opacity: dim ? 0.18 : 1 }}
    >
      <Handle type="target" position={Position.Left} />
      <Handle type="source" position={Position.Right} />
      <Handle type="target" position={Position.Top} id="t" />
      <Handle type="source" position={Position.Bottom} id="b" />
      <div className="ga-top">
        <span className="mono ga-key">{activityKey(a)}</span>
        {now && <span className="ga-now">this week</span>}
        <span className="ga-health">
          <i />
          {HEALTH_LABEL[m.health]}
        </span>
      </div>
      <div className="ga-name" title={a.name}>
        {a.name}
      </div>
      <div className="ga-foot">
        <div className="ga-bar">
          <span style={{ width: `${progress}%` }} />
        </div>
        <span className="mono ga-hours">
          {fmtHours(m.actualToDate)}/{fmtHours(m.plannedTotal)}
          {weeks > 1 ? ` · ${weeks}w` : ""}
        </span>
      </div>
    </div>
  );
}

function RepoNode({ data, selected }: NodeProps<Node<RepoData>>) {
  return (
    <div className={`gnode grepo${selected ? " is-selected" : ""}`} style={{ opacity: data.dim ? 0.3 : 1 }}>
      <Handle type="target" position={Position.Left} />
      <span className="faint">⎇</span> <span className="mono">{data.repo.full_name}</span>
    </div>
  );
}

/** Week columns, header labels and the "today" line, drawn behind everything. */
function GridNode({ data }: NodeProps<Node<GridData>>) {
  const { weeks, height, today, current } = data;
  return (
    <div className="ggrid" style={{ width: weeks.length * WEEK_PX, height }}>
      {weeks.map((w, i) => (
        <div key={w} className={`ggrid-col${w === current ? " is-current" : ""}`} style={{ left: i * WEEK_PX, width: WEEK_PX }}>
          <div className="ggrid-head">
            <span className="mono">W{isoWeekNumber(w)}</span>
            <b>{fmtShort(w)}</b>
            <span className="faint">– {fmtShort(addDays(w, 6))}</span>
          </div>
        </div>
      ))}
      {today !== null && (
        <div className="ggrid-today" style={{ left: today }}>
          <span>Today</span>
        </div>
      )}
    </div>
  );
}

/** Tinted swimlane behind one project's row. */
function BandNode({ data }: NodeProps<Node<BandData>>) {
  return <div className="gband" style={{ ["--pc" as string]: data.color, width: data.width, height: data.height, opacity: data.dim ? 0.35 : 1 }} />;
}

const nodeTypes = { project: ProjectNode, activity: ActivityNode, repo: RepoNode, grid: GridNode, band: BandNode };

type Selection = { kind: "project"; id: number } | { kind: "activity"; id: number } | { kind: "repo"; id: number } | null;

const backdrop = (n: Omit<Node, "draggable" | "selectable" | "focusable" | "zIndex">): Node => ({
  ...n,
  draggable: false,
  selectable: false,
  focusable: false,
  zIndex: -1,
  className: "gbackdrop",
});

export default function Graph() {
  const ws = useWorkspace();
  const { newProject } = useDialogs();
  const { data: repos } = useData(listRepos);
  const [sel, setSel] = useState<Selection>(null);
  const [query, setQuery] = useState("");
  const [healthFilter, setHealthFilter] = useState<Health | "">("");
  const [hover, setHover] = useState<{ id: number; left: number; top: number } | null>(null);
  const hideTimer = useRef<number>();
  const box = useRef<HTMLDivElement>(null);
  const keepHover = () => window.clearTimeout(hideTimer.current);
  const dropHover = (delay = 220) => {
    window.clearTimeout(hideTimer.current);
    hideTimer.current = window.setTimeout(() => setHover(null), delay);
  };
  useEffect(() => () => window.clearTimeout(hideTimer.current), []);

  const { nodes, edges, objects } = useMemo(() => {
    if (!ws || ws.projects.length === 0) return { nodes: [] as Node[], edges: [] as Edge[], objects: 0 };
    const q = query.trim().toLowerCase();
    const matches = (a: ActivityRow) =>
      (!q || `${activityKey(a)} ${a.name} ${a.description}`.toLowerCase().includes(q)) &&
      (!healthFilter || ws.metrics.get(a.id)!.health === healthFilter);
    const filtering = !!q || !!healthFilter;

    const current = weekStart();
    const starts = ws.activities.map((a) => a.start_week);
    const ends = ws.activities.map((a) => a.end_week);
    const first = [...starts, current].sort()[0];
    const last = [...ends, current].sort().slice(-1)[0];
    const weeks = weeksBetween(first, last);
    const col = (w: string) => Math.round(diffDays(first, w) / 7);
    const colsW = weeks.length * WEEK_PX;
    const projectRepos = (pid: number) => (repos ?? []).filter((r) => r.project_id === pid);
    const repoW = (repos ?? []).some((r) => r.project_id !== null) ? 280 : 0;

    const nodes: Node[] = [];
    const edges: Edge[] = [];
    let y = HEADER_H + 14;

    for (const p of ws.projects) {
      const acts = ws.activities.filter((a) => a.project_id === p.id);
      // Greedy lane packing by week: cards in the same week stack, later weeks reuse free lanes.
      const lanes: number[] = [];
      const laneOf = new Map<number, number>();
      for (const a of [...acts].sort((x, z) => x.start_week.localeCompare(z.start_week) || x.seq - z.seq)) {
        const s = col(a.start_week);
        let lane = lanes.findIndex((endCol) => endCol < s);
        if (lane === -1) lane = lanes.push(-1) - 1;
        lanes[lane] = col(a.end_week);
        laneOf.set(a.id, lane);
      }
      const rows = Math.max(1, lanes.length);
      const reposHere = projectRepos(p.id);
      const bandH = Math.max(rows * (CARD_H + GAP) - GAP, reposHere.length * 52 - 12, 150) + BAND_PAD * 2;
      const anyMatch = acts.some(matches);
      const dimProject = filtering && !anyMatch;

      nodes.push(backdrop({ id: `band${p.id}`, type: "band", position: { x: -24, y }, data: { color: p.color, width: LANE_X + colsW + repoW + 24, height: bandH, dim: dimProject } }));
      nodes.push({
        id: `p${p.id}`,
        type: "project",
        position: { x: 0, y: y + Math.max(BAND_PAD, bandH / 2 - 78) },
        data: {
          project: p,
          rollup: ws.rollups.get(p.id)!,
          dim: dimProject,
          count: acts.length,
          planned: acts.reduce((s, a) => s + ws.metrics.get(a.id)!.plannedTotal, 0),
          logged: acts.reduce((s, a) => s + ws.metrics.get(a.id)!.actualToDate, 0),
        },
      });
      for (const a of acts) {
        const span = col(a.end_week) - col(a.start_week) + 1;
        nodes.push({
          id: `a${a.id}`,
          type: "activity",
          position: { x: LANE_X + col(a.start_week) * WEEK_PX + GAP / 2, y: y + BAND_PAD + laneOf.get(a.id)! * (CARD_H + GAP) },
          data: {
            a,
            m: ws.metrics.get(a.id)!,
            dim: filtering && !matches(a),
            width: span * WEEK_PX - GAP,
            now: a.start_week <= current && a.end_week >= current && a.status !== "done",
            weeks: span,
          },
        });
      }
      reposHere.forEach((r, i) => {
        nodes.push({ id: `r${r.id}`, type: "repo", position: { x: LANE_X + colsW + 40, y: y + BAND_PAD + i * 52 }, data: { repo: r, dim: dimProject } });
      });
      y += bandH + BAND_GAP;
    }

    const todayX = (diffDays(first, today()) / 7) * WEEK_PX;
    nodes.unshift(
      backdrop({
        id: "grid",
        type: "grid",
        position: { x: LANE_X, y: 0 },
        data: { weeks, height: y - BAND_GAP + 16, today: todayX >= 0 && todayX <= colsW ? todayX : null, current },
      }),
    );

    const byId = new Map(ws.activities.map((a) => [a.id, a]));
    for (const d of ws.dependencies) {
      const from = ws.metrics.get(d.from_id);
      const src = byId.get(d.from_id);
      const dst = byId.get(d.to_id);
      // Same or overlapping weeks: go down the column instead of looping around the cards.
      const vertical = !!src && !!dst && dst.start_week <= src.end_week;
      const late = !!from && ["behind", "blocked"].includes(from.health);
      const color = late ? "var(--bad)" : from?.health === "done" ? "var(--ok)" : "var(--accent)";
      edges.push({
        id: `d${d.from_id}-${d.to_id}`,
        source: `a${d.from_id}`,
        target: `a${d.to_id}`,
        sourceHandle: vertical ? "b" : undefined,
        targetHandle: vertical ? "t" : undefined,
        type: "smoothstep",
        pathOptions: { borderRadius: 14 },
        animated: from?.health !== "done",
        markerEnd: { type: MarkerType.ArrowClosed, color, width: 16, height: 16 },
        style: { stroke: color, strokeWidth: 1.8, opacity: 0.85 },
      } as Edge);
    }
    return { nodes, edges, objects: ws.projects.length };
  }, [ws, repos, query, healthFilter]);

  if (!ws) return null;

  return (
    <div style={{ display: "flex", height: "100%" }}>
      <div ref={box} style={{ flex: 1, position: "relative" }}>
        <div className="graph-toolbar">
          <input className="input" placeholder="Filter objects…" value={query} onChange={(e) => setQuery(e.target.value)} style={{ width: 220 }} />
          <select className="input" value={healthFilter} onChange={(e) => setHealthFilter(e.target.value as Health | "")} style={{ width: 150 }}>
            <option value="">All health</option>
            {(Object.keys(HEALTH_LABEL) as Health[]).map((h) => (
              <option key={h} value={h}>
                {HEALTH_LABEL[h]}
              </option>
            ))}
          </select>
          <span className="faint" style={{ fontSize: 12.5 }}>
            columns = weeks · rows = projects · arrows = dependencies
          </span>
        </div>
        {objects === 0 && (
          <div className="graph-empty">
            <div>
              <div className="orb">
                <Waypoints size={30} />
              </div>
              <h2>Nothing in orbit yet</h2>
              <p>The graph maps projects, activities and repos on a time axis. Create a project to see it come alive.</p>
              <div style={{ display: "flex", gap: 10, justifyContent: "center", flexWrap: "wrap" }}>
                <button className="btn primary" onClick={newProject}>
                  <Plus size={16} /> New project
                </button>
              </div>
            </div>
          </div>
        )}
        <ReactFlow
          key={nodes.length}
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          colorMode="dark"
          fitView
          fitViewOptions={{ padding: 0.08, maxZoom: 1 }}
          minZoom={0.2}
          nodesConnectable={false}
          proOptions={{ hideAttribution: true }}
          onNodeClick={(_, n) => {
            if (n.type === "project" || n.type === "activity" || n.type === "repo") setSel({ kind: n.type, id: Number(n.id.slice(1)) });
          }}
          onPaneClick={() => setSel(null)}
          onNodeMouseEnter={(e, n) => {
            if (n.type !== "activity" || !box.current) return;
            keepHover();
            const el = (e.target as Element).closest(".react-flow__node") ?? (e.target as Element);
            const r = el.getBoundingClientRect();
            const c = box.current.getBoundingClientRect();
            const W = HOVER_W + 14;
            const left = r.right - c.left + W <= c.width ? r.right - c.left + 12 : Math.max(8, r.left - c.left - W);
            const top = Math.min(Math.max(8, r.top - c.top - 10), Math.max(8, c.height - Math.min(HOVER_MAX_H, c.height - 16) - 8));
            setHover({ id: Number(n.id.slice(1)), left, top });
          }}
          onNodeMouseLeave={() => dropHover()}
          onMoveStart={() => dropHover(0)}
        >
          <Background variant={BackgroundVariant.Dots} gap={24} size={1} color="var(--grid-dot)" />
          <Controls showInteractive={false} />
        </ReactFlow>
        {hover && (
          <ActivityHoverCard
            key={hover.id}
            ws={ws}
            id={hover.id}
            style={{ left: hover.left, top: hover.top }}
            onEnter={keepHover}
            onLeave={() => dropHover()}
          />
        )}
      </div>
      {sel && <Inspector ws={ws} sel={sel} repos={repos ?? []} onSelect={setSel} />}
    </div>
  );
}

function Inspector({
  ws,
  sel,
  repos,
  onSelect,
}: {
  ws: Workspace;
  sel: NonNullable<Selection>;
  repos: Repo[];
  onSelect: (s: Selection) => void;
}) {
  const nav = useNavigate();
  const { logWork } = useDialogs();

  let body: React.ReactNode = null;
  if (sel.kind === "project") {
    const p = ws.projects.find((x) => x.id === sel.id);
    if (!p) return null;
    const r = ws.rollups.get(p.id)!;
    const acts = ws.activities.filter((a) => a.project_id === p.id);
    body = (
      <>
        <div className="insp-type">Project</div>
        <h2>
          <Dot color={p.color} size={10} /> {p.name}
        </h2>
        <div style={{ display: "flex", gap: 6, marginBottom: 18 }}>
          <StatusPill status={p.status} />
          <HealthPill health={r.health} />
        </div>
        <p className="dim">{p.description}</p>
        <Props
          rows={[
            ["Progress", `${r.progress}%`],
            ["Planned to date", fmtHours(r.plannedToDate)],
            ["Logged", fmtHours(r.actualToDate)],
            ["Variance", fmtSigned(r.variance)],
            ["Target", p.target_date ? fmtShort(p.target_date) : "—"],
          ]}
        />
        <div className="insp-type" style={{ marginTop: 14 }}>
          Linked objects · {acts.length}
        </div>
        {acts.map((a) => (
          <LinkRow key={a.id} onClick={() => onSelect({ kind: "activity", id: a.id })} health={ws.metrics.get(a.id)!.health}>
            <span className="mono faint">{activityKey(a)}</span> {a.name}
          </LinkRow>
        ))}
        <div className="insp-actions">
          <button className="btn primary" onClick={() => nav(`/projects/${p.id}`)}>
            Open project
          </button>
        </div>
      </>
    );
  } else if (sel.kind === "activity") {
    const a = ws.activities.find((x) => x.id === sel.id);
    if (!a) return null;
    const m = ws.metrics.get(a.id)!;
    const ups = ws.dependencies.filter((d) => d.to_id === a.id).map((d) => ws.activities.find((x) => x.id === d.from_id)!);
    const downs = ws.dependencies.filter((d) => d.from_id === a.id).map((d) => ws.activities.find((x) => x.id === d.to_id)!);
    body = (
      <>
        <div className="insp-type">Activity · {activityKey(a)}</div>
        <h2>{a.name}</h2>
        <div style={{ display: "flex", gap: 6, marginBottom: 18 }}>
          <StatusPill status={a.status} />
          <HealthPill health={m.health} />
        </div>
        <p className="dim">{a.description}</p>
        <Props
          rows={[
            ["Window", fmtSpan(a.start_week, a.end_week)],
            ["Progress", `${a.status === "done" ? 100 : a.progress}%`],
            ["This week", `${fmtHours(m.actualThisWeek)} / ${fmtHours(m.plannedThisWeek)}`],
            ["To date", `${fmtHours(m.actualToDate)} / ${fmtHours(m.plannedToDate)}`],
            ["Variance", fmtSigned(m.variance)],
            ["Projected end", m.projectedEnd ? `${fmtShort(m.projectedEnd)}${m.slipWeeks > 0 ? ` (+${m.slipWeeks}w)` : ""}` : "—"],
          ]}
        />
        <div className="insp-type" style={{ marginTop: 14 }}>
          Project
        </div>
        <LinkRow onClick={() => onSelect({ kind: "project", id: a.project_id })}>
          <Dot color={a.project_color} /> {a.project_name}
        </LinkRow>
        {ups.length > 0 && <div className="insp-type">Blocked by</div>}
        {ups.map((u) => (
          <LinkRow key={u.id} onClick={() => onSelect({ kind: "activity", id: u.id })} health={ws.metrics.get(u.id)!.health}>
            <span className="mono faint">{activityKey(u)}</span> {u.name}
          </LinkRow>
        ))}
        {downs.length > 0 && <div className="insp-type">Blocks</div>}
        {downs.map((d) => (
          <LinkRow key={d.id} onClick={() => onSelect({ kind: "activity", id: d.id })} health={ws.metrics.get(d.id)!.health}>
            <span className="mono faint">{activityKey(d)}</span> {d.name}
          </LinkRow>
        ))}
        <ActivityResources id={a.id} />
        <div className="insp-actions">
          <button className="btn primary" onClick={() => nav(`/activities/${a.id}`)}>
            Open activity
          </button>
          <button className="btn" onClick={() => logWork(a.id)}>
            Log work
          </button>
        </div>
      </>
    );
  } else {
    const r = repos.find((x) => x.id === sel.id);
    if (!r) return null;
    body = (
      <>
        <div className="insp-type">Repository</div>
        <h2 className="mono">{r.full_name}</h2>
        <Props rows={[["Last synced", r.synced_at ? r.synced_at.slice(0, 16).replace("T", " ") : "never"]]} />
        <div className="insp-actions">
          <Link className="btn" to="/github">
            Open GitHub view
          </Link>
        </div>
      </>
    );
  }

  return (
    <aside className="inspector">
      <button className="btn ghost sm" style={{ float: "right" }} onClick={() => onSelect(null)} aria-label="Close inspector">
        ✕
      </button>
      {body}
    </aside>
  );
}

function Props({ rows }: { rows: [string, string][] }) {
  return (
    <table className="props">
      <tbody>
        {rows.map(([k, v]) => (
          <tr key={k}>
            <td>{k}</td>
            <td className="mono">{v}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function LinkRow({ children, onClick, health }: { children: React.ReactNode; onClick: () => void; health?: Health }) {
  return (
    <button className="link-row" onClick={onClick}>
      {health && <span style={{ width: 6, height: 6, borderRadius: 3, background: HEALTH_COLOR[health], flex: "none" }} />}
      <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{children}</span>
      <span className="faint" style={{ marginLeft: "auto" }}>
        →
      </span>
    </button>
  );
}

const HOVER_W = 320;
const HOVER_MAX_H = 520;

/** Resources block for the inspector; renders nothing when the activity has none. */
function ActivityResources({ id }: { id: number }) {
  const { data: items = [] } = useData(() => listResources(id), [id]);
  if (items.length === 0) return null;
  return (
    <>
      <div className="insp-type">Resources · {items.length}</div>
      <ResourceList items={items} compact />
    </>
  );
}

/** Quick look shown while hovering an activity: health, hours, a weekly mini chart and its resources. */
function ActivityHoverCard({
  ws,
  id,
  style,
  onEnter,
  onLeave,
}: {
  ws: Workspace;
  id: number;
  style: React.CSSProperties;
  onEnter: () => void;
  onLeave: () => void;
}) {
  const nav = useNavigate();
  const { logWork } = useDialogs();
  const { data: resources } = useData(() => listResources(id), [id]);
  const a = ws.activities.find((x) => x.id === id);
  const weeks = useMemo(() => {
    if (!a) return [];
    const last = [a.end_week, weekStart()].sort()[1];
    return weeksBetween(a.start_week, last)
      .slice(-8)
      .map((w) => ({
        w,
        planned: ws.allocations.find((x) => x.activity_id === a.id && x.week_start === w)?.planned_hours ?? 0,
        actual: ws.logs.filter((l) => l.activity_id === a.id && weekStart(l.date) === w).reduce((s, l) => s + l.hours, 0),
      }));
  }, [ws, a]);
  if (!a) return null;
  const m = ws.metrics.get(a.id)!;
  const progress = a.status === "done" ? 100 : a.progress;
  const peak = Math.max(1, ...weeks.flatMap((x) => [x.planned, x.actual]));
  const cur = weekStart();
  const chartW = HOVER_W - 34;
  const colW = chartW / Math.max(weeks.length, 1);
  const lastLog = ws.logs.find((l) => l.activity_id === a.id);
  const shown = (resources ?? []).slice(0, 5);

  return (
    <div className="hovercard" style={{ ...style, width: HOVER_W, maxHeight: `min(${HOVER_MAX_H}px, calc(100% - 16px))` }} onMouseEnter={onEnter} onMouseLeave={onLeave}>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <span className="mono faint" style={{ fontSize: 12 }}>
          {activityKey(a)}
        </span>
        <span style={{ marginLeft: "auto" }}>
          <HealthPill health={m.health} />
        </span>
      </div>
      <div className="hc-title">{a.name}</div>
      <div className="faint mono" style={{ fontSize: 12, marginBottom: 8 }}>
        {fmtSpan(a.start_week, a.end_week)}
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <div style={{ flex: 1 }}>
          <ProgressBar value={progress} color={a.project_color} />
        </div>
        <span className="mono" style={{ fontSize: 13 }}>
          {progress}%
        </span>
      </div>

      <div className="hc-stats">
        <div>
          <span>This week</span>
          <b className="mono">
            {fmtHours(m.actualThisWeek)} / {fmtHours(m.plannedThisWeek)}
          </b>
        </div>
        <div>
          <span>To date</span>
          <b className="mono">
            {fmtHours(m.actualToDate)} / {fmtHours(m.plannedToDate)}
          </b>
        </div>
        <div>
          <span>Variance</span>
          <b className="mono" style={{ color: m.variance < -1 ? "var(--bad)" : undefined }}>
            {fmtSigned(m.variance)}
          </b>
        </div>
        <div>
          <span>Projected end</span>
          <b className="mono" style={{ color: m.slipWeeks > 0 ? "var(--bad)" : undefined }}>
            {m.projectedEnd ? `${fmtShort(m.projectedEnd)}${m.slipWeeks > 0 ? ` +${m.slipWeeks}w` : ""}` : "—"}
          </b>
        </div>
      </div>

      {weeks.length > 0 && (
        <div>
          <svg width={chartW} height={58} className="hc-chart" role="img" aria-label="Planned and logged hours per week">
            {weeks.map((x, i) => {
              const h = (v: number) => (v / peak) * 40;
              const bw = Math.min(14, colW * 0.3);
              const x0 = i * colW + colW / 2 - bw - 1;
              return (
                <g key={x.w}>
                  <title>{`Week of ${fmtShort(x.w)}: ${fmtHours(x.actual)} logged / ${fmtHours(x.planned)} planned`}</title>
                  <rect x={x0} y={44 - h(x.planned)} width={bw} height={h(x.planned)} rx={2} fill="var(--chart-planned)" />
                  <rect x={x0 + bw + 2} y={44 - h(x.actual)} width={bw} height={h(x.actual)} rx={2} fill={a.project_color} />
                  <text x={i * colW + colW / 2} y={56} textAnchor="middle" fontSize={10} fill={x.w === cur ? "var(--text)" : "var(--text-faint)"}>
                    {fmtShort(x.w)}
                  </text>
                </g>
              );
            })}
          </svg>
          <div className="hc-legend">
            <span>
              <i style={{ background: "var(--chart-planned)" }} /> planned
            </span>
            <span>
              <i style={{ background: a.project_color }} /> logged
            </span>
            {lastLog && <span style={{ marginLeft: "auto" }}>last log {fmtShort(lastLog.date)}</span>}
          </div>
        </div>
      )}

      <div className="insp-type" style={{ margin: "12px 0 2px" }}>
        Resources{resources && resources.length > 0 ? ` · ${resources.length}` : ""}
      </div>
      {resources && resources.length > 0 ? (
        <>
          <ResourceList items={shown} compact />
          {resources.length > shown.length && (
            <button className="btn ghost sm" onClick={() => nav(`/activities/${a.id}`)}>
              +{resources.length - shown.length} more
            </button>
          )}
        </>
      ) : (
        <div className="faint" style={{ fontSize: 12.5 }}>
          None yet. Add links and files on the activity page.
        </div>
      )}

      <div className="hc-actions">
        <button className="btn primary sm" onClick={() => nav(`/activities/${a.id}`)}>
          <ArrowUpRight size={14} /> Open
        </button>
        <button className="btn sm" onClick={() => logWork(a.id)}>
          <Timer size={14} /> Log work
        </button>
      </div>
    </div>
  );
}
