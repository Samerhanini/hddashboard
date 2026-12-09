import { defaultSetupRows, type AgendaSetupRow } from '../agendaTopics';
import type { ApiRows } from '../types';
import { sheetsReady, valuesBatchGet } from './googleSheets';

// The Agenda's topic cards per department (Aldeeri, Dec 9, 2026), set on the
// "Hanini Hub — Agenda Setup" Google Sheet (owned by Aldeeri; the service account
// is a viewer) so they can be changed without a code change. The first tab's
// columns: Dept | Topic | Title | Task list words | Task name words | Check order
// | Phase words (found by header name, so the order can change)
// (see lib/agendaTopics.ts for how words match). Rows are in card order.
// AGENDA_SETUP_SHEET_ID overrides the sheet. A department with no rows, or a sheet
// that can't be read, keeps the built-in topics.

const SHEET_ID = (process.env.AGENDA_SETUP_SHEET_ID || '1ovQlolRdSnLB18rppHJkClnghyY28FGT-n_RSJRnsek').trim();
const RANGE = 'A1:H500'; // no tab name: the first tab, whatever it is called

export async function loadAgendaSetup(): Promise<ApiRows<AgendaSetupRow>> {
  if (!sheetsReady()) return { rows: defaultSetupRows(), source: 'sample' as const };
  let values: unknown[][] = [];
  try {
    [values = []] = await valuesBatchGet(SHEET_ID, [RANGE]);
  } catch (err) {
    console.error('agenda setup read failed', err instanceof Error ? err.message : err);
    return { rows: defaultSetupRows(), source: 'live' as const };
  }
  if (!values.length) return { rows: defaultSetupRows(), source: 'live' as const };
  const head = values[0].map((h) => String(h ?? '').trim().toLowerCase());
  const col = (...names: string[]) => head.findIndex((h) => names.includes(h));
  const c = { dept: col('dept', 'department'), topic: col('topic', 'code'), title: col('title'), list: col('task list words', 'task lists'), name: col('task name words', 'task names'), check: col('check order', 'order'), phase: col('phase words', 'phases') };
  const cell = (r: unknown[], i: number) => (i >= 0 && r[i] != null ? String(r[i]).trim() : '');
  const rows: AgendaSetupRow[] = [];
  for (const row of values.slice(1)) {
    const r = Array.isArray(row) ? row : [];
    const dept = cell(r, c.dept).toUpperCase();
    const topic = cell(r, c.topic).toUpperCase();
    if (!dept || !topic) continue;
    rows.push({ dept, topic, title: cell(r, c.title), list_words: cell(r, c.list), task_words: cell(r, c.name), check: cell(r, c.check), phase_words: cell(r, c.phase) });
  }
  return { rows, source: 'live' as const };
}
