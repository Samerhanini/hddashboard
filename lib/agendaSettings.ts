// Agenda settings (Dec 10, 2026, Mohammad: "add the agendas tab in settings").
// Set per Tier 1 department on Settings → Agenda, with an "ALL" row as the
// default for every department. Stored in the "Agenda Settings" tab of the
// Roles Matrix sheet (lib/server/agendaSettings.ts). A blank cell on a
// department row means "use the default row"; a blank default means the
// built-in value below.

export interface AgendaSettingsRow {
  /** 'ALL' or a Tier 1 code. */
  dept: string;
  /** Days ahead counted as "this week"; later tasks fold under Later. '' = default. */
  days: string;
  /** Unstarred tasks shown on a card before the fold (Dec 10: the board folds everything unstarred by default). '' = default. */
  per_card: string;
  /** 'yes' / 'no' / '' (default): the board opens with Starred only on. */
  starred_only: string;
  /** Comma-separated words: task lists whose name contains one are left off the board. */
  hide: string;
  /** Comma-separated words: task lists matching these lead the board, in this order. */
  first: string;
  by?: string;
  updated?: string;
}

export interface AgendaSettings { days: number; perCard: number; starredOnly: boolean; hide: string[]; first: string[] }

export const AGENDA_DEFAULTS: AgendaSettings = { days: 14, perCard: 0, starredOnly: false, hide: [], first: [] };

export const words = (s: string): string[] => String(s || '').split(',').map((w) => w.trim().toLowerCase()).filter(Boolean);

const num = (s: string, min: number, max: number): number | null => {
  const n = parseInt(String(s || '').trim(), 10);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : null;
};
const yesNo = (s: string): boolean | null => {
  const v = String(s || '').trim().toLowerCase();
  return v === 'yes' || v === 'true' || v === '1' ? true : v === 'no' || v === 'false' || v === '0' ? false : null;
};

/** The settings for one department: its row, else the ALL row, else the built-in defaults. */
export function agendaSettingsFor(rows: AgendaSettingsRow[], dept: string | null): AgendaSettings {
  const all = rows.find((r) => r.dept === 'ALL');
  const mine = dept ? rows.find((r) => r.dept === dept) : undefined;
  const pick = <T,>(f: (r: AgendaSettingsRow) => T | null, d: T): T => {
    const a = mine ? f(mine) : null;
    if (a !== null) return a;
    const b = all ? f(all) : null;
    return b !== null ? b : d;
  };
  return {
    days: pick((r) => num(r.days, 1, 90), AGENDA_DEFAULTS.days),
    perCard: pick((r) => num(r.per_card, 0, 20), AGENDA_DEFAULTS.perCard),
    starredOnly: pick((r) => yesNo(r.starred_only), AGENDA_DEFAULTS.starredOnly),
    hide: pick((r) => (r.hide.trim() ? words(r.hide) : null), AGENDA_DEFAULTS.hide),
    first: pick((r) => (r.first.trim() ? words(r.first) : null), AGENDA_DEFAULTS.first),
  };
}

/** Index of the first word the task list's name contains, or -1. */
export const listMatch = (name: string, ws: string[]): number => {
  const n = String(name || '').toLowerCase();
  return ws.findIndex((w) => n.includes(w));
};
