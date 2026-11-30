import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import {
  addLog,
  createActivity,
  createProject,
  deleteActivity,
  deleteProject,
  listActivities,
  listProjects,
  updateActivity,
  updateProject,
  type ActivityInput,
  type ProjectInput,
} from "../db/repo";
import { activityKey, type ActivityRow, type ActivityStatus, type Project, type ProjectStatus } from "../db/types";
import { addWeeks, fmtSpan, today, weekStart } from "../lib/dates";
import { useData } from "../lib/useData";
import { Modal } from "./ui";

type Dialog =
  | { kind: "project"; project?: Project }
  | { kind: "activity"; projectId?: number; activity?: ActivityRow }
  | { kind: "log"; activityId?: number };

interface DialogApi {
  newProject(): void;
  editProject(p: Project): void;
  newActivity(projectId?: number): void;
  editActivity(a: ActivityRow): void;
  logWork(activityId?: number): void;
  toast(msg: string): void;
}

const Ctx = createContext<DialogApi | null>(null);

export function useDialogs(): DialogApi {
  const c = useContext(Ctx);
  if (!c) throw new Error("useDialogs outside DialogProvider");
  return c;
}

const PALETTE = ["#3b82f6", "#a855f7", "#14b8a6", "#f59e0b", "#ef4444", "#22c55e", "#ec4899", "#64748b"];

export function DialogProvider({ children }: { children: ReactNode }) {
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const close = useCallback(() => setDialog(null), []);

  const toast = useCallback((msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => setToastMsg((m) => (m === msg ? null : m)), 2600);
  }, []);

  const api = useMemo<DialogApi>(
    () => ({
      newProject: () => setDialog({ kind: "project" }),
      editProject: (project) => setDialog({ kind: "project", project }),
      newActivity: (projectId) => setDialog({ kind: "activity", projectId }),
      editActivity: (activity) => setDialog({ kind: "activity", activity }),
      logWork: (activityId) => setDialog({ kind: "log", activityId }),
      toast,
    }),
    [toast],
  );

  return (
    <Ctx.Provider value={api}>
      {children}
      {dialog?.kind === "project" && <ProjectDialog project={dialog.project} onClose={close} toast={toast} />}
      {dialog?.kind === "activity" && (
        <ActivityDialog projectId={dialog.projectId} activity={dialog.activity} onClose={close} toast={toast} />
      )}
      {dialog?.kind === "log" && <LogDialog activityId={dialog.activityId} onClose={close} toast={toast} />}
      {toastMsg && <div className="toast">{toastMsg}</div>}
    </Ctx.Provider>
  );
}

// ---------- Project ----------

function ProjectDialog({ project, onClose, toast }: { project?: Project; onClose: () => void; toast: (m: string) => void }) {
  const navigate = useNavigate();
  const [f, setF] = useState<ProjectInput>(
    project
      ? { ...project }
      : {
          code: "",
          name: "",
          description: "",
          color: PALETTE[Math.floor(Math.random() * PALETTE.length)],
          status: "active",
          start_date: today(),
          target_date: null,
        },
  );
  const [err, setErr] = useState("");
  const set = <K extends keyof ProjectInput>(k: K, v: ProjectInput[K]) => setF((x) => ({ ...x, [k]: v }));

  const save = async () => {
    if (!f.name.trim()) return setErr("Name is required.");
    const code = (f.code || f.name.replace(/[^A-Za-z]/g, "").slice(0, 3)).toUpperCase();
    if (!/^[A-Z][A-Z0-9]{1,5}$/.test(code)) return setErr("Code must be 2–6 letters/digits, starting with a letter.");
    try {
      if (project) {
        await updateProject(project.id, { ...f, code });
        toast("Project updated");
      } else {
        const id = await createProject({ ...f, code });
        toast(`Project ${code} created`);
        navigate(`/projects/${id}`);
      }
      onClose();
    } catch (e) {
      setErr(String(e).includes("UNIQUE") ? `Code ${code} is already used.` : String(e));
    }
  };

  const remove = async () => {
    if (!project || !window.confirm(`Delete ${project.name} and all its activities, plans and logs?`)) return;
    await deleteProject(project.id);
    toast("Project deleted");
    onClose();
    navigate("/projects");
  };

  return (
    <Modal
      title={project ? `Edit ${project.code}` : "New project"}
      onClose={onClose}
      footer={
        <>
          {project && (
            <button className="btn danger" style={{ marginRight: "auto" }} onClick={remove}>
              Delete
            </button>
          )}
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" onClick={save}>
            {project ? "Save" : "Create project"}
          </button>
        </>
      }
    >
      <div className="form">
        <div className="form-row" style={{ gridTemplateColumns: "1fr 110px" }}>
          <div className="field">
            <label>Name</label>
            <input className="input" autoFocus value={f.name} onChange={(e) => set("name", e.target.value)} />
          </div>
          <div className="field">
            <label>Code</label>
            <input
              className="input mono"
              placeholder="AUTO"
              value={f.code}
              maxLength={6}
              onChange={(e) => set("code", e.target.value.toUpperCase())}
            />
          </div>
        </div>
        <div className="field">
          <label>Description</label>
          <textarea className="input" value={f.description} onChange={(e) => set("description", e.target.value)} />
        </div>
        <div className="form-row">
          <div className="field">
            <label>Start</label>
            <input type="date" className="input" value={f.start_date} onChange={(e) => set("start_date", e.target.value)} />
          </div>
          <div className="field">
            <label>Target</label>
            <input
              type="date"
              className="input"
              value={f.target_date ?? ""}
              onChange={(e) => set("target_date", e.target.value || null)}
            />
          </div>
          <div className="field">
            <label>Status</label>
            <select className="input" value={f.status} onChange={(e) => set("status", e.target.value as ProjectStatus)}>
              <option value="active">Active</option>
              <option value="paused">Paused</option>
              <option value="done">Done</option>
            </select>
          </div>
        </div>
        <div className="field">
          <label>Color</label>
          <div style={{ display: "flex", gap: 6 }}>
            {PALETTE.map((c) => (
              <button
                key={c}
                onClick={() => set("color", c)}
                aria-label={c}
                style={{
                  width: 24,
                  height: 24,
                  borderRadius: 5,
                  background: c,
                  cursor: "pointer",
                  border: f.color === c ? "2px solid var(--text)" : "2px solid transparent",
                }}
              />
            ))}
          </div>
        </div>
        {err && <div style={{ color: "var(--bad)" }}>{err}</div>}
      </div>
    </Modal>
  );
}

