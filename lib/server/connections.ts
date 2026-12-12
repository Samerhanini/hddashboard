import { CALENDAR_EVENTS_SCOPE, DRIVE_SCOPE } from '@/auth';
import { cached } from './cache';
import { hasEnv, kvConfigured } from './env';
import { loadAfSpend } from './finance';
import { appfolioReady, loadAfProperties } from './appfolio';
import { hdfmValuesGet, matrixValuesGet, sheetsReady, sheetsValuesGet, valuesBatchGet, rosterTab } from './googleSheets';
import { sanadSpreadsheetId } from './sanad';
import { hasScope, userGoogleAccess } from './userGoogle';
import { QB_COMPANIES } from '../qbCompanies';
import { qboAppReady, qboGet, qbConnection } from './quickbooks';
import { projectsBase, zohoApiDomain, zohoGet, zohoReady } from './zoho';

// Settings → Connections (Dec 10, 2026): is each outside service answering
// right now? One tiny read per service, never a write, and never a secret in
// the answer. The service checks are cached for 2 minutes per server instance,
// so opening the tab again doesn't add Zoho calls (Zoho limits new tokens; the
// check reuses the dashboard's shared access token like every other read).

export type ConnState = 'ok' | 'error' | 'off' | 'sample';
export interface Connection {
  id: string;
  name: string;
  /** What the dashboard uses it for. */
  uses: string;
  state: ConnState;
  /** Plain-language result; for an error, the reason (no secrets). */
  detail: string;
  ms?: number;
  /** Technical reason for an error (no secrets), shown on hover only. */
  why?: string;
  /** QuickBooks company cards: Connect / Disconnect buttons. */
  qb?: { company: string; connected: boolean; canConnect: boolean };
}

const TIMEOUT = 10_000;
async function probe(id: string, name: string, uses: string, ready: boolean, offDetail: string, run: () => Promise<string>): Promise<Connection> {
  if (!ready) return { id, name, uses, state: 'off', detail: offDetail };
  const t0 = Date.now();
  try {
    const detail = await Promise.race([
      run(),
      new Promise<string>((_, rej) => setTimeout(() => rej(new Error('No answer within 10 seconds.')), TIMEOUT)),
    ]);
    return { id, name, uses, state: 'ok', detail, ms: Date.now() - t0 };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    // Plain words on the card; the technical reason goes in `why` (shown on hover).
    const friendly = /no answer within/i.test(msg) ? 'Slow to answer right now. Try again in a minute.'
      : /401|403|permission|denied|invalid_grant|token/i.test(msg) ? 'Refused the dashboard’s sign-in. It may need to be reconnected.'
      : /404|not found|unable to parse/i.test(msg) ? 'Couldn’t find the file or tab it needs.'
      : /429|rate|limit|too many/i.test(msg) ? 'Busy (too many requests). It usually recovers within 10 minutes.'
      : 'Not answering right now. Try again in a minute.';
    return { id, name, uses, state: 'error', detail: friendly, why: msg.slice(0, 240), ms: Date.now() - t0 };
  }
}

const noSheets = 'Google isn’t set up on this server, so sample data is shown.';

