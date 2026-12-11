import { randomBytes } from 'node:crypto';
import { QB_COMPANIES, type QbCompanyKey } from '../qbCompanies';
import { hasEnv, kvConfigured, kvToken, kvUrl } from './env';

// QuickBooks Online, read only, for several companies (Urban Core, Brick Studios, Hanini
// Development, Hanini Group — lib/qbCompanies.ts). One QuickBooks app for the hub
// (env QBO_CLIENT_ID, QBO_CLIENT_SECRET, QBO_ENVIRONMENT = production | sandbox). Each company
// is connected once from Settings → Connections (OAuth "Connect" button); its company id and
// refresh token are kept in Vercel KV / Upstash, server side only:
//   qbo:<KEY>:conn     {"realmId","companyName","by","at"}
//   qbo:<KEY>:refresh  the newest refresh token (QuickBooks rotates it on every renewal)
//   qbo:<KEY>:access   the current access token (1 hour), shared by every server instance
// Legacy: Urban Core may instead come from env QBO_REALM_ID + QBO_REFRESH_TOKEN (first token only).
// Never log a token or a token response.

export const qboAppReady = () => hasEnv('QBO_CLIENT_ID', 'QBO_CLIENT_SECRET');

const TOKEN_URL = 'https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer';
const REVOKE_URL = 'https://developer.api.intuit.com/v2/oauth2/tokens/revoke';
const AUTH_URL = 'https://appcenter.intuit.com/connect/oauth2';
export const QBO_SCOPE = 'com.intuit.quickbooks.accounting';
const API = () => (String(process.env.QBO_ENVIRONMENT || 'production').trim().toLowerCase() === 'sandbox'
  ? 'https://sandbox-quickbooks.api.intuit.com'
  : 'https://quickbooks.api.intuit.com');
const MINOR = '75';

