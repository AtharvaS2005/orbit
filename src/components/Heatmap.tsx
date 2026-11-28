import type { Contribution } from "../db/types";
import { addDays, fmtShort, parseISO, today, weekStart } from "../lib/dates";

const CELL = 12;
const GAP = 3;
const LEVELS = ["var(--heat-0)", "var(--heat-1)", "var(--heat-2)", "var(--heat-3)", "var(--heat-4)"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** 53-week contribution calendar (Mon-first rows). */
export function Heatmap({ days, overlay }: { days: Contribution[]; overlay?: Map<string, number> }) {
  const counts = new Map(days.map((d) => [d.date, d.count]));
  const max = Math.max(1, ...days.map((d) => d.count));
  const end = today();
  const start = weekStart(addDays(end, -364));
  const cols: string[][] = [];
  for (let w = start; w <= end; w = addDays(w, 7)) {
    cols.push(Array.from({ length: 7 }, (_, i) => addDays(w, i)));
  }
  const level = (n: number) => (n <= 0 ? 0 : Math.min(4, Math.ceil((n / max) * 4)));
  const width = cols.length * (CELL + GAP) + 28;
  const height = 7 * (CELL + GAP) + 18;

  return (
    <div style={{ overflowX: "auto" }}>
      <svg width={width} height={height} role="img" aria-label="Contribution calendar">
        {cols.map((col, ci) => {
          const first = parseISO(col[0]);
          const showMonth = first.getDate() <= 7;
          return (
            <g key={ci} transform={`translate(${28 + ci * (CELL + GAP)}, 0)`}>
              {showMonth && (
                <text x={0} y={10} fontSize={11} fill="var(--text-faint)">
                  {MONTHS[first.getMonth()]}
                </text>
              )}
              {col.map((d, ri) => {
                if (d > end) return null;
                const n = counts.get(d) ?? 0;
                const logged = overlay?.get(d) ?? 0;
                return (
                  <rect
                    key={d}
                    x={0}
                    y={16 + ri * (CELL + GAP)}
                    width={CELL}
                    height={CELL}
                    rx={2}
                    fill={LEVELS[level(n)]}
                    stroke={logged > 0 ? "var(--accent)" : "none"}
                    strokeWidth={logged > 0 ? 1.2 : 0}
                  >
                    <title>{`${fmtShort(d)}: ${n} contribution${n === 1 ? "" : "s"}${logged ? ` · ${logged}h logged` : ""}`}</title>
                  </rect>
                );
              })}
            </g>
          );
        })}
        {["Mon", "", "Wed", "", "Fri", "", ""].map((l, i) => (
          <text key={i} x={0} y={16 + i * (CELL + GAP) + 10} fontSize={11} fill="var(--text-faint)">
            {l}
          </text>
        ))}
      </svg>
      <div style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 12.5 }} className="faint">
        Less
        {LEVELS.map((c) => (
          <span key={c} style={{ width: 10, height: 10, borderRadius: 2, background: c, display: "inline-block" }} />
        ))}
        More
        {overlay && (
          <>
            <span style={{ width: 10, height: 10, borderRadius: 2, border: "1.2px solid var(--accent)", display: "inline-block", marginLeft: 12 }} />
            day with hours logged in Orbit
          </>
        )}
      </div>
    </div>
  );
}
