import { NextResponse, type NextRequest } from 'next/server';
import { auth } from '@/auth';
import { canManageAccessRole, canSaveAccessRule, loadAccessRules, roleFor, saveAccessRule } from '@/lib/server/access';
import { badInput } from '@/lib/server/respond';
import { requireSession } from '@/lib/server/session';
import { normalizeRole } from '@/lib/types';

// Access rules for the Settings page, from the "Access" tab of the Project Roles
// Matrix sheet. GET returns every rule to Super Admins and Admins (they manage
// access) and only the requester's own rule to anyone else, so the dashboard
// can filter what they see. POST is Super Admin / Admin only, with the Admin
// limits in canSaveAccessRule (no touching the Super Admin, no adding Admins).
// The rules are never cached.

export async function GET() {
  const denied = await requireSession();
  if (denied) return denied;
  try {
    const session = await auth();
    const email = (session?.user?.email || '').toLowerCase();
    const { rows } = await loadAccessRules();
    const role = roleFor(email, rows);
    const mine = canManageAccessRole(role) ? rows : rows.filter((r) => r.email.toLowerCase() === email);
    return NextResponse.json({ rows: mine, source: 'live' }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    console.error('access load failed', err);
    return NextResponse.json({ error: 'failed', message: 'Google Sheets didn’t answer. Try again in a moment.' }, { status: 502 });
  }
}

const str = (v: unknown, max: number): v is string => typeof v === 'string' && v.length <= max;

export async function POST(req: NextRequest) {
  const denied = await requireSession();
  if (denied) return denied;
  const session = await auth();
  const requester = (session?.user?.email || '').toLowerCase();
  let b: Record<string, unknown> | null = null;
  try { const j = await req.json(); b = j && typeof j === 'object' ? j : null; } catch { b = null; }
  if (!b || !str(b.email, 120) || !String(b.email).includes('@') || !str(b.name, 120) || !str(b.departments, 200) || !str(b.projects, 2000) || !str(b.role, 20)) {
    return badInput('Invalid access rule.');
  }
  const newRole = normalizeRole(b.role as string);
  try {
    const { rows } = await loadAccessRules();
    const requesterRole = roleFor(requester, rows);
    if (!canManageAccessRole(requesterRole)) {
      return NextResponse.json({ error: 'forbidden', message: 'Only Super Admins and Admins can change access.' }, { status: 403 });
    }
    const target = rows.find((r) => r.email.toLowerCase() === String(b.email).toLowerCase()) || null;
    const allowed = canSaveAccessRule(requesterRole, target ? target.role : null, newRole);
    if (!allowed.ok) {
      return NextResponse.json({ error: 'forbidden', message: allowed.message }, { status: 403 });
    }
    await saveAccessRule(String(b.email), String(b.name || ''), String(b.departments || ''), String(b.projects || ''), newRole);
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('access save failed', err);
    return NextResponse.json({ error: 'failed', message: 'Google Sheets didn’t answer. The rule may or may not have been saved; check the sheet before trying again.' }, { status: 502 });
  }
}
