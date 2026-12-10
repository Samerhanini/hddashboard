import type { ApiRows, SavedLegalDocRow } from '../types';
import { ADMIN_EMAIL } from '../types';
import { googleAccessToken, googleReady } from './googleAuth';
import { matrixAddTab, matrixValuesGet, matrixValuesUpdate, sheetsReady } from './googleSheets';
import { loadProjects } from './zohoProjects';
import { tagFields, updateFields, type DocField } from './legalFields';
import { fitDocToPage } from './legalLayout';

// Saved legal documents (Dec 6, 2026): an NDA or LOI filled in on the Legal
// page is saved to Google Drive as BOTH a Google Doc and a PDF, and indexed in
// the "Legal" tab of the Project Roles Matrix sheet. The project
// and property Legal views read that tab.
//
// The files live in the "Hanini Hub" shared drive (Dec 6, 2026), in the
// "Hanini Hub — Legal Documents" folder there — NOT in the service
// account's own Drive: a service account has no storage quota, so creating
// files there fails ("Service Accounts do not have storage quota"), and
// the Docs API can't create documents for a subject-less service account
// at all. The service account is a Content Manager on the shared drive,
// so the files get the drive's quota. The folder — and each file, belt
// and braces — is shared with Samer as a writer, or the links would 403
// for him. Every Drive call carries supportsAllDrives, or shared-drive
// items 404. Nothing here touches Zoho.

const DRIVE_API = 'https://www.googleapis.com/drive/v3';
const DOCS_API = 'https://docs.googleapis.com/v1/documents';
const UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3/files';
const SCOPES = ['https://www.googleapis.com/auth/drive', 'https://www.googleapis.com/auth/documents'];
/** Shared drive "Hanini Hub" (id 0AF6ecmHJBvIoUk9PVA) — the folder below lives there. Env override, same pattern as the sheet ids. */
const LEGAL_DOCS_FOLDER_ID = '1ip49YKJ4FYamnvnucWDW0DYeI2nHf5EV';
const legalDocsFolderId = () => (process.env.LEGAL_DOCS_FOLDER_ID || LEGAL_DOCS_FOLDER_ID).trim();
/**
 * HD project folders (Dec 8, 2026): a document filed under an HD/HDO Zoho
 * project goes into a "Legal" subfolder of that project's own folder, so the
 * shared drive's members can edit it at once. The project folders sit at the
 * top of these shared drives, named by the Zoho code root ("HD744BRO-Main"
 * → folder "HD744BRO"; HDO folders may carry a suffix, "HD611BRO-Camden").
 * HD-Projects is searched first. UC/BS/SK projects, properties, and any
 * project whose folder isn't found (or that the service account can't
 * reach) keep using the central Legal Documents folder above.
 * The service account must be a Contributor (or above) on these drives.
 */
const HD_PROJECT_DRIVES: { id: string; name: string }[] = [
  { id: '0ANcWsulMkBR7Uk9PVA', name: 'HD-Projects' },
  { id: '0ALDwmkbPsfMKUk9PVA', name: 'HD-Opportunities' },
];
const PROJECT_LEGAL_SUBFOLDER = 'Legal';
const FOLDER_MIME = 'application/vnd.google-apps.folder';
const TAB = 'Legal';
const HEADER = ['Date', 'Project', 'Property', 'Document', 'Parties', 'Doc URL', 'PDF URL', 'Doc ID', 'PDF ID', 'Saved by', 'Fields'];
const RANGE = `${TAB}!A1:K500`;

export type LegalDocKind = 'nda' | 'psa' | 'jv' | 'lease' | 'dev';
export const LEGAL_DOC_KINDS: LegalDocKind[] = ['nda', 'psa', 'jv', 'lease', 'dev'];
export const LEGAL_DOC_TITLES: Record<LegalDocKind, string> = {
  nda: 'NDA',
  psa: 'Purchase LOI',
  jv: 'JV LOI',
  lease: 'Lease LOI',
  dev: 'Development LOI',
};

export interface SaveLegalDocInput {
  kind: LegalDocKind;
  /** LOI "Project Name" field, or the NDA "Property / project" field. */
  projectName: string;
  /** LOI "Property address" field ('' for the NDA). */
  property: string;
  /** The document's plain text, as the form already renders it. */
  plainText: string;
  /** Every party's company (or contact name), joined with '; '. */
  parties: string;
  /**
   * The letter preview as HTML with its letterhead, logo and formatting
   * (components/views/docHtml.ts). When present, Drive converts it into the
   * Google Doc so the saved file looks like the preview; otherwise the plain
   * text is used.
   */
  html?: string;
  /** The form's values, so each can be tagged in the Doc and edited later (lib/server/legalFields.ts). */
  fields?: DocField[];
}

