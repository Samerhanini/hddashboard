import { createSign } from 'node:crypto';
import { hasEnv } from './env';

// Google Sheets API with a service account, using only Node's built-in crypto
// and fetch (no extra dependency). The JSON key lives in
// GOOGLE_SERVICE_ACCOUNT_JSON (see .env.example); the sheet must be shared
// with the service account's client_email. Nothing secret is ever logged.

const SHEETS_SCOPE = 'https://www.googleapis.com/auth/spreadsheets';
const SHEETS_API = 'https://sheets.googleapis.com/v4/spreadsheets';
const DEFAULT_SPREADSHEET_ID = '1h-64cziAfN6mlFV0nv_2m_DoNnB2BoUqiKVobIkWqQI';
/** Project Roles Matrix sheet (holds the "Project" tab with per-project overrides). */
const MATRIX_SPREADSHEET_ID = '1UYTc4oaOUQYIeLAADJpOSRqazCxQoCpqcCXIHG9rFsY';
/** HDFM master model (Sources & Uses on its Active tab). */
const HDFM_SPREADSHEET_ID = '1EwP49TOyXo1Ic5OfBhBWCVbSycX00ZP_Dg1lkd2lB5Y';
/** HG-Hub Compliance sheet (entity registrations + annual due dates, from Zoho CRM). */
const COMPLIANCE_SPREADSHEET_ID = '1UKTil4Jj-ixOfXcB_Ewjq9o8xNmNanwZV_y1UMHVj7I';
const DEFAULT_TOKEN_URI = 'https://oauth2.googleapis.com/token';

export const sheetsReady = () => hasEnv('GOOGLE_SERVICE_ACCOUNT_JSON');
export const rosterSpreadsheetId = () => (process.env.ROSTER_SPREADSHEET_ID || DEFAULT_SPREADSHEET_ID).trim();
export const rosterTab = () => (process.env.ROSTER_SHEET_TAB || 'Roster').trim();
export const matrixSpreadsheetId = () => (process.env.MATRIX_SPREADSHEET_ID || MATRIX_SPREADSHEET_ID).trim();
export const hdfmSpreadsheetId = () => (process.env.HDFM_SPREADSHEET_ID || HDFM_SPREADSHEET_ID).trim();
export const complianceSpreadsheetId = () => (process.env.COMPLIANCE_SPREADSHEET_ID || COMPLIANCE_SPREADSHEET_ID).trim();
export const matrixTab = () => (process.env.MATRIX_PROJECT_TAB || 'Project').trim();
export const matrixRolesTab = () => (process.env.MATRIX_ROLES_TAB || 'Roles x Projects').trim();
export const matrixAgendaTab = () => (process.env.MATRIX_AGENDA_TAB || 'Agenda').trim();
export const rosterTabId = () => {
  const n = parseInt(process.env.ROSTER_SHEET_TAB_ID || '401964840', 10);
  return isNaN(n) ? 401964840 : n;
};

interface ServiceAccountKey {
  client_email: string;
  private_key: string;
  token_uri?: string;
}

let keyCache: ServiceAccountKey | null = null;
function serviceAccountKey(): ServiceAccountKey {
  if (keyCache) return keyCache;
  let parsed: unknown;
  try {
    parsed = JSON.parse(process.env.GOOGLE_SERVICE_ACCOUNT_JSON || '');
  } catch {
    throw new Error('GOOGLE_SERVICE_ACCOUNT_JSON is not valid JSON.');
  }
  const k = parsed as Partial<ServiceAccountKey>;
  if (typeof k.client_email !== 'string' || !k.client_email || typeof k.private_key !== 'string' || !k.private_key) {
    throw new Error('GOOGLE_SERVICE_ACCOUNT_JSON is missing client_email or private_key.');
  }
  keyCache = { client_email: k.client_email, private_key: k.private_key, token_uri: k.token_uri };
  return keyCache;
}

const b64url = (v: Buffer | string): string =>
  Buffer.from(v).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/** Signed JWT for the service account (what google.auth.JWT does). Exported for tests. */
