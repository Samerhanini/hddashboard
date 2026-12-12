import { cached } from './cache';
import { hasEnv } from './env';

// AppFolio Reports API (read only), Skye Property Management (database "skyemgmt").
// Credentials are a Reports API Client ID + Client Secret generated in AppFolio under
// General Settings → Manage API Settings, kept server-side in env:
//   APPFOLIO_CLIENT_ID, APPFOLIO_CLIENT_SECRET, optional APPFOLIO_DATABASE (default skyemgmt).
// Never log the credentials or an Authorization header.
//
// API shape (Reports API v2 docs, read in the account Dec 11, 2026):
//   POST https://{database}.appfolio.com/api/v2/reports/{resource}.json
//   HTTP Basic Auth (Client ID = username, Client Secret = password), JSON filter body.
//   Paginated reports answer { results: [...], next_page_url } once past 5,000 rows;
//   ?paginate_results=false unwraps to one response. Some financial reports answer
//   a bare JSON array. Amounts are strings with two
//   decimals. Rate limit 7 requests per 15 seconds. X-Report-Data-As-Of says how
//   fresh the run is; X-Request-Timeout (1–180s) caps the report's SQL time.
//
// Column names were verified against the live reports Dec 11, 2026. Every
// loader falls back to its snapshot
// file on any failure, so a bad answer shows slightly old data, never a broken page.

export const appfolioReady = () => hasEnv('APPFOLIO_CLIENT_ID', 'APPFOLIO_CLIENT_SECRET');

const database = () => (process.env.APPFOLIO_DATABASE || 'skyemgmt').trim();
const base = () => `https://${database()}.appfolio.com/api/v2/reports`;

export type AfRow = Record<string, unknown>;

export interface AfReport {
  rows: AfRow[];
  /** Date the report data is as of (YYYY-MM-DD), from X-Report-Data-As-Of. */
  asOf: string;
}

const MAX_PAGES = 40; // 40 × 5,000 rows is far past anything Skye has; a guard, not a limit we expect to hit.

async function afPost(url: string, filters: Record<string, unknown> | null, timeoutSec = 90): Promise<{ json: unknown; asOf: string }> {
  const auth = 'Basic ' + Buffer.from(`${process.env.APPFOLIO_CLIENT_ID!.trim()}:${process.env.APPFOLIO_CLIENT_SECRET!.trim()}`).toString('base64');
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: auth,
      Accept: 'application/json',
      'Content-Type': 'application/json',
      'X-Request-Timeout': String(timeoutSec),
    },
    body: filters ? JSON.stringify(filters) : undefined,
    cache: 'no-store',
    signal: AbortSignal.timeout((timeoutSec + 5) * 1000),
  });
  if (!res.ok) {
    // Status only — the body could echo request details; never log credentials.
    throw new Error(`AppFolio report failed (${res.status}).`);
  }
  const asOfHeader = res.headers.get('x-report-data-as-of') || '';
  const asOf = /^\d{4}-\d{2}-\d{2}/.test(asOfHeader) ? asOfHeader.slice(0, 10) : new Date().toISOString().slice(0, 10);
  return { json: await res.json().catch(() => null), asOf };
}

/**
 * Run one Reports API report and return every row, following next_page_url.
 * Throws when AppFolio isn't configured or answers with an error — callers
 * (the finance loaders) catch and fall back to the snapshot files.
 */
export interface AfReportOptions {
  /**
   * false asks AppFolio for every row in one response (?paginate_results=false,
   * per the Reports API docs) instead of 5,000-row pages with a next_page_url.
   * Bill Detail all-time is the one report past a page (9,335 rows live
   * Dec 11, 2026, returned in ~3s unpaginated), so spend uses this; the
   * paginated path also works now that next_page_url is resolved.
   */
  paginateResults?: boolean;
  /** X-Request-Timeout seconds (AppFolio allows 1–180); default 90. */
  timeoutSec?: number;
}