export interface SaveLegalDocResult {
  row: SavedLegalDocRow;
  /** True when the Drive files were created but the sheet row didn't land. */
  sheetWarning: boolean;
  /** Where the files landed, e.g. "HD-Projects / HD744BRO / Legal" or "Hanini Hub — Legal Documents". */
  savedIn: string;
  /** Link to that folder. */
  folderUrl: string;
}

async function driveFetch(path: string, token: string, init?: RequestInit): Promise<Record<string, unknown>> {
  const res = await fetch(`${DRIVE_API}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...(init?.headers || {}) },
  });
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const msg = (body.error as { message?: string } | undefined)?.message || `Google Drive request failed (${res.status}).`;
    throw new Error(msg);
  }
  return body;
}

async function docsFetch(path: string, token: string, init?: RequestInit): Promise<Record<string, unknown>> {
  const res = await fetch(`${DOCS_API}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...(init?.headers || {}) },
  });
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const msg = (body.error as { message?: string } | undefined)?.message || `Google Docs request failed (${res.status}).`;
    throw new Error(msg);
  }
  return body;
}

/** The "Hanini Hub — Legal Documents" folder in the "Hanini Hub" shared drive. Fixed id (created Dec 6, 2026); verified once per warm function, then cached. */
let folderIdCache: string | null = null;
async function ensureFolder(token: string): Promise<string> {
  if (folderIdCache) return folderIdCache;
  const folderId = legalDocsFolderId();
  const found = await driveFetch(`/files/${encodeURIComponent(folderId)}?fields=id,mimeType&supportsAllDrives=true`, token);
  if (found.mimeType !== 'application/vnd.google-apps.folder') throw new Error('The Legal Documents folder id is not a folder in Drive.');
  folderIdCache = folderId;
  return folderIdCache;
}

/** The Zoho code root of an HD project name ("HD744BRO-Main" → "HD744BRO"), or null for non-HD names. */
export function hdCodeRoot(projectName: string): string | null {
  const root = projectName.trim().split(/[-\s]/)[0].toUpperCase();
  return /^HD[A-Z0-9]{2,}$/.test(root) ? root : null;
}

/** Top-level folders of one shared drive, cached per warm function. */
const driveFoldersCache = new Map<string, { id: string; name: string }[]>();
async function topFolders(token: string, driveId: string): Promise<{ id: string; name: string }[]> {
  const hit = driveFoldersCache.get(driveId);
  if (hit) return hit;
  const out: { id: string; name: string }[] = [];
  let pageToken = '';
  for (let i = 0; i < 20; i++) {
    const q = `'${driveId}' in parents and mimeType = '${FOLDER_MIME}' and trashed = false`;
    const params = new URLSearchParams({
      q, corpora: 'drive', driveId, includeItemsFromAllDrives: 'true', supportsAllDrives: 'true',
      fields: 'nextPageToken,files(id,name)', pageSize: '1000',
    });
    if (pageToken) params.set('pageToken', pageToken);
    const body = await driveFetch(`/files?${params}`, token);
    for (const f of (body.files as { id?: string; name?: string }[] | undefined) || []) {
      if (f.id && f.name) out.push({ id: f.id, name: f.name });
    }
    pageToken = typeof body.nextPageToken === 'string' ? body.nextPageToken : '';
    if (!pageToken) break;
  }
  driveFoldersCache.set(driveId, out);
  return out;
}

/** Find (or create) the Legal subfolder inside a project folder. */
async function ensureLegalSubfolder(token: string, driveId: string, parentId: string): Promise<string> {
  const q = `'${parentId}' in parents and name = '${PROJECT_LEGAL_SUBFOLDER}' and mimeType = '${FOLDER_MIME}' and trashed = false`;
  const params = new URLSearchParams({
    q, corpora: 'drive', driveId, includeItemsFromAllDrives: 'true', supportsAllDrives: 'true', fields: 'files(id)',
  });
  const found = await driveFetch(`/files?${params}`, token);
  const existing = ((found.files as { id?: string }[] | undefined) || [])[0]?.id;
  if (existing) return existing;
  const created = await driveFetch('/files?supportsAllDrives=true', token, {
    method: 'POST',
    body: JSON.stringify({ name: PROJECT_LEGAL_SUBFOLDER, mimeType: FOLDER_MIME, parents: [parentId] }),
  });
  if (typeof created.id !== 'string' || !created.id) throw new Error('Google Drive didn’t return a folder id.');
  return created.id;
}