export function createServiceAccountJwt(key: ServiceAccountKey, nowMs = Date.now()): string {
  const iat = Math.floor(nowMs / 1000);
  const header = { alg: 'RS256', typ: 'JWT' };
  const claims = {
    iss: key.client_email,
    scope: SHEETS_SCOPE,
    aud: key.token_uri || DEFAULT_TOKEN_URI,
    exp: iat + 3600,
    iat,
  };
  const input = `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(claims))}`;
  const sig = createSign('RSA-SHA256').update(input).end().sign(key.private_key);
  return `${input}.${b64url(sig)}`;
}

let tokenCache: { token: string; exp: number } | null = null;
async function accessToken(): Promise<string> {
  if (tokenCache && Date.now() < tokenCache.exp - 60_000) return tokenCache.token;
  const key = serviceAccountKey();
  const tokenUri = key.token_uri || DEFAULT_TOKEN_URI;
  const res = await fetch(tokenUri, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: createServiceAccountJwt(key),
    }),
  });
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok || typeof body.access_token !== 'string') {
    throw new Error(`Google token exchange failed (${res.status}).`);
  }
  const ttl = typeof body.expires_in === 'number' ? body.expires_in : 3600;
  tokenCache = { token: body.access_token, exp: Date.now() + ttl * 1000 };
  return tokenCache.token;
}

