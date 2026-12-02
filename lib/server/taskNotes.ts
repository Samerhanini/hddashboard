import type { ApiRows, ManualTaskNote } from '../types';
import { matrixValuesAppend, matrixValuesGet, matrixValuesUpdate, sheetsReady } from './googleSheets';

// Manual task notes for the Agenda tab, stored in the "Task Notes" tab of the
// Project Roles Matrix sheet (the service account is an Editor on the sheet).
// Columns (header-driven, case-insensitive): Project ID, Task ID, Task, Note, Updated.
// One row per task; a blank Note means "no manual note" (the auto-match shows instead).
// Reads are never cached, so a save shows on the next load.

const TAB = 'Task Notes';
const HEADER = ['Project ID', 'Task ID', 'Task', 'Note', 'Updated'];

export async function loadTaskNotes(): Promise<ApiRows<ManualTaskNote>> {
  if (!sheetsReady()) throw new Error('GOOGLE_SERVICE_ACCOUNT_JSON is not set.');
  const values = await matrixValuesGet(`${TAB}!A1:E500`);
  if (!values.length) return { rows: [], source: 'live' as const };
  const head = values[0].map((h) => String(h ?? '').trim().toLowerCase());
  const col = (name: string) => head.indexOf(name);
  const pick = (r: unknown[], name: string): string => {
    const i = col(name);
    return i >= 0 && r[i] != null ? String(r[i]).trim() : '';
  };
  const rows: ManualTaskNote[] = [];
  for (const [n, row] of values.slice(1).entries()) {
    const r = Array.isArray(row) ? row : [];
    const task_id = pick(r, 'task id');
    const note = pick(r, 'note');
    if (!task_id || !note) continue;
    rows.push({
      id: String(n + 2),
      project_id: pick(r, 'project id'),
      task_id,
      task: pick(r, 'task'),
      note,
      updated: pick(r, 'updated'),
    });
  }
  return { rows, source: 'live' as const };
}

/** Save a manual note for one task (or clear it, when note is ''). */
export async function saveTaskNote(projectId: string, taskId: string, taskName: string, note: string): Promise<void> {
  if (!sheetsReady()) throw new Error('GOOGLE_SERVICE_ACCOUNT_JSON is not set.');
  const values = await matrixValuesGet(`${TAB}!A1:E500`);
  if (!values.length) {
    await matrixValuesUpdate(`${TAB}!A1:E1`, [HEADER]);
  }
  const head = (values.length ? values[0] : HEADER).map((h) => String(h ?? '').trim().toLowerCase());
  const col = (name: string) => head.indexOf(name);
  const pick = (r: unknown[], name: string): string => {
    const i = col(name);
    return i >= 0 && r[i] != null ? String(r[i]).trim() : '';
  };
  const today = new Date().toISOString().slice(0, 10);
  for (const [n, row] of values.slice(1).entries()) {
    const r = Array.isArray(row) ? row : [];
    const pid = pick(r, 'project id');
    const tid = pick(r, 'task id');
    if (tid === taskId && (!pid || pid === projectId)) {
      const sheetRow = n + 2;
      const noteCol = String.fromCharCode(65 + Math.max(0, col('note')));
      const updCol = String.fromCharCode(65 + Math.max(0, col('updated')));
      await matrixValuesUpdate(`${TAB}!${noteCol}${sheetRow}:${updCol}${sheetRow}`, [[note, today]]);
      return;
    }
  }
  if (!note) return;
  await matrixValuesAppend(`${TAB}!A1:E1`, [[projectId, taskId, taskName, note, today]]);
}