/**
 * The project's own Legal folder for an HD/HDO project, or null when there is
 * none to use (not HD, no matching folder, or the drive isn't reachable).
 * Never throws: any failure falls back to the central folder.
 */
async function projectLegalFolder(token: string, projectName: string): Promise<{ id: string; label: string } | null> {
  const code = hdCodeRoot(projectName);
  if (!code) return null;
  for (const drive of HD_PROJECT_DRIVES) {
    try {
      const folders = await topFolders(token, drive.id);
      const match = folders.find((f) => f.name.trim().toUpperCase() === code)
        || folders.find((f) => f.name.trim().toUpperCase().startsWith(`${code}-`));
      if (!match) continue;
      const legalId = await ensureLegalSubfolder(token, drive.id, match.id);
      return { id: legalId, label: `${drive.name} / ${match.name.trim()} / ${PROJECT_LEGAL_SUBFOLDER}` };
    } catch (err) {
      console.warn(`legal-saved: ${drive.name} not usable for ${code}, trying the next`, err instanceof Error ? err.message : err);
    }
  }
  return null;
}

/** Share one file with Samer as a writer. Best effort — a failure is logged, never fatal. */
async function shareWithSamer(token: string, fileId: string): Promise<void> {
  try {
    await driveFetch(`/files/${encodeURIComponent(fileId)}/permissions?supportsAllDrives=true`, token, {
      method: 'POST',
      body: JSON.stringify({ type: 'user', role: 'writer', emailAddress: ADMIN_EMAIL, sendNotificationEmail: false }),
    });
  } catch (err) {
    console.warn(`legal-saved: could not share Drive file ${fileId} with ${ADMIN_EMAIL}`, err instanceof Error ? err.message : err);
  }
}

/** Share the folder with Samer once (checked first, so re-saves don't stack duplicate permissions). */
async function ensureFolderShared(token: string, folderId: string): Promise<void> {
  try {
    const perms = await driveFetch(`/files/${encodeURIComponent(folderId)}/permissions?fields=permissions(emailAddress,role)&supportsAllDrives=true`, token);
    const list = (perms.permissions as { emailAddress?: string; role?: string }[] | undefined) || [];
    if (list.some((p) => (p.emailAddress || '').toLowerCase() === ADMIN_EMAIL && p.role === 'writer')) return;
    await driveFetch(`/files/${encodeURIComponent(folderId)}/permissions?supportsAllDrives=true`, token, {
      method: 'POST',
      body: JSON.stringify({ type: 'user', role: 'writer', emailAddress: ADMIN_EMAIL, sendNotificationEmail: false }),
    });
  } catch (err) {
    console.warn('legal-saved: could not share the Legal Documents folder', err instanceof Error ? err.message : err);
  }
}

/** Create the Google Doc with the document's plain text, in the folder. */
async function createGoogleDoc(token: string, folderId: string, title: string, plainText: string): Promise<string> {
  // Created through the Drive API, not the Docs API: documents.create fails
  // for a service account with no delegated subject ("The caller does not
  // have permission" — a service account has no My Drive for the Docs API
  // to create into), while Drive files.create works in a shared drive the
  // account manages. The doc lands directly in the folder, so no move step
  // is needed. Text still goes in through the Docs API, which works fine
  // on a document the service account owns.
  const created = await driveFetch('/files?supportsAllDrives=true', token, {
    method: 'POST',
    body: JSON.stringify({ name: title, mimeType: 'application/vnd.google-apps.document', parents: [folderId] }),
  });
  const docId = created.id;
  if (typeof docId !== 'string' || !docId) throw new Error('Google Drive didn’t return a document id.');
  if (plainText) {
    await docsFetch(`/${encodeURIComponent(docId)}:batchUpdate`, token, {
      method: 'POST',
      body: JSON.stringify({ requests: [{ insertText: { location: { index: 1 }, text: plainText } }] }),
    });
  }
  return docId;
}

/**
 * Create the Google Doc by uploading the plain text and letting Drive convert
 * it. Used with the signed-in person's own token, which carries the Drive
 * scope only (no Docs API scope), so the Docs batchUpdate path isn't open.
 */
