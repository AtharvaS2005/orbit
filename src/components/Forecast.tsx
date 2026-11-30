import { fmtShort } from "../lib/dates";
import { finishText, fmtHours, type ProjectForecast } from "../lib/metrics";

const SPEED_BASIS: Record<ProjectForecast["speedBasis"], string> = {
  recent: "over your last 3 weeks of logs",
  "all-time": "average since your first log",
  none: "log some work to measure it",
};

/** Speed × efficiency → predicted finish date, from the user's own work logs. */
export function ForecastPanel({ f, color }: { f: ProjectForecast; color: string }) {
  const allDone = f.total > 0 && f.done === f.total;
  const late = f.slipDays !== null && f.slipDays > 0;
  const peak = Math.max(1, ...f.weekly.map((w) => w.hours));
  return (
    <div className="panel forecast" style={{ ["--pc" as string]: color }}>
      <div className="panel-head">
        <h3>Forecast</h3>
        <div className="right faint">based on your work logs</div>
      </div>
      <div className="fc-grid">
        <div className="fc-cell">
          <div className="label">Speed</div>
          <div className="fc-value mono">
            {fmtHours(f.speed)}
            <small>/week</small>
          </div>
          <div className="sub">{SPEED_BASIS[f.speedBasis]}</div>
          <div className="fc-spark" aria-label="Hours logged in each of the last 6 weeks">
            {f.weekly.map((w) => (
              <span key={w.week} title={`Week of ${fmtShort(w.week)}: ${fmtHours(w.hours)}`} style={{ height: `${Math.max(4, (w.hours / peak) * 100)}%` }} />
            ))}
          </div>
        </div>
        <div className="fc-cell">
          <div className="label">Efficiency</div>
          <div className="fc-value mono" style={{ color: f.efficiencySample ? (f.efficiency >= 1 ? "var(--ok)" : "var(--warn)") : undefined }}>
            {f.efficiency.toFixed(2)}×
          </div>
          <div className="sub">
            {f.efficiencySample
              ? `finished ${f.efficiencySample} ${f.efficiencySample === 1 ? "activity" : "activities"} in ${Math.round(100 / f.efficiency)}% of the planned time`
              : "assumed 1× until you finish an activity"}
          </div>
        </div>
        <div className="fc-cell">
          <div className="label">Work left</div>
          <div className="fc-value mono">{allDone ? "0h" : `~${fmtHours(f.remainingHours)}`}</div>
          <div className="sub">
            {f.done} of {f.total} activities done
          </div>
        </div>
        <div className={`fc-cell fc-finish${late ? " is-late" : f.finishDate ? " is-ok" : ""}`}>
          <div className="label">{allDone ? "Finished" : "Predicted finish"}</div>
          <div className="fc-value mono">{f.finishDate ? fmtShort(f.finishDate) : "—"}</div>
          <div className="sub">
            {f.finishDate && f.plannedEnd
              ? `${f.slipDays === 0 ? "exactly on" : finishText(f.slipDays)} · plan ends ${fmtShort(f.plannedEnd)}`
              : "needs logged hours"}
          </div>
        </div>
      </div>
      {!allDone && f.neededSpeed !== null && f.plannedEnd && (
        <div className={`fc-note${f.speed + 0.05 < f.neededSpeed ? " is-late" : ""}`}>
          To finish by <b>{fmtShort(f.plannedEnd)}</b> you need about <b className="mono">{fmtHours(f.neededSpeed)}/week</b>; you're
          doing <b className="mono">{fmtHours(f.speed)}/week</b>.
        </div>
      )}
    </div>
  );
}
