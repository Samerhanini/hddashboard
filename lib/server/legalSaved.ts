import type { ApiRows, SavedLegalDocRow } from '../types';
import { ADMIN_EMAIL } from '../types';
import { googleAccessToken, googleReady } from './googleAuth';
import { matrixAddTab, matrixValuesAppend, matrixValuesGet, matrixValuesUpdate, sheetsReady } from './googleSheets';
import { loadProjects } from './zohoProjects';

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
const TAB = 'Legal';
const HEADER = ['Date', 'Project', 'Property', 'Document', 'Parties', 'Doc URL', 'PDF URL', 'Doc ID', 'PDF ID', 'Saved by'];
const RANGE = `${TAB}!A1:J500`;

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
}

export interface SaveLegalDocResult {
  row: SavedLegalDocRow;
  /** True when the Drive files were created but the sheet row didn't land. */
  sheetWarning: boolean;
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

/** Make sure the "Legal" tab exists with its header; creates both on first use. */
async function ensureSheet(): Promise<void> {
  let values: unknown[][];
  try {
    values = await matrixValuesGet(RANGE);
  } catch (err) {
    if (err instanceof Error && /Unable to parse range/i.test(err.message)) {
      await matrixAddTab(TAB);
      await matrixValuesUpdate(`${TAB}!A1:J1`, [HEADER]);
      return;
    }
    throw err;
  }
  if (!values.length) await matrixValuesUpdate(`${TAB}!A1:J1`, [HEADER]);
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
    const r = Array.isArray(row) ? row : [];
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
    });
  }
  return { rows, source: 'live' as const };
}

/** Save one filled-in legal document to Drive (Doc + PDF) and index it in the sheet. */
export async function saveLegalDoc(input: SaveLegalDocInput, savedBy: string): Promise<SaveLegalDocResult> {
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

  const token = await googleAccessToken(SCOPES);
  const folderId = await ensureFolder(token);
  await ensureFolderShared(token, folderId);
  const docId = await createGoogleDoc(token, folderId, baseName, input.plainText);
  const pdfId = await uploadPdf(token, folderId, docId, baseName);
  // Belt and braces on top of the folder share, so the returned links open for Samer.
  await shareWithSamer(token, docId);
  await shareWithSamer(token, pdfId);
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
  };
  let sheetWarning = false;
  try {
    await ensureSheet();
    await matrixValuesAppend(RANGE, [[
      row.date, row.project, row.property, row.document, row.parties,
      row.docUrl, row.pdfUrl, row.docId, row.pdfId, row.savedBy,
    ]]);
  } catch (err) {
    console.error('legal-saved: sheet index failed, Drive files are saved', err);
    sheetWarning = true;
  }
  return { row, sheetWarning };
}
