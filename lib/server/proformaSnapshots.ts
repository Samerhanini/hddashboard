import type { ProformaSnapshot } from '../types';
import { proformaSnapshotTab, sheetsAddTab, sheetsValuesGet, sheetsValuesUpdateRaw } from './googleSheets';

// Per-scenario snapshots of the HDFM results. The model computes Sources & Uses
// for its active scenario only, so every time the dashboard reads it, that
// scenario's results are saved to a tab of the roster spreadsheet (one row per
// model code + scenario name: Code | Project | Scenario | Saved at | JSON). The
// tab then shows any saved scenario with an "as of" date instead of nothing.
// Rows saved before scenario names were kept hold the summary in column C and no
// "summary" in their JSON; they read back with an empty name.
// Snapshots are best-effort: a failed read or write never breaks the tab.

const HEADER = ['Code', 'Project', 'Scenario', 'Saved at', 'Data (JSON, written by the dashboard)'];
/** Re-save unchanged numbers at most this often, so "as of" stays roughly current. */
const RESAVE_MS = 60 * 60 * 1000;
/** A Sheets cell holds at most 50,000 characters. */
const MAX_JSON = 49_000;

const tabRange = (a1: string) => `'${proformaSnapshotTab().replace(/'/g, "''")}'!${a1}`;

/** Row key: model code + scenario name ("" for an old save without a name). */
export const snapshotKey = (code: string, name: string) => `${code.trim().toUpperCase()}|${name.trim().toLowerCase()}`;

export interface StoredSnapshots {
  /** null when the tab doesn't exist yet. */
  rows: ProformaSnapshot[] | null;
  /** Sheet row of each snapshotKey, and the first free row. */
  rowOf: Record<string, number>;
  nextRow: number;
  /** True when the read failed for another reason: then nothing is written, so no row is overwritten blindly. */
  failed?: boolean;
}

function parseRow(r: unknown[]): ProformaSnapshot | null {
  const code = String(r[0] ?? '').trim().toUpperCase();
  if (!code) return null;
  try {
    const data = JSON.parse(String(r[4] ?? '')) as Partial<ProformaSnapshot> & { summary?: string };
    if (!Array.isArray(data.sections)) return null;
    const named = typeof data.summary === 'string';
    return {
      code,
      project: String(r[1] ?? ''),
      name: named ? String(r[2] ?? '') : '',
      scenario: named ? data.summary! : String(r[2] ?? ''),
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

/** Key a raw row the way parseRow will name it (old rows: no summary in the JSON → empty name). */
function rawKey(r: unknown[]): string {
  const code = String(r[0] ?? '').trim();
  if (!code) return '';
  let named = false;
  try { named = typeof (JSON.parse(String(r[4] ?? '')) as { summary?: unknown }).summary === 'string'; } catch { /* unparsable */ }
  return snapshotKey(code, named ? String(r[2] ?? '') : '');
}

export async function readSnapshots(): Promise<StoredSnapshots> {
  try {
    const values = await sheetsValuesGet(tabRange('A2:E500'));
    const rows: ProformaSnapshot[] = [];
    const rowOf: Record<string, number> = {};
    values.forEach((r, i) => {
      const key = rawKey(r);
      if (key && !(key in rowOf)) rowOf[key] = i + 2;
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
  JSON.stringify({ summary: s.scenario, sections: s.sections, metrics: s.metrics, building: s.building, timeline: s.timeline });

/** Save the active scenario's results unless the stored row already matches and is recent. */
export async function saveSnapshot(snap: ProformaSnapshot, stored: StoredSnapshots): Promise<void> {
  try {
    const json = payload(snap);
    if (stored.failed || !snap.name || json.length > MAX_JSON) return;
    const rows = stored.rows;
    if (rows === null) {
      await sheetsAddTab(proformaSnapshotTab()).catch((err) => {
        if (!/already exists/i.test(err instanceof Error ? err.message : '')) throw err;
      });
      await sheetsValuesUpdateRaw(tabRange('A1:E1'), [HEADER]);
    }
    const key = snapshotKey(snap.code, snap.name);
    const prev = (rows ?? []).find((r) => snapshotKey(r.code, r.name) === key) ?? null;
    const fresh = prev && Date.now() - Date.parse(prev.savedAt) < RESAVE_MS;
    if (prev && fresh && payload(prev) === json && prev.project === snap.project) return;
    const sheetRow = stored.rowOf[key] ?? stored.nextRow;
    await sheetsValuesUpdateRaw(tabRange(`A${sheetRow}:E${sheetRow}`), [[snap.code, snap.project, snap.name, snap.savedAt, json]]);
    // A later save in the same cached round must not reuse this row.
    if (!(key in stored.rowOf)) { stored.rowOf[key] = sheetRow; stored.nextRow = sheetRow + 1; }
  } catch (err) {
    console.error('proforma snapshot save failed', err);
  }
}
