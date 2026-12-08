import { NextResponse } from 'next/server';
import { auth } from '@/auth';
import type { AccessRule, Feature, FeatureAccess, FeatureRule } from '../types';
import { FEATURES, featureAllowed, normalizeFeature, normalizeFeatureAccess } from '../types';
import { loadAccessRules, roleFor } from './access';
import { readIdentity } from './preview';
import { matrixAddTab, matrixValuesAppend, matrixValuesGet, matrixValuesUpdate, sheetsReady } from './googleSheets';

// Feature rollout (Dec 7, 2026), stored in the "Features" tab of the Project
// Roles Matrix sheet (the service account is an Editor on the sheet).
// Columns (header-driven, case-insensitive): Feature, Access, People.
// Feature is a project view (People, Agenda, Meetings, Schedule, Finance,
// Resources, Proforma, Documents, Media — label or id). Access is Everyone /
// Selected people / Admins only; People lists emails for Selected people.
// A feature with no row (or a blank Access) is on for everyone, so the tab
// can be missing and nothing changes. Super Admins and Admins always see
// every feature.

const TAB = 'Features';
const HEADER = ['Feature', 'Access', 'People'];
const RANGE = `${TAB}!A1:C50`;

type Setting = { access: FeatureAccess; people: string };

const missingTab = (err: unknown) => err instanceof Error && /Unable to parse range/i.test(err.message);

/** Every feature's setting, defaulting to Everyone. */
export async function loadFeatureSettings(): Promise<Map<Feature, Setting>> {
  const out = new Map<Feature, Setting>(FEATURES.map((f) => [f.value, { access: f.defaultAccess || 'everyone', people: '' }]));
  if (!sheetsReady()) return out;
  let values: unknown[][];
  try {
    values = await matrixValuesGet(RANGE);
  } catch (err) {
    if (missingTab(err)) return out;
    throw err;
  }
  if (!values.length) return out;
  const head = values[0].map((h) => String(h ?? '').trim().toLowerCase());
  const col = (name: string) => head.indexOf(name);
  const pick = (r: unknown[], name: string): string => {
    const i = col(name);
    return i >= 0 && r[i] != null ? String(r[i]).trim() : '';
  };
  for (const row of values.slice(1)) {
    const r = Array.isArray(row) ? row : [];
    const f = normalizeFeature(pick(r, 'feature'));
    if (!f) continue;
    out.set(f, { access: normalizeFeatureAccess(pick(r, 'access')), people: pick(r, 'people') });
  }
  return out;
}

/** Save (upsert by feature) several features' settings in one write; creates the tab on first use. */
export async function saveFeatureSettings(items: { feature: Feature; access: FeatureAccess; people: string }[]): Promise<void> {
  if (!sheetsReady()) throw new Error('GOOGLE_SERVICE_ACCOUNT_JSON is not set.');
  if (!items.length) return;
  let values: unknown[][];
  try {
    values = await matrixValuesGet(RANGE);
  } catch (err) {
    if (!missingTab(err)) throw err;
    await matrixAddTab(TAB);
    values = [];
  }
  // Rebuild the whole table: every feature in FEATURES order, the saved items
  // replacing their rows, other features keeping what the sheet had.
  const current = new Map<Feature, unknown[]>();
  for (const row of values.slice(1)) {
    const r = Array.isArray(row) ? row : [];
    const f = normalizeFeature(String(r[0] ?? ''));
    if (f && !current.has(f)) current.set(f, [r[0] ?? '', r[1] ?? '', r[2] ?? '']);
  }
  const accessLabel = (a: FeatureAccess) => (a === 'selected' ? 'Selected people' : a === 'admins' ? 'Admins only' : 'Everyone');
  for (const it of items) {
    const label = FEATURES.find((f) => f.value === it.feature)?.label || it.feature;
    current.set(it.feature, [label, accessLabel(it.access), it.people]);
  }
  const body = FEATURES.filter((f) => current.has(f.value)).map((f) => current.get(f.value) as unknown[]);
  const table = [HEADER, ...body];
  // Blank any leftover rows below (unknown or duplicate features) so the range stays tidy.
  while (table.length < values.length) table.push(['', '', '']);
  await matrixValuesUpdate(`${TAB}!A1:C${table.length}`, table);
  cache = null;
}

// The API routes check features on every call; a short per-instance cache
// spares the Sheets quota. A save on this instance clears it at once; other
// instances pick the change up within CACHE_MS.
const CACHE_MS = 30_000;
let cache: { at: number; settings: Map<Feature, Setting>; rows: AccessRule[] } | null = null;

async function cached(): Promise<{ settings: Map<Feature, Setting>; rows: AccessRule[] }> {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache;
  const [settings, access] = await Promise.all([
    loadFeatureSettings(),
    loadAccessRules().catch(() => ({ rows: [] as AccessRule[] })),
  ]);
  cache = { at: Date.now(), settings, rows: access.rows };
  return cache;
}

/** The feature rules as the requester sees them (People only for Super Admins / Admins). */
export async function featureRulesFor(email: string | null | undefined): Promise<FeatureRule[]> {
  const { settings, rows } = await cached();
  const role = roleFor(email, rows);
  const manager = role === 'super-admin' || role === 'admin';
  return FEATURES.map(({ value }) => {
    const s = settings.get(value) || { access: FEATURES.find((f) => f.value === value)?.defaultAccess || ('everyone' as const), people: '' };
    return { feature: value, access: s.access, people: manager ? s.people : '', allowed: featureAllowed(s.access, s.people, email, role) };
  });
}

/**
 * Route guard: null when the signed-in user may use ANY of the given features,
 * else a 403. Fails open if the Sheets read fails (like the rest of the
 * access model), so an outage never locks the team out.
 */
export async function requireFeature(...features: Feature[]): Promise<NextResponse | null> {
  // During an admin's Preview as, check the previewed person's features.
  let who;
  try { who = await readIdentity(); } catch { who = null; }
  if (who instanceof NextResponse) return who;
  const session = who ? null : await auth();
  const email = who ? who.email : session?.user?.email || '';
  if (!email) return NextResponse.json({ error: 'Your session has ended. Reload the page to sign in again.' }, { status: 401 });
  try {
    const rules = await featureRulesFor(email);
    if (rules.some((r) => features.includes(r.feature) && r.allowed)) return null;
  } catch (err) {
    console.warn('features: check failed, allowing', err instanceof Error ? err.message : err);
    return null;
  }
  return NextResponse.json({ error: 'This feature isn’t switched on for you yet.' }, { status: 403 });
}
