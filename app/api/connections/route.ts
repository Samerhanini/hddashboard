import { NextResponse } from 'next/server';
import { auth } from '@/auth';
import { canManageAccessRole, loadAccessRules, roleFor } from '@/lib/server/access';
import { loadConnections } from '@/lib/server/connections';
import { requireSession } from '@/lib/server/session';

// Settings → Connections: whether Zoho, the Google sheets, QuickBooks and
// AppFolio are answering. Super Admin / Admin only. Read only.

export async function GET() {
  const denied = await requireSession();
  if (denied) return denied;
  try {
    const session = await auth();
    const email = (session?.user?.email || '').toLowerCase();
    const { rows: access } = await loadAccessRules().catch(() => ({ rows: [] }));
    if (!canManageAccessRole(roleFor(email, access))) {
      return NextResponse.json({ error: 'forbidden', message: 'Only Super Admins and Admins can see connections.' }, { status: 403 });
    }
    const rows = await loadConnections();
    return NextResponse.json({ rows, source: 'live', asOf: new Date().toISOString() }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    console.error('connections check failed', err);
    return NextResponse.json({ error: 'failed', message: 'Couldn’t check the connections. Try again in a moment.' }, { status: 502 });
  }
}
