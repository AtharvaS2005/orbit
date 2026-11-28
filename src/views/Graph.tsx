import "@xyflow/react/dist/style.css";
import {
  Background,
  BackgroundVariant,
  Controls,
  Handle,
  Position,
  ReactFlow,
  type Edge,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import { Plus, Sparkles, Waypoints } from "lucide-react";
import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useDialogs } from "../components/dialogs";
import { Dot, HealthPill, ProgressBar, StatusPill } from "../components/ui";
import { listRepos } from "../db/repo";
import { seedDemo } from "../db/seed";
import { activityKey, type ActivityRow, type Project, type Repo } from "../db/types";
import { diffDays, fmtShort } from "../lib/dates";
import { HEALTH_COLOR, HEALTH_LABEL, fmtHours, fmtPct, fmtSigned, type ActivityMetrics, type Health, type ProjectRollup } from "../lib/metrics";
import { useData } from "../lib/useData";
import { useWorkspace, type Workspace } from "../lib/workspace";

type ProjectData = { project: Project; rollup: ProjectRollup; dim: boolean };
type ActivityData = { a: ActivityRow; m: ActivityMetrics; dim: boolean };
type RepoData = { repo: Repo; dim: boolean };

const WEEK_PX = 90;
const NODE_W = 200;
const BAND_GAP = 60;
const NODE_H = 64;

function ProjectNode({ data, selected }: NodeProps<Node<ProjectData>>) {
  const { project: p, rollup: r, dim } = data;
  return (
    <div className="gnode gproject" style={{ borderColor: selected ? "var(--text)" : p.color, opacity: dim ? 0.25 : 1 }}>
      <Handle type="source" position={Position.Right} />
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <Dot color={p.color} size={10} />
        <span className="mono faint">{p.code}</span>
        <span style={{ marginLeft: "auto", width: 8, height: 8, borderRadius: 4, background: HEALTH_COLOR[r.health] }} />
      </div>
      <div style={{ fontWeight: 600, fontSize: 14, margin: "4px 0 6px" }}>{p.name}</div>
      <ProgressBar value={r.progress} color={p.color} />
      <div className="faint mono" style={{ fontSize: 12, marginTop: 4 }}>
        {r.progress}% · pace {fmtPct(r.pace)}
      </div>
    </div>
  );
}

function ActivityNode({ data, selected }: NodeProps<Node<ActivityData>>) {
  const { a, m, dim } = data;
  const progress = a.status === "done" ? 100 : a.progress;
  return (
    <div
      className="gnode gactivity"
      style={{
        borderColor: selected ? "var(--text)" : "var(--border-strong)",
        boxShadow: `inset 3px 0 0 ${HEALTH_COLOR[m.health]}`,
        opacity: dim ? 0.2 : 1,
      }}
    >
      <Handle type="target" position={Position.Left} />
      <Handle type="source" position={Position.Right} />
      <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
        <span className="mono faint" style={{ fontSize: 12 }}>
          {activityKey(a)}
        </span>
        <span style={{ marginLeft: "auto", fontSize: 12, color: HEALTH_COLOR[m.health] }}>{HEALTH_LABEL[m.health]}</span>
      </div>
      <div style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", margin: "2px 0 5px" }}>{a.name}</div>
      <ProgressBar value={progress} color={a.project_color} />
    </div>
  );
}

function RepoNode({ data, selected }: NodeProps<Node<RepoData>>) {
  return (
    <div className="gnode grepo" style={{ borderColor: selected ? "var(--text)" : undefined, opacity: data.dim ? 0.25 : 1 }}>
      <Handle type="target" position={Position.Left} />
      <span className="faint">⎇</span> <span className="mono">{data.repo.full_name}</span>
    </div>
  );
}

const nodeTypes = { project: ProjectNode, activity: ActivityNode, repo: RepoNode };

type Selection = { kind: "project"; id: number } | { kind: "activity"; id: number } | { kind: "repo"; id: number } | null;

