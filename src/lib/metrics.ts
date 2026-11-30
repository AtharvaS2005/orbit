import type { Activity, Allocation, WorkLog } from "../db/types";
import { addDays, addWeeks, diffDays, today, weekStart } from "./dates";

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
  /** Date of the session marked as finishing the activity (null if not done or not recorded). */
  completedOn: string | null;
  /** Days finished after the planned window ended (negative = early). Only set when done. */
  finishDays: number | null;
  /** Hours of planned work earned: the full plan once done, otherwise hours logged (capped at the plan). */
  earned: number;
}

/** Fraction of the current week elapsed (Mon 00:00 → Sun 24:00), counting today as done. */
function weekFraction(asOf: string): number {
  return Math.min(1, (diffDays(weekStart(asOf), asOf) + 1) / 7);
}

export function activityMetrics(
  a: Activity,
  allocations: Allocation[],
  logs: (Pick<WorkLog, "activity_id" | "date" | "hours"> & { completed?: number })[],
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
  const done = a.status === "done";
  const completedOn = done ? mine.filter((l) => l.completed).reduce<string | null>((d, l) => (!d || l.date > d ? l.date : d), null) : null;
  // Once done, the whole plan is due and earned: variance becomes hours over/under budget.
  if (done) plannedToDate = plannedTotal;
  const earned = done ? plannedTotal : Math.min(actualToDate, plannedTotal || actualToDate);
  const variance = actualToDate - plannedToDate;
  const pace = plannedToDate > 0 ? actualToDate / plannedToDate : actualToDate > 0 ? 1 : 0;
  const finishDays = completedOn ? diffDays(addDays(a.end_week, 6), completedOn) : null;

  // Velocity over the last 3 weeks, falling back to the plan's weekly average.
  // The window starts no earlier than the activity itself, so a new activity isn't averaged over weeks it didn't exist.
  const window3 = addWeeks(curWeek, -2);
  const since = a.start_week > window3 ? a.start_week : window3;
  const recent = mine.filter((l) => l.date >= since && l.date <= asOf).reduce((s, l) => s + l.hours, 0);
  const elapsedWeeks = Math.max(1, Math.min(3, (diffDays(since, asOf) + 1) / 7));
  const velocity = recent > 0 ? recent / elapsedWeeks : 0;

  let projectedEnd: string | null = null;
  let slipWeeks = 0;
  const remaining = Math.max(0, plannedTotal - actualToDate);
  if (done) {
    projectedEnd = completedOn ? weekStart(completedOn) : a.end_week;
    slipWeeks = finishDays !== null && finishDays > 0 ? Math.ceil(finishDays / 7) : 0;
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
    completedOn,
    finishDays,
    earned,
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
  forecast: ProjectForecast;
}

export function projectRollup(
  activities: Activity[],
  allocations: Allocation[],
  logs: (Pick<WorkLog, "activity_id" | "date" | "hours"> & { completed?: number })[],
  asOf = today(),
): ProjectRollup {
  const counts = Object.fromEntries(Object.keys(HEALTH_LABEL).map((k) => [k, 0])) as Record<Health, number>;
  let plannedTotal = 0,
    plannedToDate = 0,
    actualToDate = 0,
    earned = 0,
    weighted = 0,
    slipWeeks = 0;
  for (const a of activities) {
    const m = activityMetrics(a, allocations, logs, asOf);
    counts[m.health] += 1;
    plannedTotal += m.plannedTotal;
    plannedToDate += m.plannedToDate;
    actualToDate += m.actualToDate;
    earned += m.earned;
    weighted += (a.status === "done" ? 100 : a.progress) * m.plannedTotal;
    slipWeeks = Math.max(slipWeeks, m.slipWeeks);
  }
  // Project pace is earned work vs work due: finishing an activity counts its whole plan,
  // even if it took fewer hours than planned.
  const pace = plannedToDate > 0 ? earned / plannedToDate : 1;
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
    variance: earned - plannedToDate,
    pace,
    health,
    progress: plannedTotal > 0 ? Math.round(weighted / plannedTotal) : 0,
    counts,
    slipWeeks,
    forecast: projectForecast(activities, allocations, logs, asOf),
  };
}

export const fmtHours = (h: number) => `${Math.round(h * 10) / 10}h`;
export const fmtSigned = (h: number) => `${h >= 0 ? "+" : "−"}${Math.abs(Math.round(h * 10) / 10)}h`;
export const fmtPct = (x: number) => `${Math.round(x * 100)}%`;

/** "3 days early", "on the last day", "1 wk late"… relative to the end of the planned window. */
export function finishText(days: number | null): string {
  if (days === null) return "marked done";
  if (days === 0) return "on the planned last day";
  const n = Math.abs(days);
  const amount = n >= 7 ? `${Math.round(n / 7)} wk` : `${n} day${n === 1 ? "" : "s"}`;
  return `${amount} ${days < 0 ? "early" : "late"}`;
}

// ---------- Project forecast: speed × efficiency → predicted finish ----------