async function createGoogleDocByUpload(token: string, folderId: string, title: string, content: string, contentType: 'text/plain' | 'text/html' = 'text/plain'): Promise<string> {
  const boundary = 'hanini-legal-doc';
  const meta = JSON.stringify({ name: title, mimeType: 'application/vnd.google-apps.document', parents: [folderId] });
  const body = Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${boundary}\r\nContent-Type: ${contentType}; charset=UTF-8\r\n\r\n`),
    Buffer.from(content || ' ', 'utf8'),
    Buffer.from(`\r\n--${boundary}--`),
  ]);
  const up = await fetch(`${UPLOAD_API}?uploadType=multipart&supportsAllDrives=true`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': `multipart/related; boundary=${boundary}` },
    body,
  });
  const res = (await up.json().catch(() => ({}))) as Record<string, unknown>;
  if (!up.ok || typeof res.id !== 'string' || !res.id) {
    const msg = (res.error as { message?: string } | undefined)?.message || `Google Doc upload failed (${up.status}).`;
    throw new Error(msg);
  }
  return res.id;
}

/** Page size, margins and table widths as in the preview (lib/server/legalLayout.ts). Best effort: the save stands without it. */
async function fitLayout(token: string, docId: string, html: string): Promise<void> {
  try {
    await fitDocToPage(token, docId, html);
  } catch (err) {
    console.warn('legal-saved: could not lay the Doc out like the preview', err instanceof Error ? err.message : err);
  }
}

/** Export the doc as a PDF and upload the bytes into the same folder. */
async function uploadPdf(token: string, folderId: string, docId: string, baseName: string): Promise<string> {
  const res = await fetch(`${DRIVE_API}/files/${encodeURIComponent(docId)}/export?mimeType=application/pdf&supportsAllDrives=true`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw new Error(`Google Drive couldn’t export the PDF (${res.status}).`);
  const pdfBytes = Buffer.from(await res.arrayBuffer());
  const boundary = 'hanini-legal-pdf';
  const meta = JSON.stringify({ name: `${baseName}.pdf`, mimeType: 'application/pdf', parents: [folderId] });
  const head = Buffer.from(
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${boundary}\r\nContent-Type: application/pdf\r\n\r\n`,
  );
  const tail = Buffer.from(`\r\n--${boundary}--`);
  const up = await fetch(`${UPLOAD_API}?uploadType=multipart&supportsAllDrives=true`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': `multipart/related; boundary=${boundary}` },
    body: Buffer.concat([head, pdfBytes, tail]),
  });
  const body = (await up.json().catch(() => ({}))) as Record<string, unknown>;
  if (!up.ok || typeof body.id !== 'string' || !body.id) {
    const msg = (body.error as { message?: string } | undefined)?.message || `PDF upload failed (${up.status}).`;
    throw new Error(msg);
  }
  return body.id;
}

/** The Zoho project name as Zoho spells it, or null when there is no exact match. */
async function matchProjectName(raw: string): Promise<string | null> {
  const want = raw.trim().toLowerCase();
  if (!want) return null;
  try {
    const { rows, source } = await loadProjects();
    if (source !== 'live') return null;
    const hit = rows.find((p) => p.name.trim().toLowerCase() === want);
    return hit ? hit.name : null;
  } catch (err) {
    console.warn('legal-saved: project match failed, filing under the raw name', err instanceof Error ? err.message : err);
    return null;
  }
}

/** The Fields cell: JSON [{key,label,value}], '' or junk → []. */
function parseFields(raw: string): DocField[] {
  if (!raw) return [];
  try {
    const a = JSON.parse(raw);
    return Array.isArray(a)
      ? a.filter((f) => f && typeof f.key === 'string' && typeof f.value === 'string').map((f) => ({ key: f.key, label: String(f.label || f.key), value: f.value }))
      : [];
  } catch { return []; }
}

/** Make sure the "Legal" tab exists with its header; creates both on first use. */
async function ensureSheet(): Promise<void> {
  let values: unknown[][];
  try {
    values = await matrixValuesGet(RANGE);
  } catch (err) {
    if (err instanceof Error && /Unable to parse range/i.test(err.message)) {
      await matrixAddTab(TAB);
      await matrixValuesUpdate(`${TAB}!A1:K1`, [HEADER]);
      return;
    }
    throw err;
  }
  // The Fields column (K) came later (Dec 8, 2026): add its header to an older tab.
  if (!values.length || String(values[0]?.[10] ?? '').trim().toLowerCase() !== 'fields') {
    await matrixValuesUpdate(`${TAB}!A1:K1`, [HEADER]);
  }
}

/**
 * A Legal row whose cells start a few columns to the right (Dec 9, 2026):
 * Sheets' append found its "table" at column C after rows above had been
 * cleared by Delete, so five saves landed in C:M instead of A:K and the
 * lists could not read them. Returns the row moved back to start at column
 * A, or null when the row is fine. A shifted row has empty A and B and its
 * date (yyyy-mm-dd) a few cells in, followed by the project or property.
 */
