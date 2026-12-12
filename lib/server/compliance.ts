import type { ApiRows, ComplianceRow } from '../types';
import { cached } from './cache';
import { complianceValuesGet, sheetsReady } from './googleSheets';
import { googleAccessToken, googleReady } from './googleAuth';

// Entity compliance (Dec 12, 2026): every LLC/registration from Zoho CRM's
// LLC Compliance pipeline, with its annual due date and filing history by
// year. Zoho stays the source of truth; Samer asked for the full history on
// one Google Sheet ("HG-Hub Compliance", HG-Hub shared drive) feeding the
// Hub, refreshed manually for now. Read-only here — nothing writes back to
// Zoho or the sheet. EINs live on the sheet only: they are never read into
// the row shape, so they never reach the browser.

const CACHE_KEY = 'sheets:compliance:rows';

// Filing documents (Dec 12, 2026, Samer): the actual documents live in the
// "Compliance" folder of the HG-Hub shared drive, one subfolder per filing
// type, named "{Deal Name} — {Entity} — {Year}.pdf" (README in the folder).
// A year cell with a matched document links to it (green in the view); a
// filed/past-due year without one shows red. Both Deal Name and Entity are
// required in the name: entities repeat across registrations and a few
// Deal Names repeat, but the pair is unique. Matching is case-insensitive
// and punctuation-tolerant. Read-only Drive listing via the same service
// account as the meeting notes; doc links ride the Admins-only
// /api/compliance payload, so they inherit that gating.
const COMPLIANCE_FOLDER_ID = '1HuM4u0IAnsKhvL7lQqnDQLP4tMcTxEB7';
const complianceFolderId = () => (process.env.COMPLIANCE_FOLDER_ID || COMPLIANCE_FOLDER_ID).trim();
const DRIVE_API = 'https://www.googleapis.com/drive/v3';
const FOLDER_MIME = 'application/vnd.google-apps.folder';

interface DriveFile { id: string; name: string; mimeType: string; webViewLink?: string }

/** Lowercase, "&"→"and", punctuation→space, collapse spaces. "LLC." = "LLC". */
const norm = (v: string): string =>
  ' ' + v.toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim() + ' ';

async function driveList(parentId: string): Promise<DriveFile[]> {
  const token = await googleAccessToken(['https://www.googleapis.com/auth/drive.readonly']);
  const out: DriveFile[] = [];
  let pageToken: string | undefined;
  do {
    const q = encodeURIComponent(`'${parentId}' in parents and trashed = false`);
    const res = await fetch(
      `${DRIVE_API}/files?q=${q}&fields=files(id,name,mimeType,webViewLink),nextPageToken&pageSize=1000&supportsAllDrives=true&includeItemsFromAllDrives=true` +
        (pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''),
      { headers: { Authorization: `Bearer ${token}` } },
    );
    const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      const msg = (body.error as { message?: string } | undefined)?.message || `Google Drive request failed (${res.status}).`;
      throw new Error(msg);
    }
    out.push(...(((body.files as DriveFile[] | undefined) || [])));
    pageToken = typeof body.nextPageToken === 'string' ? body.nextPageToken : undefined;
  } while (pageToken);
  return out;
}

/** Attach doc_url/doc_name to year cells with a filed document. Returns
 * false (and leaves rows untouched) when Drive can't be read, so a Drive
 * hiccup doesn't paint every filed year red. */