export interface ProjectForecast {
  /** Hours logged per week over the last 3 weeks (falls back to the all-time average). */
  speed: number;
  /** Which window `speed` came from. */
  speedBasis: "recent" | "all-time" | "none";
  /** Hours logged per week since the first log. */
  avgSpeed: number;
  /** Planned hours finished per hour actually worked, from finished activities (1 = exactly as planned). */
  efficiency: number;
  /** How many finished activities `efficiency` is based on (0 = assumed 1×). */
  efficiencySample: number;
  /** Planned hours of work still left. */
  remainingPlanned: number;
  /** Hours you're expected to need for that, adjusted by your efficiency. */
  remainingHours: number;
  /** Predicted date the last activity is finished (null if there's no logged speed yet). */
  finishDate: string | null;
  /** Last day of the project's planned window. */
  plannedEnd: string | null;
  /** finishDate − plannedEnd in days (positive = late). */
  slipDays: number | null;
  /** Hours per week needed from today to finish exactly on the planned end. */
  neededSpeed: number | null;
  /** Logged hours for each of the last 6 weeks, oldest first. */
  weekly: { week: string; hours: number }[];
  done: number;
  total: number;
}

export function projectForecast(
  activities: Activity[],
  allocations: Allocation[],
  logs: (Pick<WorkLog, "activity_id" | "date" | "hours"> & { completed?: number })[],
  asOf: string = today(),
): ProjectForecast {
  const ids = new Set(activities.map((a) => a.id));
  const mine = logs.filter((l) => ids.has(l.activity_id) && l.date <= asOf);
  const curWeek = weekStart(asOf);

  // Speed: hours per week, recent window first.
  const firstLog = mine.reduce<string | null>((d, l) => (!d || l.date < d ? l.date : d), null);
  // Last 3 weeks, but never counting weeks before you started logging.
  const window3 = addWeeks(curWeek, -2);
  const since = firstLog && firstLog > window3 ? firstLog : window3;
  const recentHours = mine.filter((l) => l.date >= since).reduce((s, l) => s + l.hours, 0);
  const recentWeeks = Math.max(1, Math.min(3, (diffDays(since, asOf) + 1) / 7));
  const totalHours = mine.reduce((s, l) => s + l.hours, 0);
  const avgSpeed = firstLog ? totalHours / Math.max(1, (diffDays(firstLog, asOf) + 1) / 7) : 0;
  const speedBasis: ProjectForecast["speedBasis"] = recentHours > 0 ? "recent" : avgSpeed > 0 ? "all-time" : "none";
  const speed = recentHours > 0 ? recentHours / recentWeeks : avgSpeed;

  // Efficiency from finished activities: planned hours ÷ hours it actually took.
  let donePlanned = 0;
  let doneActual = 0;
  let efficiencySample = 0;
  const metrics = activities.map((a) => ({ a, m: activityMetrics(a, allocations, logs, asOf) }));
  for (const { a, m } of metrics) {
    if (a.status === "done" && m.actualToDate > 0 && m.plannedTotal > 0) {
      donePlanned += m.plannedTotal;
      doneActual += m.actualToDate;
      efficiencySample += 1;
    }
  }
  const efficiency = efficiencySample ? Math.min(4, Math.max(0.25, donePlanned / doneActual)) : 1;

  // Remaining work: for each open activity, what's left of its plan after the hours
  // already put in (scaled by efficiency); something is always left until it's marked done.
  let remainingPlanned = 0;
  for (const { a, m } of metrics) {
    if (a.status === "done") continue;
    const credited = m.actualToDate * efficiency;
    remainingPlanned += Math.max(m.plannedTotal * 0.1, m.plannedTotal - credited);
  }
  const remainingHours = remainingPlanned / efficiency;

  const lastEnd = activities.reduce<string | null>((d, a) => (!d || a.end_week > d ? a.end_week : d), null);
  const plannedEnd = lastEnd ? addDays(lastEnd, 6) : null;
  const done = activities.filter((a) => a.status === "done").length;

  let finishDate: string | null = null;
  if (activities.length && done === activities.length) {
    finishDate = mine.filter((l) => l.completed).reduce<string | null>((d, l) => (!d || l.date > d ? l.date : d), null) ?? asOf;
  } else if (speed > 0) {
    finishDate = addDays(asOf, Math.ceil((remainingHours / speed) * 7));
  }
  const slipDays = finishDate && plannedEnd ? diffDays(plannedEnd, finishDate) : null;
  const daysLeft = plannedEnd ? diffDays(asOf, plannedEnd) + 1 : 0;
  const neededSpeed = remainingHours > 0 && daysLeft > 0 ? remainingHours / (daysLeft / 7) : null;

  const weekly = Array.from({ length: 6 }, (_, i) => {
    const week = addWeeks(curWeek, i - 5);
    const end = addDays(week, 6);
    return { week, hours: mine.filter((l) => l.date >= week && l.date <= end).reduce((s, l) => s + l.hours, 0) };
  });

  return {
    speed,
    speedBasis,
    avgSpeed,
    efficiency,
    efficiencySample,
    remainingPlanned,
    remainingHours,
    finishDate,
    plannedEnd,
    slipDays,
    neededSpeed,
    weekly,
    done,
    total: activities.length,
  };
}
