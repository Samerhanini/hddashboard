import { NextResponse, type NextRequest } from 'next/server';
import { auth } from '@/auth';
import { canManageAccessRole, loadAccessRules, roleFor } from '@/lib/server/access';
import { featureRulesFor, saveFeatureSetting } from '@/lib/server/features';
import { badInput } from '@/lib/server/respond';
import { requireSession } from '@/lib/server/session';
import { featurePeople, normalizeFeature, normalizeFeatureAccess } from '@/lib/types';

// Feature rollout for the Settings page, from the "Features" tab of the
// Project Roles Matrix sheet. GET returns every feature with whether the
// requester can use it (the People lists only to Super Admins and Admins).
// POST saves one feature's setting, Super Admin / Admin only. Never cached.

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
  const feature = b && typeof b.feature === 'string' ? normalizeFeature(b.feature) : null;
  if (!b || !feature || typeof b.access !== 'string' || typeof b.people !== 'string' || b.people.length > 4000) {
    return badInput('Invalid feature setting.');
  }
  const access = normalizeFeatureAccess(b.access);
  const people = featurePeople(b.people).join(', ');
  try {
    const { rows } = await loadAccessRules();
    if (!canManageAccessRole(roleFor(requester, rows))) {
      return NextResponse.json({ error: 'forbidden', message: 'Only Super Admins and Admins can change feature access.' }, { status: 403 });
    }
    await saveFeatureSetting(feature, access, people);
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('features save failed', err);
    return NextResponse.json({ error: 'failed', message: 'Google Sheets didn’t answer. The setting may or may not have been saved; check the sheet before trying again.' }, { status: 502 });
  }
}
