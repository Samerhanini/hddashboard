import type { ApiRows, LegalDocDept, LegalDocRow } from '../types';
import { LEGAL_DOC_DEPTS } from '../types';
import { matrixValuesAppend, matrixValuesGet, matrixValuesUpdate, sheetsReady } from './googleSheets';

// Which departments each legal document shows in, stored in the "Legal Docs"
// tab of the Project Roles Matrix sheet (the service account is an Editor).
// Columns (header-driven): Document, HD, BS, UC, SK, VN, OP (the Tier 1 departments; OP added Dec 9, 2026). One row per document
// (nda, psa, jv, lease, dev). A cell is ON unless it explicitly says FALSE —
// blank reads as on, so the page fails open and a missing tab or row shows
// every document.
const TAB = 'Legal Docs';
const HEADER = ['Document', 'HD', 'BS', 'UC', 'SK', 'VN', 'OP'];
export const LEGAL_DOC_IDS = ['nda', 'psa', 'jv', 'lease', 'dev'];

const isOn = (v: unknown): boolean => {
  const s = String(v ?? '').trim().toLowerCase();
  return s !== 'false' && s !== '0' && s !== 'no' && s !== 'off';
};

const allOn = (): Record<LegalDocDept, boolean> =>
  Object.fromEntries(LEGAL_DOC_DEPTS.map((d) => [d, true])) as Record<LegalDocDept, boolean>;

export async function loadLegalDocs(): Promise<ApiRows<LegalDocRow>> {
  if (!sheetsReady()) throw new Error('GOOGLE_SERVICE_ACCOUNT_JSON is not set.');
  const values = await matrixValuesGet(`${TAB}!A1:G20`);
  const rows: LegalDocRow[] = LEGAL_DOC_IDS.map((doc) => ({ doc, departments: allOn() }));
  if (!values.length) return { rows, source: 'live' as const };
  const head = values[0].map((h) => String(h ?? '').trim().toLowerCase());
  const col = (name: string) => head.indexOf(name);
  for (const row of values.slice(1)) {
    const r = Array.isArray(row) ? row : [];
    const doc = String(r[col('document')] ?? '').trim().toLowerCase();
    const found = rows.find((x) => x.doc === doc);
    if (!found) continue;
    for (const d of LEGAL_DOC_DEPTS) {
      const i = col(d.toLowerCase());
      if (i >= 0 && r[i] != null && String(r[i]).trim() !== '') found.departments[d] = isOn(r[i]);
    }
  }
  return { rows, source: 'live' as const };
}

/** Save (upsert by document id) one document's departments. */
export async function saveLegalDoc(doc: string, departments: Record<LegalDocDept, boolean>): Promise<void> {
  if (!sheetsReady()) throw new Error('GOOGLE_SERVICE_ACCOUNT_JSON is not set.');
  const values = await matrixValuesGet(`${TAB}!A1:G20`);
  if (!values.length) await matrixValuesUpdate(`${TAB}!A1:G1`, [HEADER]);
  const head = (values.length ? values[0] : HEADER).map((h) => String(h ?? '').trim().toLowerCase());
  const col = (name: string) => head.indexOf(name);
  if (col('document') < 0 || HEADER.some((h) => col(h.toLowerCase()) < 0)) await matrixValuesUpdate(`${TAB}!A1:G1`, [HEADER]);
  const want = doc.trim().toLowerCase();
  const write: unknown[] = [doc.trim(), ...LEGAL_DOC_DEPTS.map((d) => (departments[d] ? 'TRUE' : 'FALSE'))];
  for (const [n, row] of values.slice(1).entries()) {
    const r = Array.isArray(row) ? row : [];
    if (String(r[col('document')] ?? '').trim().toLowerCase() !== want) continue;
    const sheetRow = n + 2;
    await matrixValuesUpdate(`${TAB}!A${sheetRow}:G${sheetRow}`, [write]);
    return;
  }
  await matrixValuesAppend(`${TAB}!A1:G1`, [write]);
}
