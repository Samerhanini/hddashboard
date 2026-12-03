import type { AccessRule, ApiRows } from '../types';
import { matrixValuesAppend, matrixValuesGet, matrixValuesUpdate, sheetsReady } from './googleSheets';

// Access rules for the Settings page, stored in the "Access" tab of the Project
// Roles Matrix sheet (the service account is an Editor on the sheet).
// Columns (header-driven, case-insensitive): Email, Name, Departments, Projects.
// One row per person. Departments is a comma-separated list of department codes
// (HD, HDO, UC, BS, BSO, HC, OP); Projects is a comma-separated list of project
// names as shown on the tiles. A person with no row sees everything (fail open);
// a row restricts them to the listed departments plus the listed projects.

const TAB = 'Access';
const HEADER = ['Email', 'Name', 'Departments', 'Projects'];

export async function loadAccessRules(): Promise<ApiRows<AccessRule>> {
  if (!sheetsReady()) throw new Error('GOOGLE_SERVICE_ACCOUNT_JSON is not set.');
  const values = await matrixValuesGet(`${TAB}!A1:D500`);
  if (!values.length) return { rows: [], source: 'live' as const };
  const head = values[0].map((h) => String(h ?? '').trim().toLowerCase());
  const col = (name: string) => head.indexOf(name);
  const pick = (r: unknown[], name: string): string => {
    const i = col(name);
    return i >= 0 && r[i] != null ? String(r[i]).trim() : '';
  };
  const rows: AccessRule[] = [];
  for (const [n, row] of values.slice(1).entries()) {
    const r = Array.isArray(row) ? row : [];
    const email = pick(r, 'email');
    if (!email) continue;
    rows.push({
      id: String(n + 2),
      email,
      name: pick(r, 'name'),
      departments: pick(r, 'departments'),
      projects: pick(r, 'projects'),
    });
  }
  return { rows, source: 'live' as const };
}

/** Save (upsert by email, case-insensitive) one person's access rule. */
export async function saveAccessRule(email: string, name: string, departments: string, projects: string): Promise<void> {
  if (!sheetsReady()) throw new Error('GOOGLE_SERVICE_ACCOUNT_JSON is not set.');
  const values = await matrixValuesGet(`${TAB}!A1:D500`);
  if (!values.length) {
    await matrixValuesUpdate(`${TAB}!A1:D1`, [HEADER]);
  }
  const head = (values.length ? values[0] : HEADER).map((h) => String(h ?? '').trim().toLowerCase());
  const col = (name: string) => head.indexOf(name);
  const pick = (r: unknown[], name: string): string => {
    const i = col(name);
    return i >= 0 && r[i] != null ? String(r[i]).trim() : '';
  };
  const want = email.trim().toLowerCase();
  for (const [n, row] of values.slice(1).entries()) {
    const r = Array.isArray(row) ? row : [];
    if (pick(r, 'email').toLowerCase() !== want) continue;
    const sheetRow = n + 2;
    await matrixValuesUpdate(`${TAB}!A${sheetRow}:D${sheetRow}`, [[email.trim(), name, departments, projects]]);
    return;
  }
  await matrixValuesAppend(`${TAB}!A1:D1`, [[email.trim(), name, departments, projects]]);
}
