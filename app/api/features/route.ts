import { NextResponse, type NextRequest } from 'next/server';
import { auth } from '@/auth';
import { canManageAccessRole, loadAccessRules, roleFor } from '@/lib/server/access';
import { featureRulesFor, loadFeatureSettings, saveFeatureSettings } from '@/lib/server/features';
import { logActivity } from '@/lib/server/activityLog';
import { badInput } from '@/lib/server/respond';
import { requireSession } from '@/lib/server/session';
import { FEATURES, featurePeople, normalizeFeature, normalizeFeatureAccess, type Feature, type FeatureAccess } from '@/lib/types';

// Feature rollout for the Settings page, from the "Features" tab of the
// Project Roles Matrix sheet. GET returns every feature with whether the
// requester can use it (the People lists only to Super Admins and Admins).
// POST saves the whole Features table (one Save button), Super Admin / Admin only. Never cached.

export async function GET() {
  const denied = await requireSession();
  if (denied) return denied;
  try {
    const session = await auth();
    const rows = await featureRulesFor(session?.user?.email || '');
    return NextResponse.json({ rows, source: 'live' }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    console.error('features load failed', err);
    return NextResponse.json({ error: 'failed', message: 'Google Sheets didn’t answer. Try again in a moment.' }, { status: 502 });
  }
}

export async function POST(req: NextRequest) {
  const denied = await requireSession();
  if (denied) return denied;
  const session = await auth();
  const requester = (session?.user?.email || '').toLowerCase();
  let b: Record<string, unknown> | null = null;
  try { const j = await req.json(); b = j && typeof j === 'object' ? j : null; } catch { b = null; }
  // Body: { features: [{ feature, access, people }, …] } — the Settings page's one Save.
  const list = b && Array.isArray(b.features) ? b.features : null;
  if (!list || !list.length || list.length > 20) return badInput('Invalid feature settings.');
  const items: { feature: Feature; access: FeatureAccess; people: string }[] = [];
  for (const x of list) {
    const o = x && typeof x === 'object' ? (x as Record<string, unknown>) : {};
    const feature = typeof o.feature === 'string' ? normalizeFeature(o.feature) : null;
    if (!feature || typeof o.access !== 'string' || typeof o.people !== 'string' || o.people.length > 4000) {
      return badInput('Invalid feature settings.');
    }
    items.push({ feature, access: normalizeFeatureAccess(o.access), people: featurePeople(o.people).join(', ') });
  }
  try {
    const { rows } = await loadAccessRules();
    if (!canManageAccessRole(roleFor(requester, rows))) {
      return NextResponse.json({ error: 'forbidden', message: 'Only Super Admins and Admins can change feature access.' }, { status: 403 });
    }
    const before = await loadFeatureSettings().catch(() => null);
    await saveFeatureSettings(items);
    if (before) {
      // Plain sentences for the Activity log (Mohammad, Dec 10: "user friendly rather than detailed texts").
      const nameOf = new Map(rows.map((r) => [r.email.toLowerCase(), r.name || r.email]));
      const people = (xs: string[]) => { const n = xs.map((x) => nameOf.get(x.toLowerCase()) || x); return n.length < 2 ? n.join('') : `${n.slice(0, -1).join(', ')} and ${n[n.length - 1]}`; };
      const entries: { target: string; change: string }[] = [];
      for (const it of items) {
        const old = before.get(it.feature);
        const name = FEATURES.find((x) => x.value === it.feature)?.label || it.feature;
        if (!old) continue;
        if (old.access !== it.access) {
          entries.push({ target: name, change: it.access === 'everyone' ? `showed ${name} to everyone`
            : it.access === 'admins' ? `made ${name} Admins only` : `made ${name} visible to selected people only` });
        }
        const a = new Set(featurePeople(old.people)), b2 = new Set(featurePeople(it.people));
        const added = [...b2].filter((x) => !a.has(x)), removed = [...a].filter((x) => !b2.has(x));
        if (added.length) entries.push({ target: name, change: `let ${people(added)} see ${name}` });
        if (removed.length) entries.push({ target: name, change: `stopped ${people(removed)} seeing ${name}` });
      }
      await logActivity(requester, 'Features', entries);
    }
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('features save failed', err);
    return NextResponse.json({ error: 'failed', message: 'Google Sheets didn’t answer. The setting may or may not have been saved; check the sheet before trying again.' }, { status: 502 });
  }
}