export async function runAfReport(resource: string, filters: Record<string, unknown> = {}, opts: AfReportOptions = {}): Promise<AfReport> {
  if (!appfolioReady()) throw new Error('AppFolio is not configured on this server.');
  const rows: AfRow[] = [];
  let asOf = new Date().toISOString().slice(0, 10);
  let url: string | null = `${base()}/${resource}.json${opts.paginateResults === false ? '?paginate_results=false' : ''}`;
  let body: Record<string, unknown> | null = filters;
  for (let page = 0; url && page < MAX_PAGES; page++) {
    const r: { json: unknown; asOf: string } = await afPost(url, body, opts.timeoutSec);
    asOf = r.asOf;
    body = null; // next_page_url already carries its filters
    const json = r.json as { results?: unknown; next_page_url?: unknown } | unknown[] | null;
    if (Array.isArray(json)) {
      rows.push(...(json as AfRow[]));
      url = null;
    } else if (json && Array.isArray(json.results)) {
      rows.push(...(json.results as AfRow[]));
      // next_page_url comes back as a relative path
      // (/api/v2/reports/{resource}.json?metadata_id=…&page=1) — resolve it
      // against the report base or fetch throws "Failed to parse URL"
      // (confirmed live Dec 11, 2026; that was the spend fallback's cause).
      url = typeof json.next_page_url === 'string' && json.next_page_url
        ? new URL(json.next_page_url, `${base()}/`).toString()
        : null;
    } else {
      throw new Error(`AppFolio report ${resource} answered in an unexpected shape.`);
    }
  }
  return { rows, asOf };
}

// ---- Field access -----------------------------------------------------------
// Report columns are snake_case, verified live Dec 11, 2026. The accessors still
// accept fallback names so a renamed column degrades to the snapshot, not a crash.

/** First non-empty string among the named columns ('' when none). */
export function afStr(row: AfRow, ...names: string[]): string {
  for (const n of names) {
    const v = row[n];
    if (v !== null && v !== undefined && String(v).trim() !== '') return String(v).trim();
  }
  return '';
}

/** First parseable number among the named columns (null when none). Amounts arrive as strings. */
export function afNum(row: AfRow, ...names: string[]): number | null {
  for (const n of names) {
    const v = row[n];
    if (v === null || v === undefined || v === '') continue;
    const num = typeof v === 'number' ? v : Number(String(v).replace(/[$,]/g, ''));
    if (Number.isFinite(num)) return num;
  }
  return null;
}

/**
 * A date column as MM/DD/YYYY, matching the snapshot files the views were built
 * against. Accepts ISO dates/datetimes and already-formatted US dates; '' when
 * the column is empty or unparseable. A trailing time (" at 10:00 AM") is kept
 * when the source carries one, like the work-order snapshot.
 */
export function afDate(row: AfRow, ...names: string[]): string {
  const raw = afStr(row, ...names);
  if (!raw) return '';
  const iso = raw.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/);
  if (iso) {
    const date = `${iso[2]}/${iso[3]}/${iso[1]}`;
    if (iso[4] && (iso[4] !== '00' || iso[5] !== '00')) {
      const h = Number(iso[4]);
      const h12 = h % 12 === 0 ? 12 : h % 12;
      return `${date} at ${String(h12).padStart(2, '0')}:${iso[5]} ${h < 12 ? 'AM' : 'PM'}`;
    }
    return date;
  }
  return raw; // already MM/DD/YYYY (possibly with " at h:mm AM"), as in the exports
}

/** A date column as YYYY-MM-DD (loan maturity in the snapshot), or null. */
export function afIsoDate(row: AfRow, ...names: string[]): string | null {
  const raw = afStr(row, ...names);
  if (!raw) return null;
  const iso = raw.match(/^(\d{4}-\d{2}-\d{2})/);
  if (iso) return iso[1];
  const us = raw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (us) return `${us[3]}-${us[1].padStart(2, '0')}-${us[2].padStart(2, '0')}`;
  return null;
}

/** "10 Commerce Court" → { bldg: 10, abbr: 'COM' } — the join key the Properties/Finance views use. */
export function streetKey(street: string): { bldg: number | ''; abbr: string } {
  const m = String(street || '').trim().match(/^(\d+)\s+([A-Za-z]+)/);
  if (!m) return { bldg: '', abbr: '' };
  return { bldg: Number(m[1]), abbr: m[2].slice(0, 3).toUpperCase() };
}

export const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

// ---- Property directory -----------------------------------------------------
// Shared by the spend and loans loaders: the property list with street/city,
// which Bill Detail and Loans rows don't reliably carry themselves.

export interface AfProperty {
  id: string;
  name: string;
  street: string;
  city: string;
}

export async function loadAfProperties(): Promise<{ properties: AfProperty[]; asOf: string }> {
  return cached('appfolio:properties', async () => {
    const r = await runAfReport('property_directory', { property_visibility: 'active' });
    const properties = r.rows
      .map((row) => ({
        id: afStr(row, 'property_id'),
        name: afStr(row, 'property_name'),
        street: afStr(row, 'property_street'),
        city: afStr(row, 'property_city'),
      }))
      .filter((p) => p.name);
    if (!properties.length) throw new Error('AppFolio property directory came back empty.');
    return { properties, asOf: r.asOf };
  }, 10 * 60 * 1000);
}