function unshiftRow(r: unknown[]): unknown[] | null {
  const cell = (i: number) => String(r[i] ?? '').trim();
  if (cell(0) || cell(1)) return null;
  for (let k = 2; k <= 6 && k < r.length; k++) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(cell(k))) return r.slice(k);
    if (cell(k)) return null;
  }
  return null;
}

/** Is this Drive file in the trash (or gone)? Errors count as "no" so a row is never cleared by mistake. */
async function isTrashed(token: string, fileId: string): Promise<boolean> {
  if (!fileId) return false;
  try {
    const f = await driveFetch(`/files/${encodeURIComponent(fileId)}?fields=trashed&supportsAllDrives=true`, token);
    return f.trashed === true;
  } catch {
    return false;
  }
}

/**
 * Move shifted rows back to columns A:K (see unshiftRow). A shifted row whose
 * Google Doc is already in Drive's trash was deleted while it was shifted, so
 * it is cleared instead. Cheap when nothing is shifted: one sheet read.
 */
/** Doc ids seen alive recently (not trashed), so the list doesn't ask Drive on every load. */
const aliveCache = new Map<string, number>();
const ALIVE_TTL_MS = 10 * 60 * 1000;

/**
 * Clear Legal rows whose Google Doc is in Drive's trash (Dec 10, 2026), so a
 * document deleted in Drive (or trashed while its row was shifted) leaves the
 * lists by itself. Each Doc is checked with the viewer's own Drive access first
 * (files people save into project folders are often invisible to the service
 * account), then the service account. Only a definite "trashed" clears a row;
 * no access or an error keeps it. The row is re-read and its Doc id compared
 * before clearing, so a stale list can't clear the wrong row. Returns the ids
 * of the rows cleared.
 */
export async function pruneTrashedRows(rows: SavedLegalDocRow[], userToken?: string): Promise<Set<string>> {
  const cleared = new Set<string>();
  const now = Date.now();
  const todo = rows.filter((r) => r.id && r.docId && !((aliveCache.get(r.docId) ?? 0) > now - ALIVE_TTL_MS));
  if (!todo.length) return cleared;
  let saToken: string | null = null;
  const trashedState = async (docId: string): Promise<boolean | null> => {
    for (const who of ['user', 'sa'] as const) {
      try {
        const token = who === 'user' ? userToken : (saToken ??= await googleAccessToken(SCOPES));
        if (!token) continue;
        const f = await driveFetch(`/files/${encodeURIComponent(docId)}?fields=trashed&supportsAllDrives=true`, token);
        return f.trashed === true;
      } catch { /* no access with this token: try the next */ }
    }
    return null;
  };
  const results = await Promise.all(todo.map(async (r) => ({ r, trashed: await trashedState(r.docId) })));
  for (const { r, trashed } of results) {
    if (trashed === false) aliveCache.set(r.docId, now);
    if (trashed !== true) continue;
    const n = Number(r.id);
    if (!Number.isInteger(n) || n < 2 || n > 500) continue;
    try {
      const values = await matrixValuesGet(`${TAB}!A${n}:K${n}`);
      if (String(values[0]?.[7] ?? '').trim() !== r.docId) continue;
      await matrixValuesUpdate(`${TAB}!A${n}:K${n}`, [Array(11).fill('')]);
      cleared.add(r.id);
    } catch (err) {
      console.warn(`legal-saved: could not clear trashed row ${n}`, err instanceof Error ? err.message : err);
    }
  }
  return cleared;
}

export async function repairShiftedRows(): Promise<number> {
  let values: unknown[][];
  try {
    // Wider than A:K so a shifted row is read whole.
    values = await matrixValuesGet(`${TAB}!A1:Q500`);
  } catch (err) {
    if (err instanceof Error && /Unable to parse range/i.test(err.message)) return 0;
    throw err;
  }
  const fixes: { n: number; row: unknown[]; shift: number }[] = [];
  for (const [i, row] of values.entries()) {
    if (i === 0) continue;
    const raw = Array.isArray(row) ? row : [];
    const fixed = unshiftRow(raw);
    if (fixed) fixes.push({ n: i + 1, row: fixed, shift: raw.length - fixed.length });
  }
  if (!fixes.length) return 0;
  const token = await googleAccessToken(SCOPES);
  for (const { n, row, shift } of fixes) {
    // A to K plus the cells the shift pushed past column K, which are blanked.
    const width = 11 + shift;
    const cells = Array.from({ length: width }, (_, j) => (j < 11 ? String(row[j] ?? '') : ''));
    if (await isTrashed(token, String(row[7] ?? '').trim())) cells.fill('');
    const last = String.fromCharCode(64 + width);
    await matrixValuesUpdate(`${TAB}!A${n}:${last}${n}`, [cells]);
  }
  return fixes.length;
}

