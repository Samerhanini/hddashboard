// Timesheet periods (Dec 8, 2026): a week (Mon–Sun, one column per day) or a
// month (one column per Monday-start week, cut to the month). Dates are
// YYYY-MM-DD strings, worked out in UTC so time zones never shift a day.

/** week / month: one period (Resources). weeks / months: a range of 12 weeks or a calendar year, one column each (Timesheets). */
export type PeriodKind = 'week' | 'month' | 'all' | 'weeks' | 'months';
export interface PeriodColumn { key: string; label: string; from: string; to: string }
export interface Period { kind: PeriodKind; from: string; to: string; label: string; columns: PeriodColumn[] }

const DAY = 864e5;
const ymd = (t: number) => new Date(t).toISOString().slice(0, 10);
const parse = (s: string) => Date.parse(s + 'T00:00:00Z');
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const md = (s: string) => `${MON[Number(s.slice(5, 7)) - 1]} ${Number(s.slice(8, 10))}`;

/** Today in the browser's own calendar, as YYYY-MM-DD. */
export function todayYmd(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Monday on or before the date. */
function mondayOf(s: string): string {
  const t = parse(s);
  const wd = new Date(t).getUTCDay();
  return ymd(t - ((wd + 6) % 7) * DAY);
}

const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const WEEKS_SPAN = 12;

export function periodFor(kind: PeriodKind, anchor: string): Period {
  if (kind === 'weeks') {
    const last = mondayOf(anchor);
    const first = ymd(parse(last) - (WEEKS_SPAN - 1) * 7 * DAY);
    const columns = Array.from({ length: WEEKS_SPAN }, (_, i) => {
      const f = ymd(parse(first) + i * 7 * DAY);
      return { key: f, label: md(f), from: f, to: ymd(parse(f) + 6 * DAY) };
    });
    const to = columns[columns.length - 1].to;
    return { kind, from: first, to, label: `${md(first)} – ${md(to)}, ${to.slice(0, 4)}`, columns };
  }
  if (kind === 'months') {
    const y = Number(anchor.slice(0, 4));
    const columns = Array.from({ length: 12 }, (_, m) => {
      const f = ymd(Date.UTC(y, m, 1));
      return { key: f, label: MON[m], from: f, to: ymd(Date.UTC(y, m + 1, 0)) };
    });
    return { kind, from: `${y}-01-01`, to: `${y}-12-31`, label: String(y), columns };
  }
  if (kind === 'all') return { kind, from: '2000-01-01', to: '2100-12-31', label: 'All time', columns: [] };
  if (kind === 'week') {
    const start = mondayOf(anchor);
    const days = Array.from({ length: 7 }, (_, i) => ymd(parse(start) + i * DAY));
    const to = days[6];
    return {
      kind, from: start, to,
      label: `${md(start)} – ${md(to)}, ${to.slice(0, 4)}`,
      columns: days.map((d) => ({ key: d, label: `${WD[new Date(parse(d)).getUTCDay()]} ${Number(d.slice(8))}`, from: d, to: d })),
    };
  }
  const y = Number(anchor.slice(0, 4)), m = Number(anchor.slice(5, 7));
  const from = `${y}-${String(m).padStart(2, '0')}-01`;
  const to = ymd(Date.UTC(y, m, 0));
  const columns: PeriodColumn[] = [];
  let s = from;
  while (s <= to) {
    const sun = ymd(parse(mondayOf(s)) + 6 * DAY);
    const e = sun < to ? sun : to;
    columns.push({ key: s, label: s === e ? md(s) : `${md(s)}–${Number(e.slice(8))}`, from: s, to: e });
    s = ymd(parse(e) + DAY);
  }
  return { kind, from, to, label: `${MONTHS_LONG[m - 1]} ${y}`, columns };
}

/** The anchor one period before (-1) or after (+1). */
export function shiftAnchor(kind: PeriodKind, anchor: string, dir: -1 | 1): string {
  if (kind === 'week') return ymd(parse(anchor) + dir * 7 * DAY);
  if (kind === 'weeks') return ymd(parse(anchor) + dir * WEEKS_SPAN * 7 * DAY);
  if (kind === 'months') return `${Number(anchor.slice(0, 4)) + dir}-01-01`;
  if (kind === 'month') {
    const y = Number(anchor.slice(0, 4)), m = Number(anchor.slice(5, 7)) - 1 + dir;
    return ymd(Date.UTC(y, m, 1));
  }
  return anchor;
}

/** Index of the column a date falls in, or -1. */
export function columnOf(p: Period, date: string): number {
  return p.columns.findIndex((c) => date >= c.from && date <= c.to);
}