async function kv(cmd: unknown[]): Promise<unknown> {
  if (!kvConfigured()) return null;
  try {
    const res = await fetch(kvUrl(), {
      method: 'POST',
      headers: { Authorization: `Bearer ${kvToken()}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(cmd),
      cache: 'no-store',
    });
    if (!res.ok) return null;
    return ((await res.json().catch(() => ({}))) as { result?: unknown }).result ?? null;
  } catch {
    return null;
  }
}
const k = (co: QbCompanyKey, what: 'conn' | 'refresh' | 'access' | 'lock') => `qbo:${co}:${what}`;

export interface QbConnection { realmId: string; companyName: string; by: string; at: string }

/** Where a company is connected, or null. */
export async function qbConnection(co: QbCompanyKey): Promise<QbConnection | null> {
  if (!qboAppReady()) return null;
  const raw = await kv(['GET', k(co, 'conn')]);
  if (typeof raw === 'string') {
    try {
      const c = JSON.parse(raw) as QbConnection;
      if (c.realmId) return c;
    } catch { /* fall through */ }
  }
  if (co === 'UC' && hasEnv('QBO_REALM_ID', 'QBO_REFRESH_TOKEN')) {
    return { realmId: process.env.QBO_REALM_ID!.trim(), companyName: 'UrbanCore Builders LLC', by: '', at: '' };
  }
  return null;
}

function basicAuth(): string {
  return 'Basic ' + Buffer.from(`${process.env.QBO_CLIENT_ID!.trim()}:${process.env.QBO_CLIENT_SECRET!.trim()}`).toString('base64');
}

interface TokenResponse { access_token?: string; refresh_token?: string; expires_in?: number; x_refresh_token_expires_in?: number; error?: string }
interface Token { value: string; expiresAt: number }

async function tokenCall(body: Record<string, string>): Promise<TokenResponse> {
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { Authorization: basicAuth(), Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(body),
    cache: 'no-store',
  });
  const json = (await res.json().catch(() => ({}))) as TokenResponse;
  if (!res.ok || !json.access_token) throw new Error(`QuickBooks sign-in failed (${res.status}${json.error ? ': ' + json.error : ''}).`);
  return json;
}

async function storeTokens(co: QbCompanyKey, json: TokenResponse): Promise<Token> {
  if (json.refresh_token) {
    const px = Math.max(86_400, json.x_refresh_token_expires_in || 8_640_000) * 1000;
    await kv(['SET', k(co, 'refresh'), json.refresh_token, 'PX', String(px)]);
  }
  const t: Token = { value: json.access_token!, expiresAt: Date.now() + Math.max(60, (json.expires_in || 3600) - 300) * 1000 };
  await kv(['SET', k(co, 'access'), JSON.stringify(t), 'PX', String(t.expiresAt - Date.now())]);
  return t;
}

async function sharedAccess(co: QbCompanyKey): Promise<Token | null> {
  const raw = await kv(['GET', k(co, 'access')]);
  if (typeof raw !== 'string') return null;
  try {
    const t = JSON.parse(raw) as Token;
    return t.value && t.expiresAt > Date.now() ? t : null;
  } catch {
    return null;
  }
}

async function renew(co: QbCompanyKey): Promise<Token> {
  if (!kvConfigured()) throw new Error('QuickBooks needs the dashboard’s token storage (Vercel KV / Upstash) to keep its sign-in.');
  // Only one instance renews at a time: renewing rotates the refresh token.
  const locked = await kv(['SET', k(co, 'lock'), '1', 'NX', 'PX', '20000']);
  if (locked !== 'OK') {
    for (let i = 0; i < 20; i++) {
      await new Promise((r) => setTimeout(r, 500));
      const t = await sharedAccess(co);
      if (t) return t;
    }
    throw new Error('QuickBooks sign-in is being renewed by another server; try again shortly.');
  }
  try {
    const again = await sharedAccess(co);
    if (again) return again;
    const stored = await kv(['GET', k(co, 'refresh')]);
    const refresh = typeof stored === 'string' && stored ? stored : co === 'UC' ? (process.env.QBO_REFRESH_TOKEN || '').trim() : '';
    if (!refresh) throw new Error('QuickBooks is not connected for this company.');
    return await storeTokens(co, await tokenCall({ grant_type: 'refresh_token', refresh_token: refresh }));
  } finally {
    await kv(['DEL', k(co, 'lock')]);
  }
}

const mem = new Map<QbCompanyKey, Token>();
const inflight = new Map<QbCompanyKey, Promise<Token>>();
const failed = new Map<QbCompanyKey, { at: number; err: Error }>();

async function getToken(co: QbCompanyKey, force = false): Promise<Token> {
  const have = mem.get(co);
  if (!force && have && Date.now() < have.expiresAt) return have;
  let p = inflight.get(co);
  if (!p) {
    p = (async () => {
      const shared = await sharedAccess(co);
      if (shared && !(force && have && shared.value === have.value)) return shared;
      const f = failed.get(co);
      if (f && Date.now() - f.at < 60_000) throw f.err;
      try {
        const t = await renew(co);
        failed.delete(co);
        return t;
      } catch (e) {
        const err = e instanceof Error ? e : new Error(String(e));
        failed.set(co, { at: Date.now(), err });
        throw err;
      }
    })().finally(() => inflight.delete(co));
    inflight.set(co, p);
  }
  const t = await p;
  mem.set(co, t);
  return t;
}

/** GET a QuickBooks Accounting API path (after /v3/company/{realm}/) for one company, as JSON. */
export async function qboGet<T = unknown>(co: QbCompanyKey, pathAfterRealm: string, params: Record<string, string | undefined> = {}): Promise<T> {
  const conn = await qbConnection(co);
  if (!conn) throw new Error('QuickBooks is not connected for this company.');
  const u = new URL(`${API()}/v3/company/${encodeURIComponent(conn.realmId)}/${pathAfterRealm.replace(/^\/+/, '')}`);
  u.searchParams.set('minorversion', MINOR);
  for (const [key, v] of Object.entries(params)) if (v !== undefined) u.searchParams.set(key, v);
  for (let attempt = 0; attempt < 2; attempt++) {
    const t = await getToken(co, attempt > 0);
    const res = await fetch(u, { headers: { Authorization: `Bearer ${t.value}`, Accept: 'application/json' }, cache: 'no-store' });
    if (res.status === 401 && attempt === 0) continue;
    const text = await res.text();
    if (!res.ok) throw new Error(`QuickBooks ${res.status} for ${u.pathname}: ${text.slice(0, 300)}`);
    return JSON.parse(text) as T;
  }
  throw new Error('QuickBooks refused the dashboard’s sign-in.');
}

// --- Connect / disconnect (Settings → Connections) ---------------------------------------

/** Start connecting a company: a one-time state saved for 10 minutes, and the QuickBooks sign-in URL. */
export async function startConnect(co: QbCompanyKey, by: string, redirectUri: string): Promise<string> {
  const state = randomBytes(24).toString('hex');
  const ok = await kv(['SET', `qbo:state:${state}`, JSON.stringify({ co, by }), 'PX', String(10 * 60 * 1000)]);
  if (ok !== 'OK') throw new Error('Couldn’t save the sign-in request.');
  const u = new URL(AUTH_URL);
  u.searchParams.set('client_id', process.env.QBO_CLIENT_ID!.trim());
  u.searchParams.set('response_type', 'code');
  u.searchParams.set('scope', QBO_SCOPE);
  u.searchParams.set('redirect_uri', redirectUri);
  u.searchParams.set('state', state);
  return u.toString();
}

/** Finish connecting: check the state, trade the code for tokens, remember the company. */
export async function finishConnect(state: string, code: string, realmId: string, by: string, redirectUri: string): Promise<{ co: QbCompanyKey; companyName: string }> {
  if (!/^[a-f0-9]{48}$/.test(state)) throw new Error('This sign-in link is not valid. Start again from Settings.');
  const raw = await kv(['GET', `qbo:state:${state}`]);
  await kv(['DEL', `qbo:state:${state}`]);
  if (typeof raw !== 'string') throw new Error('This sign-in link has expired. Start again from Settings.');
  const st = JSON.parse(raw) as { co: QbCompanyKey; by: string };
  if (st.by.toLowerCase() !== by.toLowerCase()) throw new Error('This sign-in was started by someone else. Start again from Settings.');
  if (!QB_COMPANIES.some((c) => c.key === st.co)) throw new Error('Unknown company.');
  if (!/^[0-9]{1,25}$/.test(realmId)) throw new Error('QuickBooks didn’t say which company was picked.');
  // A company can be connected to only one hub slot, so numbers never land on the wrong one.
  for (const c of QB_COMPANIES) {
    if (c.key === st.co) continue;
    const other = await qbConnection(c.key);
    if (other && other.realmId === realmId) throw new Error(`That QuickBooks company is already connected as ${c.name}.`);
  }
  const json = await tokenCall({ grant_type: 'authorization_code', code, redirect_uri: redirectUri });
  await kv(['DEL', k(st.co, 'access')]);
  mem.delete(st.co);
  failed.delete(st.co);
  await storeTokens(st.co, json);
  let companyName = '';
  await kv(['SET', k(st.co, 'conn'), JSON.stringify({ realmId, companyName, by, at: new Date().toISOString() })]);
  try {
    const info = await qboGet<{ CompanyInfo?: { CompanyName?: string } }>(st.co, `companyinfo/${realmId}`);
    companyName = info.CompanyInfo?.CompanyName || '';
    await kv(['SET', k(st.co, 'conn'), JSON.stringify({ realmId, companyName, by, at: new Date().toISOString() })]);
  } catch { /* the name is a nicety */ }
  return { co: st.co, companyName };
}

/** Disconnect a company: revoke its sign-in at QuickBooks and forget it. */
export async function disconnect(co: QbCompanyKey): Promise<void> {
  const stored = await kv(['GET', k(co, 'refresh')]);
  if (typeof stored === 'string' && stored) {
    await fetch(REVOKE_URL, {
      method: 'POST',
      headers: { Authorization: basicAuth(), Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: stored }),
      cache: 'no-store',
    }).catch(() => null);
  }
  for (const w of ['conn', 'refresh', 'access', 'lock'] as const) await kv(['DEL', k(co, w)]);
  mem.delete(co);
  failed.delete(co);
}

// --- Reports -------------------------------------------------------------------------------

interface Cell { value?: string; id?: string }
interface ReportRow {
  type?: string;
  ColData?: Cell[];
  Header?: { ColData?: Cell[] };
  Rows?: { Row?: ReportRow[] };
  Summary?: { ColData?: Cell[] };
}
export interface Report {
  Header?: { ReportName?: string; StartPeriod?: string; EndPeriod?: string; Time?: string };
  Columns?: { Column?: { ColTitle?: string; ColType?: string }[] };
  Rows?: { Row?: ReportRow[] };
}

/** One flattened report line: a customer (or job under a customer) with its numbers. */
export interface ReportLine {
  name: string;
  /** QuickBooks customer id, when the row is a customer. */
  id?: string;
  /** Parent customer names, outermost first (QuickBooks jobs / sub-customers sit under them). */
  parents: string[];
  isTotal: boolean;
  values: number[];
}

const num = (s?: string) => { const n = Number(String(s ?? '').replace(/,/g, '')); return Number.isFinite(n) ? n : 0; };

/** Flatten a report's sections into lines: header rows (a parent's own amounts), data rows, "Total for X" rows. */
export function flattenReport(r: Report): ReportLine[] {
  const out: ReportLine[] = [];
  const walk = (rows: ReportRow[] | undefined, parents: string[]) => {
    for (const row of rows || []) {
      if (row.ColData) {
        const [first, ...rest] = row.ColData;
        out.push({ name: first?.value || '', id: first?.id || undefined, parents, isTotal: false, values: rest.map((c) => num(c.value)) });
        continue;
      }
      const head = row.Header?.ColData;
      const name = head?.[0]?.value || '';
      if (head && name) out.push({ name, id: head[0]?.id || undefined, parents, isTotal: false, values: head.slice(1).map((c) => num(c.value)) });
      walk(row.Rows?.Row, name ? [...parents, name] : parents);
      const sum = row.Summary?.ColData;
      if (sum && sum[0]?.value) out.push({ name: sum[0].value, parents, isTotal: true, values: sum.slice(1).map((c) => num(c.value)) });
    }
  };
  walk(r.Rows?.Row, []);
  return out;
}

export const columnTitles = (r: Report) => (r.Columns?.Column || []).slice(1).map((c) => String(c.ColTitle || ''));

export const runReport = (co: QbCompanyKey, name: string, params: Record<string, string | undefined>) => qboGet<Report>(co, `reports/${name}`, params);