export default function Graph() {
  const ws = useWorkspace();
  const { newProject } = useDialogs();
  const { data: repos } = useData(listRepos);
  const [sel, setSel] = useState<Selection>(null);
  const [query, setQuery] = useState("");
  const [healthFilter, setHealthFilter] = useState<Health | "">("");

  const { nodes, edges } = useMemo(() => {
    if (!ws) return { nodes: [] as Node[], edges: [] as Edge[] };
    const q = query.trim().toLowerCase();
    const matches = (a: ActivityRow) =>
      (!q || `${activityKey(a)} ${a.name} ${a.description}`.toLowerCase().includes(q)) &&
      (!healthFilter || ws.metrics.get(a.id)!.health === healthFilter);
    const filtering = !!q || !!healthFilter;

    const origin = ws.activities.reduce((m, a) => (a.start_week < m ? a.start_week : m), ws.activities[0]?.start_week ?? "9999");
    const maxX = ws.activities.reduce((m, a) => Math.max(m, (diffDays(origin, a.end_week) / 7) * WEEK_PX), 0);
    const nodes: Node[] = [];
    const edges: Edge[] = [];
    let y = 0;

    for (const p of ws.projects) {
      const acts = ws.activities.filter((a) => a.project_id === p.id);
      // Greedy lane packing in pixel space so cards never overlap.
      const xOf = (a: ActivityRow) => 300 + (diffDays(origin, a.start_week) / 7) * WEEK_PX;
      const lanes: number[] = [];
      const laneOf = new Map<number, number>();
      for (const a of [...acts].sort((x, z) => x.start_week.localeCompare(z.start_week))) {
        const left = xOf(a);
        let lane = lanes.findIndex((right) => right + 16 <= left);
        if (lane === -1) lane = lanes.push(0) - 1;
        lanes[lane] = left + NODE_W;
        laneOf.set(a.id, lane);
      }
      const bandH = Math.max(1, lanes.length) * (NODE_H + 16);
      const anyMatch = acts.some(matches);
      nodes.push({
        id: `p${p.id}`,
        type: "project",
        position: { x: 0, y: y + bandH / 2 - 45 },
        data: { project: p, rollup: ws.rollups.get(p.id)!, dim: filtering && !anyMatch },
      });
      for (const a of acts) {
        nodes.push({
          id: `a${a.id}`,
          type: "activity",
          position: { x: xOf(a), y: y + laneOf.get(a.id)! * (NODE_H + 16) },
          data: { a, m: ws.metrics.get(a.id)!, dim: filtering && !matches(a) },
        });
        edges.push({
          id: `pa${a.id}`,
          source: `p${p.id}`,
          target: `a${a.id}`,
          style: { stroke: p.color, strokeOpacity: 0.25 },
        });
      }
      const projectRepos = (repos ?? []).filter((r) => r.project_id === p.id);
      projectRepos.forEach((r, i) => {
        nodes.push({
          id: `r${r.id}`,
          type: "repo",
          position: { x: 300 + maxX + NODE_W + 120, y: y + i * 50 },
          data: { repo: r, dim: filtering && !anyMatch },
        });
        edges.push({ id: `pr${r.id}`, source: `p${p.id}`, target: `r${r.id}`, style: { stroke: "var(--line)", strokeDasharray: "2 4" } });
      });
      y += Math.max(bandH, projectRepos.length * 50) + BAND_GAP;
    }

    for (const d of ws.dependencies) {
      const from = ws.metrics.get(d.from_id);
      edges.push({
        id: `d${d.from_id}-${d.to_id}`,
        source: `a${d.from_id}`,
        target: `a${d.to_id}`,
        animated: from?.health !== "done",
        style: { stroke: from && ["behind", "blocked"].includes(from.health) ? "var(--bad)" : "var(--text-dim)", strokeWidth: 1.5 },
      });
    }
    return { nodes, edges };
  }, [ws, repos, query, healthFilter]);

  if (!ws) return null;

  return (
    <div style={{ display: "flex", height: "100%" }}>
      <div style={{ flex: 1, position: "relative" }}>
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
            x-axis = time · arrows = dependencies
          </span>
        </div>
        {nodes.length === 0 && (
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
                <button className="btn" onClick={() => seedDemo()}>
                  <Sparkles size={16} /> Load demo data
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
          fitViewOptions={{ padding: 0.15 }}
          minZoom={0.2}
          nodesConnectable={false}
          proOptions={{ hideAttribution: true }}
          onNodeClick={(_, n) => setSel({ kind: n.type as "project" | "activity" | "repo", id: Number(n.id.slice(1)) })}
          onPaneClick={() => setSel(null)}
        >
          <Background variant={BackgroundVariant.Dots} gap={20} size={1} color="var(--grid-dot)" />
          <Controls showInteractive={false} />
        </ReactFlow>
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
            ["Window", `${fmtShort(a.start_week)} → ${fmtShort(a.end_week)}`],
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
