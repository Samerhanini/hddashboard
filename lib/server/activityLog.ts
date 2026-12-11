import { matrixAddTab, matrixValuesAppend, matrixValuesGet, matrixValuesUpdate, sheetsReady } from './googleSheets';

// Settings → Activity (Dec 10, 2026, Mohammad): who changed access, features or
// agenda settings, and when. One row per change in the "Activity Log" tab of the
// Project Roles Matrix sheet: When (ISO time) | By | Area | Target | Change.
// Logging never blocks or fails a save: an error is only written to the server log.

const TAB = 'Activity Log';
const HEADER = ['When', 'By', 'Area', 'Target', 'Change'];

export type ActivityArea = 'Access' | 'Features' | 'Agenda' | 'Connections';
export interface ActivityRow { when: string; by: string; area: string; target: string; change: string }

async function readTab(range: string): Promise<unknown[][] | null> {
  try {
    return await matrixValuesGet(range);
  } catch (err) {
    if (/unable to parse range|not found/i.test(String((err as Error)?.message || err))) return null;
    throw err;
  }
}

/** Append one or more changes. Never throws. */
export async function logActivity(by: string, area: ActivityArea, entries: { target: string; change: string }[]): Promise<void> {
  const list = entries.filter((e) => e.change);
  if (!list.length || !sheetsReady()) return;
  try {
    const head = await readTab(`${TAB}!A1:E1`);
    if (!head || !head.length) {
      if (head === null) {
        await matrixAddTab(TAB).catch((err) => {
          if (!/already exists/i.test(String((err as Error)?.message || err))) throw err;
        });
      }
      await matrixValuesUpdate(`${TAB}!A1:E1`, [HEADER]);
    }
    const when = new Date().toISOString();
    await matrixValuesAppend(`${TAB}!A1:E1`, list.map((e) => [when, by, area, e.target.slice(0, 200), e.change.slice(0, 1000)]));
  } catch (err) {
    console.error('activity log write failed', err);
  }
}

/** The newest changes first (at most `limit`). */
export async function loadActivity(limit = 500): Promise<ActivityRow[]> {
  if (!sheetsReady()) return [];
  const values = (await readTab(`${TAB}!A1:E5000`)) || [];
  if (!values.length) return [];
  const head = values[0].map((h) => String(h ?? '').trim().toLowerCase());
  const at = (r: unknown[], name: string) => { const i = head.indexOf(name); return i >= 0 && r[i] != null ? String(r[i]).trim() : ''; };
  return values.slice(1)
    .map((row) => { const r = Array.isArray(row) ? row : []; return { when: at(r, 'when'), by: at(r, 'by'), area: at(r, 'area'), target: at(r, 'target'), change: at(r, 'change') }; })
    .filter((r) => r.when && r.change)
    .reverse()
    .slice(0, limit);
}