async function attachDocuments(rows: ComplianceRow[]): Promise<boolean> {
  if (!googleReady()) return false;
  try {
    const root = await driveList(complianceFolderId());
    const types = ['Annual Report', 'DCA Renewal', 'UEZ Renewal', 'MDRR Filing'];
    const files: { file: DriveFile; type: string }[] = [];
    for (const f of root) {
      if (f.mimeType === FOLDER_MIME) {
        const type = types.find((t) => norm(t) === norm(f.name)) || '';
        for (const inner of await driveList(f.id)) {
          if (inner.mimeType !== FOLDER_MIME) files.push({ file: inner, type });
        }
      } else if (!/^readme\b/i.test(f.name)) {
        files.push({ file: f, type: '' });
      }
    }
    for (const { file, type } of files.sort((a, b) => a.file.name.localeCompare(b.file.name))) {
      const name = norm(file.name.replace(/\.[a-z0-9]+$/i, ''));
      const years = [...name.matchAll(/\b(20\d{2})\b/g)].map((m) => m[1]).filter((y) => Number(y) <= 2030);
      const year = years[years.length - 1];
      if (!year) continue;
      const inType = rows.filter((r) => !type || r.registration === type);
      let matches = inType.filter(
        (r) => r.deal_name && name.includes(norm(r.deal_name)) && name.includes(norm(r.entity)),
      );
      if (!matches.length) {
        // Fallback: entity + year, only when the entity is unique in the type.
        const byEntity = inType.filter((r) => name.includes(norm(r.entity)));
        if (byEntity.length === 1) matches = byEntity;
      }
      if (matches.length !== 1) {
        if (matches.length > 1) console.warn(`Compliance: document "${file.name}" matches ${matches.length} registrations; skipped.`);
        continue;
      }
      const cell = matches[0].years.find((y) => y.year === year);
      if (!cell) continue;
      if (cell.doc_url) {
        console.warn(`Compliance: second document "${file.name}" for ${matches[0].deal_name} ${year}; keeping "${cell.doc_name}".`);
        continue;
      }
      cell.doc_url = file.webViewLink || `https://drive.google.com/file/d/${file.id}/view`;
      cell.doc_name = file.name;
    }
    return true;
  } catch (err) {
    console.warn('Compliance: could not list the Compliance Drive folder.', err instanceof Error ? err.message : err);
    return false;
  }
}

/** Every compliance row, in sheet order (active by next due, dissolved last). */
export async function loadCompliance(): Promise<ApiRows<ComplianceRow>> {
  if (!sheetsReady()) throw new Error('Google Sheets is not configured on this server.');
  return cached(CACHE_KEY, async () => {
    // One sheet tab per filing type (Samer, Dec 12, 2026); the "All" tab
    // mirrors them for browsing but the Hub reads the type tabs.
    const tabs = ['Annual Report', 'DCA Renewal', 'UEZ Renewal', 'MDRR Filing'];
    const perTab = await Promise.all(tabs.map((t) => complianceValuesGet(`'${t}'!A1:W1000`)));
    const values = perTab.flatMap((v) => v.slice(1));
    const headRow = perTab.find((v) => v.length)?.[0] || [];
    if (!values.length) throw new Error('The Compliance sheet came back empty.');
    const head = headRow.map((h) => String(h ?? '').trim().toLowerCase());
    const col = (name: string) => head.indexOf(name);
    const pick = (r: unknown[], name: string): string => {
      const i = col(name);
      return i >= 0 && r[i] != null ? String(r[i]).trim() : '';
    };
    // Year history columns are headed by the year itself, capped at 2030
    // (Samer, Dec 12, 2026) so a sheet refresh can't re-add later years.
    const yearCols = head
      .map((h, i) => ({ year: h, i }))
      .filter((c) => /^\d{4}$/.test(c.year) && Number(c.year) <= 2030);
    const rows: ComplianceRow[] = [];
    for (const row of values) {
      const r = Array.isArray(row) ? row : [];
      // Two DCA deals have no Account in Zoho, so Entity is blank; show the
      // Deal Name rather than dropping the registration (145, not 143).
      const entity = pick(r, 'entity') || pick(r, 'deal name');
      if (!entity) continue;
      rows.push({
        entity,
        registration: pick(r, 'registration'),
        deal_name: pick(r, 'deal name'),
        category: pick(r, 'category'),
        agency: pick(r, 'agency'),
        jurisdiction: pick(r, 'jurisdiction'),
        jurisdiction_id: pick(r, 'jurisdiction id'),
        entity_type: pick(r, 'entity type'),
        registered_agent: pick(r, 'registered agent'),
        filing_date: pick(r, 'filing date'),
        standing: pick(r, 'standing'),
        annual_due: pick(r, 'annual due'),
        next_due: pick(r, 'next due'),
        status: pick(r, 'status'),
        years: yearCols.map((c) => ({
          year: c.year,
          value: r[c.i] != null ? String(r[c.i]).trim() : '',
        })),
      });
    }
    const rank = (r: ComplianceRow) => (r.status === 'Dissolved' ? 2 : r.status === 'Dissolve Needed' ? 1 : 0);
    rows.sort((a, b) => rank(a) - rank(b) || (a.next_due || '9999').localeCompare(b.next_due || '9999') || a.entity.localeCompare(b.entity));
    if (!rows.length) throw new Error('The Compliance sheet has no data rows.');
    const docsChecked = await attachDocuments(rows);
    for (const r of rows) r.docs_checked = docsChecked;
    return { rows, source: 'live' as const, asOf: new Date().toISOString().slice(0, 10) };
  });
}
