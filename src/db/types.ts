export type ProjectStatus = "active" | "paused" | "done";
export type ActivityStatus = "todo" | "active" | "blocked" | "done";

export interface Project {
  id: number;
  code: string;
  name: string;
  description: string;
  color: string;
  status: ProjectStatus;
  start_date: string;
  target_date: string | null;
  created_at: string;
}

export interface Activity {
  id: number;
  project_id: number;
  seq: number;
  name: string;
  description: string;
  status: ActivityStatus;
  start_week: string;
  end_week: string;
  estimate_hours: number;
  progress: number;
  created_at: string;
}

/** Activity joined with its project's code/name/color. */
export interface ActivityRow extends Activity {
  project_code: string;
  project_name: string;
  project_color: string;
}

export interface Allocation {
  id: number;
  activity_id: number;
  week_start: string;
  planned_hours: number;
  deliverable: string;
}

export interface WorkLog {
  id: number;
  activity_id: number;
  date: string;
  hours: number;
  note: string;
  /** 1 if this session finished the activity. */
  completed: number;
  created_at: string;
}

export interface WorkLogRow extends WorkLog {
  activity_name: string;
  activity_seq: number;
  project_id: number;
  project_code: string;
  project_color: string;
}

export interface Dependency {
  from_id: number;
  to_id: number;
}

export interface Repo {
  id: number;
  full_name: string;
  project_id: number | null;
  synced_at: string | null;
}

export interface Commit {
  sha: string;
  repo: string;
  date: string;
  message: string;
  url: string;
  activity_id: number | null;
}

export type ResourceKind = "book" | "video" | "repo" | "notebook" | "paper" | "link" | "file" | "folder";

export interface Resource {
  id: number;
  activity_id: number;
  title: string;
  url: string;
  kind: ResourceKind;
  created_at: string;
}

export interface Contribution {
  date: string;
  count: number;
}

export const activityKey = (a: { project_code: string; seq: number }) => `${a.project_code}-${a.seq}`;