export async function loadSavedLegalDocs(): Promise<ApiRows<SavedLegalDocRow>> {
  if (!sheetsReady()) throw new Error('GOOGLE_SERVICE_ACCOUNT_JSON is not set.');
  let values: unknown[][];
  try {
    values = await matrixValuesGet(RANGE);
  } catch (err) {
    // The tab doesn't exist yet — nothing has ever been saved.
    if (err instanceof Error && /Unable to parse range/i.test(err.message)) return { rows: [], source: 'live' as const };
    throw err;
  }
  if (!values.length) return { rows: [], source: 'live' as const };
  const head = values[0].map((h) => String(h ?? '').trim().toLowerCase());
  const col = (name: string) => head.indexOf(name);
  const pick = (r: unknown[], name: string): string => {
    const i = col(name);
    return i >= 0 && r[i] != null ? String(r[i]).trim() : '';
  };
  const rows: SavedLegalDocRow[] = [];
  for (const [n, row] of values.slice(1).entries()) {
    const raw = Array.isArray(row) ? row : [];
    const r = unshiftRow(raw) ?? raw;
    const docUrl = pick(r, 'doc url');
    const pdfUrl = pick(r, 'pdf url');
    if (!docUrl && !pdfUrl) continue;
    rows.push({
      id: String(n + 2),
      date: pick(r, 'date'),
      project: pick(r, 'project'),
      property: pick(r, 'property'),
      document: pick(r, 'document'),
      parties: pick(r, 'parties') || pick(r, 'counterparty'),
      docUrl,
      pdfUrl,
      docId: pick(r, 'doc id'),
      pdfId: pick(r, 'pdf id'),
      savedBy: pick(r, 'saved by'),
      fields: parseFields(pick(r, 'fields')),
    });
  }
  return { rows, source: 'live' as const };
}

/** Save one filled-in legal document to Drive (Doc + PDF) and index it in the sheet. */
/**
 * Save with the signed-in person's own Google access (Dec 8, 2026): when their
 * sign-in granted the Drive scope, the files are created as them in the HD
 * project's Legal folder, using the shared-drive access they already have.
 * Returns null (caller falls back) when there is no folder they can reach.
 */
async function saveAsUser(userToken: string, project: string, baseName: string, plainText: string, html?: string): Promise<{ docId: string; pdfId: string; folderId: string; savedIn: string; token: string } | null> {
  const own = await projectLegalFolder(userToken, project);
  if (!own) return null;
  const docId = html
    ? await createGoogleDocByUpload(userToken, own.id, baseName, html, 'text/html')
    : await createGoogleDocByUpload(userToken, own.id, baseName, plainText);
  if (html) await fitLayout(userToken, docId, html);
  const pdfId = await uploadPdf(userToken, own.id, docId, baseName);
  return { docId, pdfId, folderId: own.id, savedIn: own.label, token: userToken };
}

