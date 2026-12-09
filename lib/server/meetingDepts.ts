import type { ApiRows, MeetingDeptRow } from '../types';
import { matrixAddTab, matrixValuesAppend, matrixValuesGet, matrixValuesUpdate, sheetsReady } from './googleSheets';

// Department tags on calendar meetings (Dec 9, 2026, Aldeeri): the tick boxes on each
// meeting of the Tier 3 Meetings page. A meeting can belong to several departments;
// only the Tier 1 codes are allowed (HD, BS, UC, SK, VN, OP). Joint HD + BS work is
// tagged HD and BS. Stored in the "Meeting Departments" tab of the Project Roles
// Matrix sheet, so Sanad can read them. One row per Google event id (the same id for
// every guest inside the Workspace; recurring instances carry their own id), plus
// the event's iCal UID, title and start to match by when ids differ.
// Columns: Event ID, iCal UID, Departments ("HD, BS"), Title, Start, By, Updated.
// Unticking everything blanks Departments (the row is reused).

const TAB = 'Meeting Departments';
const HEADER = ['Event ID', 'iCal UID', 'Departments', 'Title', 'Start', 'By', 'Updated'];
const RANGE = `${TAB}!A1:G5000`;
export const MEETING_DEPTS = ['HD', 'BS', 'UC', 'SK', 'VN', 'OP'] as const;

function reader(values: unknown[][]) {
  const head = (values.length ? values[0] : HEADER).map((h) => String(h ?? '').trim().toLowerCase());
  const col = (name: string) => head.indexOf(name);
  const pick = (r: unknown[], name: string): string => {
    const i = col(name);
    return i >= 0 && r[i] != null ? String(r[i]).trim() : '';
  };
  return { col, pick };
}

async function readTab(): Promise<unknown[][]> {
  try {
    return await matrixValuesGet(RANGE);
  } catch (err) {
    if (/unable to parse range|not found/i.test(String((err as Error)?.message || err))) return [];
    throw err;
  }
}

const cleanDepts = (v: string): string[] => {
  const set = new Set(v.split(/[,\s+]+/).map((x) => x.trim().toUpperCase()).filter(Boolean));
  return MEETING_DEPTS.filter((d) => set.has(d));
};

export async function loadMeetingDepts(): Promise<ApiRows<MeetingDeptRow>> {
  if (!sheetsReady()) return { rows: [], source: 'sample' as const };
  const values = await readTab();
  if (!values.length) return { rows: [], source: 'live' as const };
  const { pick } = reader(values);
  const rows: MeetingDeptRow[] = [];
  for (const row of values.slice(1)) {
    const r = Array.isArray(row) ? row : [];
    const id = pick(r, 'event id');
    if (!id) continue;
    rows.push({ id, ical: pick(r, 'ical uid'), depts: cleanDepts(pick(r, 'departments')), title: pick(r, 'title'), start: pick(r, 'start'), by: pick(r, 'by'), updated: pick(r, 'updated') });
  }
  return { rows, source: 'live' as const };
}

/** Save one meeting's departments (the whole set; [] = none). */
export async function saveMeetingDepts(m: { id: string; ical: string; depts: string[]; title: string; start: string; by: string }): Promise<void> {
  if (!sheetsReady()) throw new Error('GOOGLE_SERVICE_ACCOUNT_JSON is not set.');
  let values = await readTab();
  if (!values.length) {
    // First save: the tab doesn't exist yet, and writing to a missing tab fails
    // (that was the "Google Sheets didn't answer" error, Dec 9, 2026). Make it first.
    await matrixAddTab(TAB).catch((err) => {
      if (!/already exists/i.test(String((err as Error)?.message || err))) throw err;
    });
    await matrixValuesUpdate(`${TAB}!A1:G1`, [HEADER]);
    values = [HEADER];
  }
  const { pick } = reader(values);
  const now = new Date().toISOString().slice(0, 16).replace('T', ' ');
  const line = [m.id, m.ical, cleanDepts(m.depts.join(',')).join(', '), m.title, m.start, m.by, now];
  for (const [n, row] of values.slice(1).entries()) {
    const r = Array.isArray(row) ? row : [];
    if (pick(r, 'event id') === m.id) {
      await matrixValuesUpdate(`${TAB}!A${n + 2}:G${n + 2}`, [line]);
      return;
    }
  }
  await matrixValuesAppend(`${TAB}!A1:G1`, [line]);
}
