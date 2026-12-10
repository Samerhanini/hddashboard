import type { AgendaMarkRow, ApiRows } from '../types';
import { matrixAddTab, matrixValuesAppend, matrixValuesGet, matrixValuesUpdate, sheetsReady } from './googleSheets';

// Agenda choices made on the dashboard (Dec 8, 2026), stored in the "Agenda Topics"
// tab of the Project Roles Matrix sheet, never in Sanad's Master Sheet or Zoho:
//   kind 'sanad' - a Sanad item dragged onto a card (value = the card: a Zoho task list name since Dec 9, older rows hold a topic code)
//   kind 'star'  - a task starred as key for the meeting (value = '1')
// Columns (header-driven, case-insensitive): Project ID, Kind, Key, Value, Task, By, Updated.
// One row per project + kind + key; a blank Value means "taken off" (the row is reused).
// Reads are never cached, so a change shows on the next load.

const TAB = 'Agenda Topics';
const HEADER = ['Project ID', 'Kind', 'Key', 'Value', 'Task', 'By', 'Updated'];
const RANGE = `${TAB}!A1:G2000`;

function reader(values: unknown[][]) {
  const head = (values.length ? values[0] : HEADER).map((h) => String(h ?? '').trim().toLowerCase());
  const col = (name: string) => head.indexOf(name);
  const pick = (r: unknown[], name: string): string => {
    const i = col(name);
    return i >= 0 && r[i] != null ? String(r[i]).trim() : '';
  };
  return { col, pick };
}

/** Load the tab. A missing tab reads as empty (it is created on the first save). */
async function readTab(): Promise<unknown[][]> {
  try {
    return await matrixValuesGet(RANGE);
  } catch (err) {
    if (/unable to parse range|not found/i.test(String((err as Error)?.message || err))) return [];
    throw err;
  }
}

export async function loadAgendaMarks(projectId?: string): Promise<ApiRows<AgendaMarkRow>> {
  if (!sheetsReady()) return { rows: [], source: 'sample' as const };
  const values = await readTab();
  if (!values.length) return { rows: [], source: 'live' as const };
  const { pick } = reader(values);
  const rows: AgendaMarkRow[] = [];
  for (const row of values.slice(1)) {
    const r = Array.isArray(row) ? row : [];
    const kind = pick(r, 'kind').toLowerCase();
    const value = pick(r, 'value');
    const project_id = pick(r, 'project id');
    if ((kind !== 'sanad' && kind !== 'star') || !value || !project_id) continue;
    if (projectId && project_id !== projectId) continue;
    rows.push({ project_id, kind, key: pick(r, 'key'), value, task: pick(r, 'task'), by: pick(r, 'by'), updated: pick(r, 'updated') });
  }
  return { rows, source: 'live' as const };
}

/** Save one choice; value '' takes it off (clears the row's Value). */
export async function saveAgendaMark(m: { project_id: string; kind: 'sanad' | 'star'; key: string; value: string; task: string; by: string }): Promise<void> {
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
  const { col, pick } = reader(values);
  // Card names and task text are written as plain text (leading apostrophe), so Sheets never
  // turns a task list name into a date, number or formula.
  const txt = (v: string) => (v ? `'${v}` : v);
  const today = new Date().toISOString().slice(0, 10);
  for (const [n, row] of values.slice(1).entries()) {
    const r = Array.isArray(row) ? row : [];
    if (pick(r, 'project id') === m.project_id && pick(r, 'kind').toLowerCase() === m.kind && pick(r, 'key') === m.key) {
      const sheetRow = n + 2;
      const from = String.fromCharCode(65 + Math.max(0, col('value')));
      const to = String.fromCharCode(65 + Math.max(0, col('updated')));
      // Value, Task, By, Updated sit side by side in the standard header.
      await matrixValuesUpdate(`${TAB}!${from}${sheetRow}:${to}${sheetRow}`, [[txt(m.value), txt(m.task), m.by, today]]);
      return;
    }
  }
  if (!m.value) return;
  await matrixValuesAppend(`${TAB}!A1:G1`, [[m.project_id, m.kind, m.key, txt(m.value), txt(m.task), m.by, today]]);
}