export async function saveLegalDoc(input: SaveLegalDocInput, savedBy: string, userToken?: string): Promise<SaveLegalDocResult> {
  if (!googleReady()) throw new Error('GOOGLE_SERVICE_ACCOUNT_JSON is not set.');
  if (!sheetsReady()) throw new Error('GOOGLE_SERVICE_ACCOUNT_JSON is not set.');
  const title = LEGAL_DOC_TITLES[input.kind];
  const projectRaw = input.projectName.trim();
  const propertyRaw = input.property.trim();
  const matched = projectRaw ? await matchProjectName(projectRaw) : null;
  // NDA: the one "Property / project" field files under the project when it
  // matches a Zoho project name, otherwise under the property. LOIs keep both
  // fields as filed (project falls back to the raw string when unmatched).
  let project = '';
  let property = propertyRaw;
  if (input.kind === 'nda') {
    if (matched) project = matched;
    else if (projectRaw) property = projectRaw;
  } else {
    project = matched ?? projectRaw;
  }
  if (!project && !property) throw new Error('Fill in Project Name or Property address first — the save needs somewhere to file it.');
  const date = new Date().toISOString().slice(0, 10);
  const filing = project || property;
  const baseName = [filing, title, input.parties.trim(), date].filter(Boolean).join(' — ');

  // 1. HD/HDO projects, as the signed-in person (their own shared-drive access).
  let saved: { docId: string; pdfId: string; folderId: string; savedIn: string; token: string } | null = null;
  if (project && userToken && hdCodeRoot(project)) {
    try {
      saved = await saveAsUser(userToken, project, baseName, input.plainText, input.html);
    } catch (err) {
      console.warn('legal-saved: save as the signed-in user failed, using the service account', err instanceof Error ? err.message : err);
      saved = null;
    }
  }
  if (!saved) {
    const token = await googleAccessToken(SCOPES);
    // 2. HD/HDO projects via the service account (needs it on the drive).
    // 3. Everything else: the central folder, shared with Samer.
    const own = project ? await projectLegalFolder(token, project) : null;
    let folderId: string;
    let savedIn: string;
    if (own) {
      folderId = own.id;
      savedIn = own.label;
    } else {
      folderId = await ensureFolder(token);
      savedIn = 'Hanini Hub — Legal Documents';
      await ensureFolderShared(token, folderId);
    }
    const docId = input.html
      ? await createGoogleDocByUpload(token, folderId, baseName, input.html, 'text/html')
      : await createGoogleDoc(token, folderId, baseName, input.plainText);
    if (input.html) await fitLayout(token, docId, input.html);
    const pdfId = await uploadPdf(token, folderId, docId, baseName);
    if (!own) {
      // Belt and braces on top of the folder share, so the returned links open for Samer.
      await shareWithSamer(token, docId);
      await shareWithSamer(token, pdfId);
    }
    saved = { docId, pdfId, folderId, savedIn, token };
  }
  const { docId, pdfId, folderId, savedIn } = saved;
  // Connected fields: tag each value in the Doc. Best effort; the save stands without it.
  let fields: DocField[] = [];
  if (input.fields?.length) {
    try {
      fields = await tagFields(saved.token, docId, input.fields);
    } catch (err) {
      console.warn('legal-saved: could not tag fields in the Doc', err instanceof Error ? err.message : err);
    }
  }
  const row: SavedLegalDocRow = {
    id: '',
    date,
    project,
    property,
    document: title,
    parties: input.parties.trim(),
    docUrl: `https://docs.google.com/document/d/${docId}/edit`,
    pdfUrl: `https://drive.google.com/file/d/${pdfId}/view`,
    docId,
    pdfId,
    savedBy,
    fields,
  };
  let sheetWarning = false;
  try {
    await ensureSheet();
    await repairShiftedRows().catch((err) => console.warn('legal-saved: shifted-row repair failed', err instanceof Error ? err.message : err));
    // Write to the row after the last used one, always starting at column A.
    // (Sheets' append guessed the table's columns and, after Delete had cleared
    // rows, wrote five saves into C:M — Dec 9, 2026.)
    const used = await matrixValuesGet(RANGE);
    const n = Math.max(used.length, 1) + 1;
    if (n > 500) throw new Error('The Legal tab is full (500 rows).');
    await matrixValuesUpdate(`${TAB}!A${n}:K${n}`, [[
      row.date, row.project, row.property, row.document, row.parties,
      row.docUrl, row.pdfUrl, row.docId, row.pdfId, row.savedBy,
      fields.length ? JSON.stringify(fields) : '',
    ]]);
    row.id = String(n);
  } catch (err) {
    console.error('legal-saved: sheet index failed, Drive files are saved', err);
    sheetWarning = true;
  }
  return { row, sheetWarning, savedIn, folderUrl: `https://drive.google.com/drive/folders/${folderId}` };
}

/** Replace the PDF's bytes with a fresh export of the Doc (same file id, so links keep working). */
async function refreshPdf(token: string, docId: string, pdfId: string): Promise<void> {
  const res = await fetch(`${DRIVE_API}/files/${encodeURIComponent(docId)}/export?mimeType=application/pdf&supportsAllDrives=true`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw new Error(`Google Drive couldn’t export the PDF (${res.status}).`);
  const bytes = Buffer.from(await res.arrayBuffer());
  const up = await fetch(`${UPLOAD_API}/${encodeURIComponent(pdfId)}?uploadType=media&supportsAllDrives=true`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/pdf' },
    body: bytes,
  });
  if (!up.ok) throw new Error(`Google Drive couldn’t update the PDF (${up.status}).`);
}

export interface EditFieldsResult {
  fields: DocField[];
  /** Keys whose tags were gone from the Doc (someone deleted that text), so nothing changed there. */
  missing: string[];
  /** False when the Doc changed but the PDF couldn't be re-exported. */
  pdfUpdated: boolean;
}

