import type { AgendaSettingsRow } from '../agendaSettings';
import type { ApiRows } from '../types';
import { matrixAddTab, matrixValuesAppend, matrixValuesGet, matrixValuesUpdate, sheetsReady } from './googleSheets';

// Settings → Agenda (Dec 10, 2026): one row per department ('ALL' = the default)
// in the "Agenda Settings" tab of the Project Roles Matrix sheet. Header-driven.
// Never written to Zoho. Reads are cached by the browser for a minute at most.

const TAB = 'Agenda Settings';
const HEADER = ['Dept', 'Look ahead days', 'Tasks per card', 'Starred only', 'Hidden task lists', 'Task lists first', 'By', 'Updated'];
const RANGE = `${TAB}!A1:H50`;
const COLS: (keyof AgendaSettingsRow)[] = ['dept', 'days', 'per_card', 'starred_only', 'hide', 'first', 'by', 'updated'];

async function readTab(): Promise<unknown[][]> {
  try {
    return await matrixValuesGet(RANGE);
  } catch (err) {
    if (/unable to parse range|not found/i.test(String((err as Error)?.message || err))) return [];
    throw err;
  }
}

function rowsOf(values: unknown[][]): AgendaSettingsRow[] {
  if (!values.length) return [];
  const head = values[0].map((h) => String(h ?? '').trim().toLowerCase());
  const idx = COLS.map((_, i) => head.indexOf(HEADER[i].toLowerCase()));
  return values.slice(1).map((row) => {
    const r = Array.isArray(row) ? row : [];
    const o = Object.fromEntries(COLS.map((c, i) => [c, idx[i] >= 0 && r[idx[i]] != null ? String(r[idx[i]]).trim() : ''])) as unknown as AgendaSettingsRow;
    o.dept = o.dept.toUpperCase();
    return o;
  }).filter((r) => r.dept);
}

export async function loadAgendaSettings(): Promise<ApiRows<AgendaSettingsRow>> {
  if (!sheetsReady()) return { rows: [], source: 'sample' as const };
  return { rows: rowsOf(await readTab()), source: 'live' as const };
}

/** Write one department's row (creating the tab on the first save). */
export async function saveAgendaSettings(r: AgendaSettingsRow): Promise<void> {
  if (!sheetsReady()) throw new Error('GOOGLE_SERVICE_ACCOUNT_JSON is not set.');
  let values = await readTab();
  if (!values.length) {
    await matrixAddTab(TAB).catch((err) => {
      if (!/already exists/i.test(String((err as Error)?.message || err))) throw err;
    });
    await matrixValuesUpdate(`${TAB}!A1:H1`, [HEADER]);
    values = [HEADER];
  }
  const line = [r.dept, r.days, r.per_card, r.starred_only, r.hide, r.first, r.by || '', new Date().toISOString().slice(0, 10)];
  const head = values[0].map((h) => String(h ?? '').trim().toLowerCase());
  const deptCol = Math.max(0, head.indexOf('dept'));
  for (const [n, row] of values.slice(1).entries()) {
    const cell = Array.isArray(row) && row[deptCol] != null ? String(row[deptCol]).trim().toUpperCase() : '';
    if (cell === r.dept) {
      await matrixValuesUpdate(`${TAB}!A${n + 2}:H${n + 2}`, [line]);
      return;
    }
  }
  await matrixValuesAppend(`${TAB}!A1:H1`, [line]);
}
