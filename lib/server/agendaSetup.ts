import { defaultSetupRows, type AgendaSetupRow } from '../agendaTopics';
import type { ApiRows } from '../types';
import { matrixAddTab, matrixValuesGet, matrixValuesUpdate, sheetsReady } from './googleSheets';

// The Agenda's topic cards per department (Aldeeri, Dec 9, 2026), set on the
// "Agenda Setup" tab of the Project Roles Matrix sheet so they can be changed
// without a code change. Columns: Dept | Topic | Title | Task list words | Task name
// words | Check order (see lib/agendaTopics.ts for how words match). Rows are in card order.
// The first read creates the tab, filled with the built-in topics and words.
// A department with no rows keeps the built-in topics.

const TAB = 'Agenda Setup';
const HEADER = ['Dept', 'Topic', 'Title', 'Task list words', 'Task name words', 'Check order'];
const RANGE = `${TAB}!A1:F500`;

async function readTab(): Promise<unknown[][] | null> {
  try {
    return await matrixValuesGet(RANGE);
  } catch (err) {
    if (/unable to parse range|not found/i.test(String((err as Error)?.message || err))) return null;
    throw err;
  }
}

/** Create the tab with today's built-in topics. */
async function seedTab(): Promise<unknown[][]> {
  await matrixAddTab(TAB).catch((err) => {
    if (!/already exists/i.test(String((err as Error)?.message || err))) throw err;
  });
  const rows = defaultSetupRows().map((r) => [r.dept, r.topic, r.title, r.list_words, r.task_words, r.check]);
  const values = [HEADER, ...rows];
  await matrixValuesUpdate(`${TAB}!A1:F${values.length}`, values);
  return values;
}

export async function loadAgendaSetup(): Promise<ApiRows<AgendaSetupRow>> {
  if (!sheetsReady()) return { rows: defaultSetupRows(), source: 'sample' as const };
  let values = await readTab();
  if (!values || !values.length) {
    // Seeding is a convenience: if it fails, the Agenda still shows the built-in topics.
    try { values = await seedTab(); } catch (err) {
      console.error('agenda setup seed failed', err);
      return { rows: defaultSetupRows(), source: 'live' as const };
    }
  }
  const head = values[0].map((h) => String(h ?? '').trim().toLowerCase());
  const col = (...names: string[]) => head.findIndex((h) => names.includes(h));
  const c = { dept: col('dept', 'department'), topic: col('topic', 'code'), title: col('title'), list: col('task list words', 'task lists'), name: col('task name words', 'task names'), check: col('check order', 'order') };
  const cell = (r: unknown[], i: number) => (i >= 0 && r[i] != null ? String(r[i]).trim() : '');
  const rows: AgendaSetupRow[] = [];
  for (const row of values.slice(1)) {
    const r = Array.isArray(row) ? row : [];
    const dept = cell(r, c.dept).toUpperCase();
    const topic = cell(r, c.topic).toUpperCase();
    if (!dept || !topic) continue;
    rows.push({ dept, topic, title: cell(r, c.title), list_words: cell(r, c.list), task_words: cell(r, c.name), check: cell(r, c.check) });
  }
  return { rows, source: 'live' as const };
}