/**
 * Edit a saved document's fields: every tagged copy in the Doc changes, the
 * PDF is re-exported in place, and the Fields cell is updated. Uses the
 * signed-in person's token when given (their own access), else the service
 * account.
 */
export async function editLegalDocFields(rowId: string, changes: { key: string; value: string }[], userToken?: string): Promise<EditFieldsResult> {
  const n = Number(rowId);
  if (!Number.isInteger(n) || n < 2 || n > 500) throw new Error('Unknown saved document.');
  await repairShiftedRows();
  const values = await matrixValuesGet(`${TAB}!A${n}:K${n}`);
  const r = (values[0] || []).map((c) => String(c ?? '').trim());
  const docId = r[7] || '';
  const pdfId = r[8] || '';
  if (!docId) throw new Error('This saved document has no Google Doc id.');
  const current = parseFields(r[10] || '');
  const known = new Map(current.map((f) => [f.key, f]));
  const real = changes
    .map((c) => ({ key: c.key, value: c.value.trim() }))
    .filter((c) => known.has(c.key) && c.value && c.value !== known.get(c.key)!.value);
  if (!real.length) return { fields: current, missing: [], pdfUpdated: true };

  let token = userToken;
  let missing: string[];
  try {
    if (!token) throw new Error('no user token');
    missing = await updateFields(token, docId, real);
  } catch (err) {
    if (token) console.warn('legal-saved: field edit as the user failed, using the service account', err instanceof Error ? err.message : err);
    token = await googleAccessToken(SCOPES);
    missing = await updateFields(token, docId, real);
  }
  const changed = new Map(real.filter((c) => !missing.includes(c.key)).map((c) => [c.key, c.value]));
  const fields = current.map((f) => (changed.has(f.key) ? { ...f, value: changed.get(f.key)! } : f));
  let pdfUpdated = true;
  if (pdfId && changed.size) {
    try { await refreshPdf(token, docId, pdfId); } catch (err) {
      pdfUpdated = false;
      console.warn('legal-saved: PDF refresh failed', err instanceof Error ? err.message : err);
    }
  }
  await matrixValuesUpdate(`${TAB}!K${n}`, [[JSON.stringify(fields)]]);
  return { fields, missing, pdfUpdated };
}

export interface DeleteResult {
  /** True when both the Doc and the PDF went to Drive's trash (or had no id). */
  trashed: boolean;
}

/** Move one Drive file to the trash. */
async function trashFile(token: string, fileId: string): Promise<void> {
  await driveFetch(`/files/${encodeURIComponent(fileId)}?supportsAllDrives=true`, token, {
    method: 'PATCH',
    body: JSON.stringify({ trashed: true }),
  });
}

/**
 * Delete a saved legal document (Dec 8, 2026): the Doc and PDF go to Drive's
 * trash (recoverable there for 30 days) and the Legal tab row is blanked, so
 * it leaves every Saved documents list. The row is cleared, not removed, so
 * other rows keep their ids. `docId` must match the row, so a stale list
 * can't delete the wrong document. Trashing tries the signed-in person's
 * token first, then the service account; if neither may trash the files
 * (e.g. Contributor access on a shared drive), the row is still cleared and
 * `trashed` is false.
 */
export async function deleteLegalDoc(rowId: string, docId: string, userToken?: string): Promise<DeleteResult> {
  const n = Number(rowId);
  if (!Number.isInteger(n) || n < 2 || n > 500) throw new Error('Unknown saved document.');
  await repairShiftedRows();
  const values = await matrixValuesGet(`${TAB}!A${n}:K${n}`);
  const r = (values[0] || []).map((c) => String(c ?? '').trim());
  if (!r[7] || r[7] !== docId.trim()) throw new Error('This saved document has changed. Reload the page and try again.');
  const ids = [r[7], r[8]].filter(Boolean);
  let trashed = true;
  for (const id of ids) {
    let done = false;
    if (userToken) {
      try { await trashFile(userToken, id); done = true; } catch (err) {
        console.warn('legal-saved: trash as the user failed, trying the service account', err instanceof Error ? err.message : err);
      }
    }
    if (!done) {
      try { await trashFile(await googleAccessToken(SCOPES), id); done = true; } catch (err) {
        console.warn(`legal-saved: could not trash Drive file ${id}`, err instanceof Error ? err.message : err);
      }
    }
    if (!done) trashed = false;
  }
  await matrixValuesUpdate(`${TAB}!A${n}:K${n}`, [Array(11).fill('')]);
  return { trashed };
}
