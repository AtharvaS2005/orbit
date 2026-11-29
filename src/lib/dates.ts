/** Date helpers. All dates are local-time ISO strings `YYYY-MM-DD`; weeks start on Monday. */

export function toISO(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function parseISO(s: string): Date {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
}

export function today(): string {
  return toISO(new Date());
}

export function addDays(iso: string, n: number): string {
  const d = parseISO(iso);
  d.setDate(d.getDate() + n);
  return toISO(d);
}

export function weekStart(iso: string = today()): string {
  const d = parseISO(iso);
  const dow = (d.getDay() + 6) % 7; // Mon=0
  d.setDate(d.getDate() - dow);
  return toISO(d);
}

export function addWeeks(week: string, n: number): string {
  return addDays(week, n * 7);
}

/** Inclusive list of week starts from `a` to `b`. */
export function weeksBetween(a: string, b: string): string[] {
  const out: string[] = [];
  let w = weekStart(a);
  const end = weekStart(b);
  while (w <= end && out.length < 520) {
    out.push(w);
    w = addWeeks(w, 1);
  }
  return out;
}

export function diffDays(a: string, b: string): number {
  return Math.round((parseISO(b).getTime() - parseISO(a).getTime()) / 86_400_000);
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function fmtShort(iso: string): string {
  const d = parseISO(iso);
  return `${MONTHS[d.getMonth()]} ${d.getDate()}`;
}

/** Range covered by a week-based plan: first Monday through the last week's Sunday. */
export function fmtSpan(startWeek: string, endWeek: string): string {
  return `${fmtShort(startWeek)} → ${fmtShort(addDays(endWeek, 6))}`;
}

export function fmtWeek(week: string): string {
  return `Wk of ${fmtShort(week)}`;
}

/** ISO-8601 week number, used for compact labels like "W48". */
export function isoWeekNumber(iso: string): number {
  const d = parseISO(iso);
  d.setDate(d.getDate() + 3 - ((d.getDay() + 6) % 7));
  const jan4 = new Date(d.getFullYear(), 0, 4);
  return 1 + Math.round(((d.getTime() - jan4.getTime()) / 86_400_000 - 3 + ((jan4.getDay() + 6) % 7)) / 7);
}
