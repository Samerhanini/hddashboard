import { NextResponse } from 'next/server';
import { auth } from '@/auth';
import type { AccessRule, Feature, FeatureAccess, FeatureRule } from '../types';
import { FEATURES, featureAllowed, normalizeFeature, normalizeFeatureAccess } from '../types';
import { loadAccessRules, roleFor } from './access';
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
  const out = new Map<Feature, Setting>(FEATURES.map((f) => [f.value, { access: 'everyone', people: '' }]));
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

/** Save (upsert by feature) one feature's setting; creates the tab on first use. */
export async function saveFeatureSetting(feature: Feature, access: FeatureAccess, people: string): Promise<void> {
  if (!sheetsReady()) throw new Error('GOOGLE_SERVICE_ACCOUNT_JSON is not set.');
  let values: unknown[][];
  try {
    values = await matrixValuesGet(RANGE);
  } catch (err) {
    if (!missingTab(err)) throw err;
    await matrixAddTab(TAB);
    values = [];
  }
  if (!values.length || String(values[0]?.[0] ?? '').trim().toLowerCase() !== 'feature') {
    await matrixValuesUpdate(`${TAB}!A1:C1`, [HEADER]);
  }
  const label = FEATURES.find((f) => f.value === feature)?.label || feature;
  const write = [label, access === 'selected' ? 'Selected people' : access === 'admins' ? 'Admins only' : 'Everyone', people];
  for (const [n, row] of values.slice(1).entries()) {
    const r = Array.isArray(row) ? row : [];
    if (normalizeFeature(String(r[0] ?? '')) !== feature) continue;
    const sheetRow = n + 2;
    await matrixValuesUpdate(`${TAB}!A${sheetRow}:C${sheetRow}`, [write]);
    cache = null;
    return;
  }
  await matrixValuesAppend(`${TAB}!A1:C1`, [write]);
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
    const s = settings.get(value) || { access: 'everyone' as const, people: '' };
    return { feature: value, access: s.access, people: manager ? s.people : '', allowed: featureAllowed(s.access, s.people, email, role) };
  });
}

/**
 * Route guard: null when the signed-in user may use ANY of the given features,
 * else a 403. Fails open if the Sheets read fails (like the rest of the
 * access model), so an outage never locks the team out.
 */
export async function requireFeature(...features: Feature[]): Promise<NextResponse | null> {
  const session = await auth();
  const email = session?.user?.email || '';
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