async function sheetsFetchFor(spreadsheetId: string, path: string, init?: RequestInit): Promise<Record<string, unknown>> {
  const token = await accessToken();
  const res = await fetch(`${SHEETS_API}/${spreadsheetId}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...(init?.headers || {}) },
  });
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const msg = (body.error as { message?: string } | undefined)?.message || `Google Sheets request failed (${res.status}).`;
    throw new Error(msg);
  }
  return body;
}

async function sheetsFetch(path: string, init?: RequestInit): Promise<Record<string, unknown>> {
  return sheetsFetchFor(rosterSpreadsheetId(), path, init);
}

/** Values of a range as rows of cell strings (missing cells are ''). */
export async function sheetsValuesGet(range: string): Promise<unknown[][]> {
  const body = await sheetsFetch(`/values/${encodeURIComponent(range)}`);
  const values = body.values;
  if (!Array.isArray(values)) return [];
  return values.map((r) => (Array.isArray(r) ? r : []));
}

/** Values of a range in the Project Roles Matrix sheet (same service account). */
export async function matrixValuesGet(range: string): Promise<unknown[][]> {
  const body = await sheetsFetchFor(matrixSpreadsheetId(), `/values/${encodeURIComponent(range)}`);
  const values = body.values;
  if (!Array.isArray(values)) return [];
  return values.map((r) => (Array.isArray(r) ? r : []));
}

/** Values of a range in the HG-Hub Compliance sheet (same service account). */
export async function complianceValuesGet(range: string): Promise<unknown[][]> {
  const body = await sheetsFetchFor(complianceSpreadsheetId(), `/values/${encodeURIComponent(range)}`);
  const values = body.values;
  if (!Array.isArray(values)) return [];
  return values.map((r) => (Array.isArray(r) ? r : []));
}

/** Several ranges of any spreadsheet the service account can read, in one call (read-only). */
export async function valuesBatchGet(spreadsheetId: string, ranges: string[]): Promise<unknown[][][]> {
  const q = ranges.map((r) => `ranges=${encodeURIComponent(r)}`).join('&');
  const body = await sheetsFetchFor(spreadsheetId, `/values:batchGet?${q}`);
  const vr = Array.isArray(body.valueRanges) ? (body.valueRanges as { values?: unknown }[]) : [];
  return ranges.map((_, i) => {
    const values = vr[i]?.values;
    return Array.isArray(values) ? values.map((r) => (Array.isArray(r) ? r : [])) : [];
  });
}

/** Append rows to a range of any spreadsheet the service account can edit. */
export async function valuesAppendFor(spreadsheetId: string, range: string, values: unknown[][]): Promise<void> {
  await sheetsFetchFor(spreadsheetId, `/values/${encodeURIComponent(range)}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`, {
    method: 'POST',
    body: JSON.stringify({ range, majorDimension: 'ROWS', values }),
  });
}

/** Tab titles -> sheet ids of any spreadsheet the service account can read. */
export async function sheetIdsFor(spreadsheetId: string): Promise<Map<string, number>> {
  const body = await sheetsFetchFor(spreadsheetId, '?fields=sheets.properties(sheetId,title)');
  const sheets = Array.isArray(body.sheets) ? (body.sheets as { properties?: { sheetId?: number; title?: string } }[]) : [];
  return new Map(sheets.filter((x) => x.properties?.title && typeof x.properties.sheetId === 'number').map((x) => [x.properties!.title!, x.properties!.sheetId!]));
}

/** Delete whole rows (1-based sheet rows) from tabs of any spreadsheet the service account can edit, in one call. */
export async function deleteRowsFor(spreadsheetId: string, rows: { sheetId: number; row: number }[]): Promise<void> {
  if (!rows.length) return;
  // Bottom-up, so each deletion leaves the rows still to delete where they were.
  const sorted = [...rows].sort((a, b) => (a.sheetId - b.sheetId) || (b.row - a.row));
  await sheetsFetchFor(spreadsheetId, ':batchUpdate', {
    method: 'POST',
    body: JSON.stringify({
      requests: sorted.map((r) => ({ deleteDimension: { range: { sheetId: r.sheetId, dimension: 'ROWS', startIndex: r.row - 1, endIndex: r.row } } })),
    }),
  });
}

/** Write several ranges of any spreadsheet the service account can edit, in one call. */
export async function valuesBatchUpdateFor(spreadsheetId: string, data: { range: string; values: unknown[][] }[]): Promise<void> {
  if (!data.length) return;
  await sheetsFetchFor(spreadsheetId, `/values:batchUpdate`, {
    method: 'POST',
    body: JSON.stringify({ valueInputOption: 'USER_ENTERED', data: data.map((d) => ({ ...d, majorDimension: 'ROWS' })) }),
  });
}

/** Values of a range in the HDFM master model (same service account). */
export async function hdfmValuesGet(range: string): Promise<unknown[][]> {
  const body = await sheetsFetchFor(hdfmSpreadsheetId(), `/values/${encodeURIComponent(range)}`);
  const values = body.values;
  if (!Array.isArray(values)) return [];
  return values.map((r) => (Array.isArray(r) ? r : []));
}

/** Write values with USER_ENTERED, so a leading apostrophe from cellVal() stays a text marker. */
export async function sheetsValuesUpdate(range: string, values: unknown[][]): Promise<void> {
  await sheetsFetch(`/values/${encodeURIComponent(range)}?valueInputOption=USER_ENTERED`, {
    method: 'PUT',
    body: JSON.stringify({ range, majorDimension: 'ROWS', values }),
  });
}

export async function sheetsValuesAppend(range: string, values: unknown[][]): Promise<void> {
  await sheetsFetch(`/values/${encodeURIComponent(range)}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`, {
    method: 'POST',
    body: JSON.stringify({ range, majorDimension: 'ROWS', values }),
  });
}

/** Write values in the Project Roles Matrix sheet (same service account). */
export async function matrixValuesUpdate(range: string, values: unknown[][]): Promise<void> {
  await sheetsFetchFor(matrixSpreadsheetId(), `/values/${encodeURIComponent(range)}?valueInputOption=USER_ENTERED`, {
    method: 'PUT',
    body: JSON.stringify({ range, majorDimension: 'ROWS', values }),
  });
}

/** Append rows in the Project Roles Matrix sheet (same service account). */
export async function matrixValuesAppend(range: string, values: unknown[][]): Promise<void> {
  await sheetsFetchFor(matrixSpreadsheetId(), `/values/${encodeURIComponent(range)}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`, {
    method: 'POST',
    body: JSON.stringify({ range, majorDimension: 'ROWS', values }),
  });
}

/** Delete one sheet row (1-based, header is row 1) via deleteDimension. */
export async function sheetsDeleteRow(sheetRow: number): Promise<void> {
  await sheetsFetch(':batchUpdate', {
    method: 'POST',
    body: JSON.stringify({
      requests: [
        {
          deleteDimension: {
            range: { sheetId: rosterTabId(), dimension: 'ROWS', startIndex: sheetRow - 1, endIndex: sheetRow },
          },
        },
      ],
    }),
  });
}

/** Tab of the roster spreadsheet that keeps the scenario snapshots saved from the Proforma tab. */
export const proformaSnapshotTab = () => (process.env.PROFORMA_SNAPSHOT_TAB || 'Scenario Snapshots').trim();

/**
 * Write single cells of the HDFM master model as-is (RAW, so true/false stay booleans and a
 * checkbox stays a checkbox), all in one request. Used only to tick "Active in model".
 */
export async function hdfmCellsUpdateRaw(cells: { range: string; value: unknown }[]): Promise<void> {
  await sheetsFetchFor(hdfmSpreadsheetId(), '/values:batchUpdate', {
    method: 'POST',
    body: JSON.stringify({
      valueInputOption: 'RAW',
      data: cells.map((c) => ({ range: c.range, majorDimension: 'ROWS', values: [[c.value]] })),
    }),
  });
}

/** Write values as-is (RAW): nothing is parsed as a formula, number or date. */
export async function sheetsValuesUpdateRaw(range: string, values: unknown[][]): Promise<void> {
  await sheetsFetch(`/values/${encodeURIComponent(range)}?valueInputOption=RAW`, {
    method: 'PUT',
    body: JSON.stringify({ range, majorDimension: 'ROWS', values }),
  });
}

/** Add a tab to the roster spreadsheet. */
export async function sheetsAddTab(title: string): Promise<void> {
  await sheetsFetch(':batchUpdate', {
    method: 'POST',
    body: JSON.stringify({ requests: [{ addSheet: { properties: { title } } }] }),
  });
}

/** Add a tab to the Project Roles Matrix sheet. */
export async function matrixAddTab(title: string): Promise<void> {
  await sheetsFetchFor(matrixSpreadsheetId(), ':batchUpdate', {
    method: 'POST',
    body: JSON.stringify({ requests: [{ addSheet: { properties: { title } } }] }),
  });
}

/**
 * Values of an HDFM range as stored (UNFORMATTED_VALUE: numbers stay numbers, booleans stay
 * booleans, dates come as serial numbers), for copying cells without re-parsing them.
 */
export async function hdfmValuesGetRaw(range: string): Promise<unknown[][]> {
  const q = 'valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=SERIAL_NUMBER';
  const body = await sheetsFetchFor(hdfmSpreadsheetId(), `/values/${encodeURIComponent(range)}?${q}`);
  const values = body.values;
  if (!Array.isArray(values)) return [];
  return values.map((r) => (Array.isArray(r) ? r : []));
}

/** spreadsheets.get on the HDFM with grid data for `ranges`, limited to the `fields` mask. */
export async function hdfmGridGet(ranges: string[], fields: string): Promise<Record<string, unknown>> {
  const q = new URLSearchParams({ includeGridData: 'true', fields });
  ranges.forEach((r) => q.append('ranges', r));
  return sheetsFetchFor(hdfmSpreadsheetId(), `?${q}`);
}

/** Numeric id of an HDFM tab, or null when there is no tab with that title. */
export async function hdfmSheetId(title: string): Promise<number | null> {
  const body = await sheetsFetchFor(hdfmSpreadsheetId(), `?fields=${encodeURIComponent('sheets.properties(sheetId,title)')}`);
  const sheets = (body.sheets as { properties?: { sheetId?: number; title?: string } }[] | undefined) ?? [];
  const hit = sheets.find((s) => s.properties?.title === title);
  return typeof hit?.properties?.sheetId === 'number' ? hit.properties.sheetId : null;
}

/** One spreadsheets.batchUpdate on the HDFM. Google applies all requests or none. */
export async function hdfmBatchUpdate(requests: unknown[]): Promise<void> {
  await sheetsFetchFor(hdfmSpreadsheetId(), ':batchUpdate', { method: 'POST', body: JSON.stringify({ requests }) });
}