async function serviceChecks(): Promise<Connection[]> {
  return Promise.all([
    probe('zoho-projects', 'Zoho Projects', 'Projects, tasks, phases, time logs (read only)', zohoReady(),
      'Zoho isn’t set up on this server, so sample data is shown.',
      async () => { await zohoGet(`${projectsBase()}/projects`, { page: 1, per_page: 1 }); return 'Working normally'; }),
    probe('zoho-crm', 'Zoho CRM', 'Contacts (People page, Legal party search)', zohoReady(),
      'Zoho isn’t set up on this server, so sample data is shown.',
      async () => {
        const v = process.env.ZOHO_CRM_API_VERSION || 'v8';
        await zohoGet(`${await zohoApiDomain()}/crm/${v}/Contacts`, { fields: 'id', per_page: 1 });
        return 'Working normally';
      }),
    probe('zoho-shared-token', 'Zoho token sharing', 'One Zoho sign-in shared by every server, so deploys don’t trip Zoho’s limit',
      kvConfigured(),
      'Off: several quick updates in a row can hit Zoho’s sign-in limit for a few minutes.',
      async () => 'On: quick updates won’t hit Zoho’s sign-in limit'),
    probe('roles-matrix', 'Roles Matrix sheet', 'Access, Features, Project overrides, Agenda topics, Legal index', sheetsReady(), noSheets,
      async () => { await matrixValuesGet('Access!A1:A1'); return 'Working normally'; }),
    probe('roster', 'Roster sheet', 'People tab, scenario snapshots', sheetsReady(), noSheets,
      async () => { await sheetsValuesGet(`${rosterTab()}!A1:A1`); return 'Working normally'; }),
    probe('sanad', 'Sanad sheet', 'Meetings page notes and Sanad tasks', sheetsReady(), noSheets,
      async () => { await valuesBatchGet(sanadSpreadsheetId(), ['Tasks!A1:A1']); return 'Working normally'; }),
    probe('hdfm', 'HDFM model', 'Proforma tab', sheetsReady(), noSheets,
      async () => { await hdfmValuesGet('Client Input!A1:A1'); return 'Working normally'; }),
    ...QB_COMPANIES.map((c) => qbConnection(c.key).catch(() => null).then((conn) =>
      probe(`quickbooks-${c.key}`, `QuickBooks · ${c.name}`,
        c.depts.length ? `Finance tab for ${c.depts.filter((d) => !d.endsWith('O')).join(', ')} projects (read only)` : 'Group-level figures (read only)',
        !!conn,
        !qboAppReady() ? 'Not connected. The hub’s QuickBooks app isn’t set up on the server yet.' : 'Not connected yet. Click Connect and pick this company in QuickBooks.',
        async () => { await qboGet(c.key, `companyinfo/${conn!.realmId}`); return `Working normally${conn!.companyName ? ` · ${conn!.companyName}` : ''}`; })
        .then((r): Connection => ({ ...r, qb: { company: c.key, connected: !!conn, canConnect: qboAppReady() } })))),
    // AppFolio: live Reports API probe once the credentials are set (the property
    // directory doubles as the spend/loans property list, cached 10 minutes);
    // until then the card reports the snapshot the Properties page is showing.
    appfolioReady()
      ? probe('appfolio', 'AppFolio', 'Properties page (Skye, read only)', true, '',
          async () => {
            const { properties } = await loadAfProperties();
            return `Working normally · ${properties.length} properties`;
          })
      : probe('appfolio', 'AppFolio', 'Properties page (Skye)', true, '',
          async () => {
            const s = await loadAfSpend();
            return s.source === 'sample' ? 'No AppFolio export loaded, so example data is shown' : `Using the AppFolio export from ${s.asOf}`;
          }).then((c) => ({ ...c, state: c.state === 'ok' ? ('sample' as const) : c.state })),
  ]);
}

/** Every connection, plus the signed-in person's own Google sign-in (not cached: it's per person). */
export async function loadConnections(): Promise<Connection[]> {
  const services = await cached('connections', serviceChecks, 2 * 60 * 1000);
  const g = await userGoogleAccess().catch(() => null);
  const missing = [
    !hasScope(g, CALENDAR_EVENTS_SCOPE) && 'calendar changes',
    !hasScope(g, DRIVE_SCOPE) && 'Drive',
  ].filter(Boolean);
  const mine: Connection = !g
    ? { id: 'google-user', name: 'Your Google sign-in', uses: 'Your calendar, staff photos, saved legal docs', state: 'error', detail: 'Your Google sign-in has expired. Sign out and sign in again to fix it.' }
    : missing.length
      ? { id: 'google-user', name: 'Your Google sign-in', uses: 'Your calendar, staff photos, saved legal docs', state: 'error', detail: `Your sign-in is missing ${missing.join(' and ')}. Sign out and sign in again to fix it.` }
      : { id: 'google-user', name: 'Your Google sign-in', uses: 'Your calendar, staff photos, saved legal docs', state: 'ok', detail: 'Signed in with everything the dashboard needs' };
  return [...services, mine];
}
