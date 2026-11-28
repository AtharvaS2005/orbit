import type { Activity, Allocation, WorkLog } from "../db/types";
import { addWeeks, diffDays, today, weekStart } from "./dates";

export type Health = "ahead" | "on-track" | "at-risk" | "behind" | "blocked" | "done" | "not-started";

export const HEALTH_LABEL: Record<Health, string> = {
  ahead: "Ahead",
  "on-track": "On track",
  "at-risk": "At risk",
  behind: "Behind",
  blocked: "Blocked",
  done: "Done",
  "not-started": "Not started",
};

export const HEALTH_CLASS: Record<Health, string> = {
  ahead: "info",
  "on-track": "ok",
  "at-risk": "warn",
  behind: "bad",
  blocked: "bad",
  done: "ok",
  "not-started": "idle",
};

export const HEALTH_COLOR: Record<Health, string> = {
  ahead: "var(--accent)",
  "on-track": "var(--ok)",
  "at-risk": "var(--warn)",
  behind: "var(--bad)",
  blocked: "var(--bad)",
  done: "var(--ok)",
  "not-started": "var(--idle)",
};

export interface ActivityMetrics {
  plannedTotal: number;
  plannedToDate: number;
  actualToDate: number;
  /** actual − planned-to-date, in hours (negative = behind). */
  variance: number;
  /** actual / planned-to-date (1 = exactly on plan). */
  pace: number;
  health: Health;
  /** Projected finish week based on recent velocity, or null if not computable. */
  projectedEnd: string | null;
  /** Weeks of slip vs. planned end (positive = late). */
  slipWeeks: number;
  plannedThisWeek: number;
  actualThisWeek: number;
}

/** Fraction of the current week elapsed (Mon 00:00 → Sun 24:00), counting today as done. */
function weekFraction(asOf: string): number {
  return Math.min(1, (diffDays(weekStart(asOf), asOf) + 1) / 7);
}

export function activityMetrics(
  a: Activity,
  allocations: Allocation[],
  logs: Pick<WorkLog, "activity_id" | "date" | "hours">[],
  asOf: string = today(),
): ActivityMetrics {
  const curWeek = weekStart(asOf);
  const allocs = allocations.filter((x) => x.activity_id === a.id);
  const mine = logs.filter((l) => l.activity_id === a.id);

  const plannedTotal = allocs.reduce((s, x) => s + x.planned_hours, 0) || a.estimate_hours;
  let plannedToDate = 0;
  let plannedThisWeek = 0;
  for (const x of allocs) {
    if (x.week_start < curWeek) plannedToDate += x.planned_hours;
    else if (x.week_start === curWeek) {
      plannedThisWeek = x.planned_hours;
      plannedToDate += x.planned_hours * weekFraction(asOf);
    }
  }
  const actualToDate = mine.filter((l) => l.date <= asOf).reduce((s, l) => s + l.hours, 0);
  const actualThisWeek = mine.filter((l) => l.date >= curWeek && l.date <= asOf).reduce((s, l) => s + l.hours, 0);
  const variance = actualToDate - plannedToDate;
  const pace = plannedToDate > 0 ? actualToDate / plannedToDate : actualToDate > 0 ? 1 : 0;

  // Velocity over the last 3 weeks, falling back to the plan's weekly average.
  const since = addWeeks(curWeek, -2);
  const recent = mine.filter((l) => l.date >= since && l.date <= asOf).reduce((s, l) => s + l.hours, 0);
  const elapsedWeeks = Math.max(1, Math.min(3, (diffDays(since, asOf) + 1) / 7));
  const velocity = recent > 0 ? recent / elapsedWeeks : 0;

  let projectedEnd: string | null = null;
  let slipWeeks = 0;
  const remaining = Math.max(0, plannedTotal - actualToDate);
  if (a.status === "done") {
    projectedEnd = a.end_week;
  } else if (velocity > 0) {
    const weeksNeeded = Math.ceil(remaining / velocity);
    projectedEnd = addWeeks(curWeek, Math.max(0, weeksNeeded - 1));
    slipWeeks = Math.round(diffDays(a.end_week, projectedEnd) / 7);
  } else if (a.start_week <= curWeek && remaining > 0) {
    slipWeeks = Math.max(0, Math.round(diffDays(a.end_week, curWeek) / 7));
  }

  let health: Health;
  if (a.status === "done") health = "done";
  else if (a.status === "blocked") health = "blocked";
  else if (plannedToDate <= 0 && actualToDate <= 0) health = "not-started";
  else if (pace >= 1.15) health = "ahead";
  else if (pace >= 0.9) health = "on-track";
  else if (pace >= 0.7) health = "at-risk";
  else health = "behind";
  if (health === "on-track" && slipWeeks >= 2) health = "at-risk";

  return {
    plannedTotal,
    plannedToDate,
    actualToDate,
    variance,
    pace,
    health,
    projectedEnd,
    slipWeeks,
    plannedThisWeek,
    actualThisWeek,
  };
}

export interface ProjectRollup {
  plannedTotal: number;
  plannedToDate: number;
  actualToDate: number;
  variance: number;
  pace: number;
  health: Health;
  progress: number;
  counts: Record<Health, number>;
  slipWeeks: number;
}

export function projectRollup(activities: Activity[], allocations: Allocation[], logs: WorkLog[], asOf = today()): ProjectRollup {
  const counts = Object.fromEntries(Object.keys(HEALTH_LABEL).map((k) => [k, 0])) as Record<Health, number>;
  let plannedTotal = 0,
    plannedToDate = 0,
    actualToDate = 0,
    weighted = 0,
    slipWeeks = 0;
  for (const a of activities) {
    const m = activityMetrics(a, allocations, logs, asOf);
    counts[m.health] += 1;
    plannedTotal += m.plannedTotal;
    plannedToDate += m.plannedToDate;
    actualToDate += m.actualToDate;
    weighted += (a.status === "done" ? 100 : a.progress) * m.plannedTotal;
    slipWeeks = Math.max(slipWeeks, m.slipWeeks);
  }
  const pace = plannedToDate > 0 ? actualToDate / plannedToDate : 1;
  let health: Health;
  if (activities.length && activities.every((a) => a.status === "done")) health = "done";
  else if (counts.behind + counts.blocked > 0 && pace < 0.8) health = "behind";
  else if (counts.behind + counts.blocked + counts["at-risk"] > 0 || pace < 0.9) health = "at-risk";
  else if (plannedToDate === 0) health = "not-started";
  else health = pace >= 1.15 ? "ahead" : "on-track";
  return {
    plannedTotal,
    plannedToDate,
    actualToDate,
    variance: actualToDate - plannedToDate,
    pace,
    health,
    progress: plannedTotal > 0 ? Math.round(weighted / plannedTotal) : 0,
    counts,
    slipWeeks,
  };
}

export const fmtHours = (h: number) => `${Math.round(h * 10) / 10}h`;
export const fmtSigned = (h: number) => `${h >= 0 ? "+" : "−"}${Math.abs(Math.round(h * 10) / 10)}h`;
export const fmtPct = (x: number) => `${Math.round(x * 100)}%`;