// ---------- Activity ----------

function ActivityDialog({
  projectId,
  activity,
  onClose,
  toast,
}: {
  projectId?: number;
  activity?: ActivityRow;
  onClose: () => void;
  toast: (m: string) => void;
}) {
  const navigate = useNavigate();
  const { data: projects } = useData(listProjects);
  const w = weekStart();
  const [f, setF] = useState<ActivityInput>(
    activity
      ? { ...activity }
      : {
          project_id: projectId ?? 0,
          name: "",
          description: "",
          status: "todo",
          start_week: w,
          end_week: addWeeks(w, 1),
          estimate_hours: 10,
          progress: 0,
        },
  );
  const [err, setErr] = useState("");
  const set = <K extends keyof ActivityInput>(k: K, v: ActivityInput[K]) => setF((x) => ({ ...x, [k]: v }));
  const pid = f.project_id || projects?.[0]?.id || 0;

  const save = async () => {
    if (!f.name.trim()) return setErr("Name is required.");
    if (!pid) return setErr("Create a project first.");
    const start = weekStart(f.start_week);
    const end = weekStart(f.end_week);
    if (end < start) return setErr("End week must be on or after start week.");
    const input = { ...f, project_id: pid, start_week: start, end_week: end };
    if (activity) {
      await updateActivity(activity.id, input);
      toast("Activity updated");
    } else {
      const id = await createActivity(input);
      toast("Activity created — weekly plan spread evenly");
      navigate(`/activities/${id}`);
    }
    onClose();
  };

  const remove = async () => {
    if (!activity || !window.confirm(`Delete ${activityKey(activity)} and its plan and logs?`)) return;
    await deleteActivity(activity.id);
    toast("Activity deleted");
    onClose();
    navigate(`/projects/${activity.project_id}`);
  };

  return (
    <Modal
      title={activity ? `Edit ${activityKey(activity)}` : "New activity"}
      onClose={onClose}
      footer={
        <>
          {activity && (
            <button className="btn danger" style={{ marginRight: "auto" }} onClick={remove}>
              Delete
            </button>
          )}
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" onClick={save}>
            {activity ? "Save" : "Create activity"}
          </button>
        </>
      }
    >
      <div className="form">
        <div className="field">
          <label>Project</label>
          <select className="input" value={pid} onChange={(e) => set("project_id", Number(e.target.value))}>
            {projects?.map((p) => (
              <option key={p.id} value={p.id}>
                {p.code} · {p.name}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label>Name</label>
          <input className="input" autoFocus value={f.name} onChange={(e) => set("name", e.target.value)} />
        </div>
        <div className="field">
          <label>Description</label>
          <textarea className="input" value={f.description} onChange={(e) => set("description", e.target.value)} />
        </div>
        <div className="form-row">
          <div className="field">
            <label>Start week</label>
            <input type="date" className="input" value={f.start_week} onChange={(e) => set("start_week", e.target.value)} />
          </div>
          <div className="field">
            <label>End week</label>
            <input type="date" className="input" value={f.end_week} onChange={(e) => set("end_week", e.target.value)} />
          </div>
          <div className="field">
            <label>Estimate (h)</label>
            <input
              type="number"
              min={0}
              step={0.5}
              className="input"
              value={f.estimate_hours}
              onChange={(e) => set("estimate_hours", Number(e.target.value))}
            />
          </div>
        </div>
        <div className="faint" style={{ fontSize: 13.5 }}>
          Weeks run Monday to Sunday: {fmtSpan(weekStart(f.start_week), weekStart(f.end_week))}
        </div>
        <div className="form-row">
          <div className="field">
            <label>Status</label>
            <select className="input" value={f.status} onChange={(e) => set("status", e.target.value as ActivityStatus)}>
              <option value="todo">To do</option>
              <option value="active">Active</option>
              <option value="blocked">Blocked</option>
              <option value="done">Done</option>
            </select>
          </div>
          <div className="field">
            <label>Progress ({f.progress}%)</label>
            <input
              type="range"
              min={0}
              max={100}
              step={5}
              value={f.progress}
              onChange={(e) => set("progress", Number(e.target.value))}
            />
          </div>
        </div>
        {err && <div style={{ color: "var(--bad)" }}>{err}</div>}
      </div>
    </Modal>
  );
}

// ---------- Log work ----------

function LogDialog({ activityId, onClose, toast }: { activityId?: number; onClose: () => void; toast: (m: string) => void }) {
  const { data: acts } = useData(() => listActivities());
  const open = acts?.filter((a) => a.status !== "done") ?? [];
  const [aid, setAid] = useState<number>(activityId ?? 0);
  const [date, setDate] = useState(today());
  const [hours, setHours] = useState(1);
  const [note, setNote] = useState("");
  const [finished, setFinished] = useState(false);
  const [err, setErr] = useState("");
  const chosen = aid || open[0]?.id || 0;
  const current = acts?.find((a) => a.id === chosen);
  const alreadyDone = current?.status === "done";

  const save = async () => {
    if (!chosen) return setErr("Pick an activity.");
    if (!(hours > 0)) return setErr("Hours must be greater than 0.");
    const completes = finished && !alreadyDone;
    await addLog(chosen, date, hours, note.trim(), completes);
    toast(completes ? `Logged ${hours}h · ${current ? activityKey(current) : "activity"} marked done` : `Logged ${hours}h`);
    onClose();
  };

  return (
    <Modal
      title="Log work"
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" onClick={save}>
            Log
          </button>
        </>
      }
    >
      <div
        className="form"
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) void save();
        }}
      >
        <div className="field">
          <label>Activity</label>
          <select className="input" value={chosen} onChange={(e) => setAid(Number(e.target.value))}>
            {(acts ?? [])
              .filter((a) => a.status !== "done" || a.id === activityId)
              .map((a) => (
                <option key={a.id} value={a.id}>
                  {activityKey(a)} · {a.name}
                </option>
              ))}
          </select>
        </div>
        <div className="form-row">
          <div className="field">
            <label>Date</label>
            <input type="date" className="input" value={date} onChange={(e) => setDate(e.target.value)} />
          </div>
          <div className="field">
            <label>Hours</label>
            <input
              type="number"
              min={0.25}
              step={0.25}
              className="input"
              autoFocus
              value={hours}
              onChange={(e) => setHours(Number(e.target.value))}
            />
          </div>
        </div>
        <div className="field">
          <label>What did you do?</label>
          <textarea className="input" value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
        {alreadyDone ? (
          <div className="log-done is-on">
            <span className="log-done-box">✓</span>
            <span>
              <b>Already done</b>
              <span className="faint">These hours are added to the finished activity.</span>
            </span>
          </div>
        ) : (
          <label className={`log-done${finished ? " is-on" : ""}`}>
            <input type="checkbox" checked={finished} onChange={(e) => setFinished(e.target.checked)} />
            <span className="log-done-box">{finished ? "✓" : ""}</span>
            <span>
              <b>This finishes the activity</b>
              <span className="faint">Marks it done (100%). Leave unticked if there's more to do.</span>
            </span>
          </label>
        )}
        <div className="faint" style={{ fontSize: 13.5 }}>
          <kbd>Ctrl</kbd> + <kbd>Enter</kbd> to save
        </div>
        {err && <div style={{ color: "var(--bad)" }}>{err}</div>}
      </div>
    </Modal>
  );
}
