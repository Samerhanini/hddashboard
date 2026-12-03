import type { ProformaSnapshot } from '../types';
import { proformaSnapshotTab, sheetsAddTab, sheetsValuesGet, sheetsValuesUpdateRaw } from './googleSheets';

// Per-project snapshots of the HDFM results. The model computes Sources & Uses
// for its active project only, so every time the dashboard reads it, the active
// project's results are saved to a tab of the roster spreadsheet (one row per
// model code: Code | Project | Scenario | Saved at | JSON). Other projects then
// show their last saved numbers with an "as of" date instead of nothing.
// Snapshots are best-effort: a failed read or write never breaks the tab.

const HEADER = ['Code', 'Project', 'Scenario', 'Saved at', 'Data (JSON, written by the dashboard)'];
/** Re-save unchanged numbers at most this often, so "as of" stays roughly current. */
const RESAVE_MS = 60 * 60 * 1000;
/** A Sheets cell holds at most 50,000 characters. */
const MAX_JSON = 49_000;

const tabRange = (a1: string) => `'${proformaSnapshotTab().replace(/'/g, "''")}'!${a1}`;

export interface StoredSnapshots {
  /** null when the tab doesn't exist yet. */
  rows: ProformaSnapshot[] | null;
  /** Sheet row of each code's snapshot, and the first free row. */
  rowOf: Record<string, number>;
  nextRow: number;
  /** True when the read failed for another reason: then nothing is written, so no row is overwritten blindly. */
  failed?: boolean;
}

function parseRow(r: unknown[]): ProformaSnapshot | null {
  const code = String(r[0] ?? '').trim().toUpperCase();
  if (!code) return null;
  try {
    const data = JSON.parse(String(r[4] ?? '')) as Partial<ProformaSnapshot>;
    if (!Array.isArray(data.sections)) return null;
    return {
      code,
      project: String(r[1] ?? ''),
      scenario: String(r[2] ?? ''),
      savedAt: String(r[3] ?? ''),
      sections: data.sections,
      metrics: data.metrics,
      building: data.building,
      timeline: data.timeline,
    };
  } catch {
    return null;
  }
}

export async function readSnapshots(): Promise<StoredSnapshots> {
  try {
    const values = await sheetsValuesGet(tabRange('A2:E200'));
    const rows: ProformaSnapshot[] = [];
    const rowOf: Record<string, number> = {};
    values.forEach((r, i) => {
      const code = String(r[0] ?? '').trim().toUpperCase();
      if (code && !(code in rowOf)) rowOf[code] = i + 2;
      const snap = parseRow(r);
      if (snap) rows.push(snap);
    });
    return { rows, rowOf, nextRow: values.length + 2 };
  } catch (err) {
    // A missing tab answers "Unable to parse range"; anything else is logged and skips this round's save.
    if (/unable to parse range/i.test(err instanceof Error ? err.message : '')) return { rows: null, rowOf: {}, nextRow: 2 };
    console.error('proforma snapshots read failed', err);
    return { rows: [], rowOf: {}, nextRow: 2, failed: true };
  }
}

const payload = (s: ProformaSnapshot) =>
  JSON.stringify({ sections: s.sections, metrics: s.metrics, building: s.building, timeline: s.timeline });

/** Save the active project's results unless the stored row already matches and is recent. */
export async function saveSnapshot(snap: ProformaSnapshot, stored: StoredSnapshots): Promise<void> {
  try {
    const json = payload(snap);
    if (stored.failed || json.length > MAX_JSON) return;
    const rows = stored.rows;
    if (rows === null) {
      await sheetsAddTab(proformaSnapshotTab()).catch((err) => {
        if (!/already exists/i.test(err instanceof Error ? err.message : '')) throw err;
      });
      await sheetsValuesUpdateRaw(tabRange('A1:E1'), [HEADER]);
    }
    const prev = (rows ?? []).find((r) => r.code === snap.code) ?? null;
    const fresh = prev && Date.now() - Date.parse(prev.savedAt) < RESAVE_MS;
    if (prev && fresh && payload(prev) === json && prev.scenario === snap.scenario && prev.project === snap.project) return;
    const sheetRow = stored.rowOf[snap.code] ?? stored.nextRow;
    await sheetsValuesUpdateRaw(tabRange(`A${sheetRow}:E${sheetRow}`), [[snap.code, snap.project, snap.scenario, snap.savedAt, json]]);
  } catch (err) {
    console.error('proforma snapshot save failed', err);
  }
}
