import { NextResponse } from 'next/server';
import { auth } from '@/auth';
import { canManageAccessRole, loadAccessRules, roleFor } from '@/lib/server/access';
import { loadRecurringJobs } from '@/lib/server/recurring';
import { requireSession } from '@/lib/server/session';

// Settings → Recurring: the Hub's scheduled recurring jobs (Vercel Cron).
// Super Admin / Admin only. Read only.
export async function GET() {
  const denied = await requireSession();
  if (denied) return denied;
  try {
    const session = await auth();
    const email = (session?.user?.email || '').toLowerCase();
    const { rows: access } = await loadAccessRules().catch(() => ({ rows: [] }));
    if (!canManageAccessRole(roleFor(email, access))) {
      return NextResponse.json({ error: 'forbidden', message: 'Only Super Admins and Admins can see recurring jobs.' }, { status: 403 });
    }
    const rows = await loadRecurringJobs();
    return NextResponse.json({ rows, source: 'live', asOf: new Date().toISOString() }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    console.error('recurring jobs check failed', err);
    return NextResponse.json({ error: 'failed', message: 'Couldn’t load the recurring jobs. Try again in a moment.' }, { status: 502 });
  }
}
