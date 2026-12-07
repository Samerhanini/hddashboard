import type { ProformaSnapshot } from '../types';
import { legacyScenarioCode } from './proformaLegacyNames';
import { proformaSnapshotTab, sheetsAddTab, sheetsValuesGet, sheetsValuesUpdateRaw } from './googleSheets';

// Scenario snapshots saved with the Proforma tab's Save snapshot button. The HDFM
// model calculates one scenario at a time, so a snapshot keeps a scenario's results
// for viewing and comparing after the model moves on. They live in a tab of the
// roster spreadsheet, one row per project code + scenario name (saving again
// replaces that row):
//   Code | Scenario | Summary | Project | Saved at | Saved by | Data (JSON)
// Nothing here writes to the HDFM.

const HEADER = ['Code', 'Scenario', 'Summary', 'Project', 'Saved at', 'Saved by', 'Data (JSON, written by the dashboard)'];
/** A Sheets cell holds at most 50,000 characters. */
const MAX_JSON = 49_000;
const LAST_ROW = 500;

const tabRange = (a1: string) => `'${proformaSnapshotTab().replace(/'/g, "''")}'!${a1}`;

export const snapshotKey = (code: string, name: string) => `${code.trim().toUpperCase()}|${name.trim().toLowerCase()}`;

export class SnapshotError extends Error {}

interface Stored {
  /** null when the tab doesn't exist yet. */
  rows: ProformaSnapshot[] | null;
  /** Sheet row of each snapshot key, and the first free row. */
  rowOf: Record<string, number>;
  nextRow: number;
}

function parseRow(r: unknown[]): ProformaSnapshot | null {
  const code = String(r[0] ?? '').trim().toUpperCase();
  const name = String(r[1] ?? '').trim();
  if (!code || !name) return null;
  try {
    const data = JSON.parse(String(r[6] ?? '')) as Partial<ProformaSnapshot>;
    if (!Array.isArray(data.sections) || !data.sections.length) return null;
    return {
      code,
      name,
      scenario: String(r[2] ?? ''),
      project: String(r[3] ?? ''),
      savedAt: String(r[4] ?? ''),
      savedBy: String(r[5] ?? '') || undefined,
      sections: data.sections,
      metrics: data.metrics,
      building: data.building,
      timeline: data.timeline,
    };
  } catch {
    return null;
  }
}

async function readStored(): Promise<Stored> {
  try {
    const values = await sheetsValuesGet(tabRange(`A2:G${LAST_ROW}`));
    const rows: ProformaSnapshot[] = [];
    const rowOf: Record<string, number> = {};
    const renames: Promise<unknown>[] = [];
    const parsed = values.map((r) => parseRow(r));
    const taken = new Set(parsed.flatMap((s) => (s ? [snapshotKey(s.code, s.name)] : [])));
    parsed.forEach((snap, i) => {
      if (!snap) return;
      // Old scenario names (Base, Freddie…) become the model's codes, once, in the sheet too.
      const renamed = legacyScenarioCode(snap.code, snap.name);
      if (renamed && !taken.has(snapshotKey(snap.code, renamed))) {
        taken.add(snapshotKey(snap.code, renamed));
        snap.name = renamed;
        renames.push(
          sheetsValuesUpdateRaw(tabRange(`B${i + 2}`), [[renamed]]).catch((err) => console.error('snapshot rename failed', err)),
        );
      }
      const key = snapshotKey(snap.code, snap.name);
      if (key in rowOf) return; // first row wins, as on save
      rowOf[key] = i + 2;
      rows.push(snap);
    });
    await Promise.all(renames);
    return { rows, rowOf, nextRow: values.length + 2 };
  } catch (err) {
    // A missing tab answers "Unable to parse range": no snapshots yet.
    if (/unable to parse range/i.test(err instanceof Error ? err.message : '')) return { rows: null, rowOf: {}, nextRow: 2 };
    throw err;
  }
}

/** Every saved snapshot, newest first. A failed read is logged and shows none, so the tab still loads. */
export async function readSnapshots(): Promise<ProformaSnapshot[]> {
  try {
    const { rows } = await readStored();
    return (rows ?? []).sort((a, b) => b.savedAt.localeCompare(a.savedAt));
  } catch (err) {
    console.error('proforma snapshots read failed', err);
    return [];
  }
}

/** Save (or replace) the snapshot of one scenario. */
export async function saveSnapshot(snap: ProformaSnapshot): Promise<void> {
  const json = JSON.stringify({ sections: snap.sections, metrics: snap.metrics, building: snap.building, timeline: snap.timeline });
  if (json.length > MAX_JSON) throw new SnapshotError('These results are too large to save in one sheet cell.');
  const stored = await readStored();
  if (stored.rows === null) {
    await sheetsAddTab(proformaSnapshotTab()).catch((err) => {
      if (!/already exists/i.test(err instanceof Error ? err.message : '')) throw err;
    });
    await sheetsValuesUpdateRaw(tabRange('A1:G1'), [HEADER]);
  }
  const row = stored.rowOf[snapshotKey(snap.code, snap.name)] ?? stored.nextRow;
  if (row > LAST_ROW) throw new SnapshotError('The snapshot tab is full. Delete some snapshots first.');
  await sheetsValuesUpdateRaw(tabRange(`A${row}:G${row}`), [[snap.code, snap.name, snap.scenario, snap.project, snap.savedAt, snap.savedBy ?? '', json]]);
}

/** Clear one snapshot's row. `savedAt` must match, so a snapshot re-saved meanwhile isn't removed. */
export async function deleteSnapshot(code: string, name: string, savedAt: string): Promise<boolean> {
  const stored = await readStored();
  const key = snapshotKey(code, name);
  const snap = (stored.rows ?? []).find((s) => snapshotKey(s.code, s.name) === key);
  if (!snap || snap.savedAt !== savedAt) return false;
  const row = stored.rowOf[key];
  await sheetsValuesUpdateRaw(tabRange(`A${row}:G${row}`), [['', '', '', '', '', '', '']]);
  return true;
}
