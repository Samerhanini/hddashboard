import type { AgendaSettingsRow } from '../agendaSettings';
import type { ApiRows } from '../types';
import { matrixAddTab, matrixValuesAppend, matrixValuesGet, matrixValuesUpdate, sheetsReady } from './googleSheets';

// Settings → Agenda (Dec 10, 2026, Mohammad): one row per Tier 1 department in the
// "Agenda Topic Map" tab of the Project Roles Matrix sheet: its topics (one per line)
// and which Zoho task list goes to which topic ("Task list → Topic", one per line).
// Header-driven. Never written to Zoho. Reads are cached by the browser for a minute.
// (The older "Agenda Settings" tab, with look-ahead days etc., is no longer read.)

const TAB = 'Agenda Topic Map';
const HEADER = ['Dept', 'Topics', 'Connections', 'By', 'Updated'];
const RANGE = `${TAB}!A1:E50`;
const COLS: (keyof AgendaSettingsRow)[] = ['dept', 'topics', 'links', 'by', 'updated'];
/** A leading apostrophe keeps Sheets from reading a name as a number, date or formula. */
const text = (s: string) => (s ? `'${s}` : '');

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
    await matrixValuesUpdate(`${TAB}!A1:E1`, [HEADER]);
    values = [HEADER];
  }
  const line = [r.dept, text(r.topics), text(r.links), r.by || '', new Date().toISOString().slice(0, 10)];
  const head = values[0].map((h) => String(h ?? '').trim().toLowerCase());
  const deptCol = Math.max(0, head.indexOf('dept'));
  for (const [n, row] of values.slice(1).entries()) {
    const cell = Array.isArray(row) && row[deptCol] != null ? String(row[deptCol]).trim().toUpperCase() : '';
    if (cell === r.dept) {
      await matrixValuesUpdate(`${TAB}!A${n + 2}:E${n + 2}`, [line]);
      return;
    }
  }
  await matrixValuesAppend(`${TAB}!A1:E1`, [line]);
}
