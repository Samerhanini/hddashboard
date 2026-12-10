import { NextResponse } from 'next/server';
import { auth } from '@/auth';
import { canManageAccessRole, loadAccessRules, roleFor } from '@/lib/server/access';
import { loadActivity } from '@/lib/server/activityLog';
import { requireSession } from '@/lib/server/session';

// Settings → Activity: who changed access, features or agenda settings, newest
// first. Super Admin / Admin only. Never cached.

export async function GET() {
  const denied = await requireSession();
  if (denied) return denied;
  try {
    const session = await auth();
    const email = (session?.user?.email || '').toLowerCase();
    const { rows: access } = await loadAccessRules();
    if (!canManageAccessRole(roleFor(email, access))) {
      return NextResponse.json({ error: 'forbidden', message: 'Only Super Admins and Admins can see the activity log.' }, { status: 403 });
    }
    return NextResponse.json({ rows: await loadActivity(), source: 'live' }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    console.error('activity load failed', err);
    return NextResponse.json({ error: 'failed', message: 'Google Sheets didn’t answer. Try again in a moment.' }, { status: 502 });
  }
}
