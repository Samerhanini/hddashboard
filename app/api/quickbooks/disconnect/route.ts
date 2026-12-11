import { NextResponse, type NextRequest } from 'next/server';
import { isQbCompanyKey, qbCompany } from '@/lib/qbCompanies';
import { logActivity } from '@/lib/server/activityLog';
import { bust } from '@/lib/server/cache';
import { qbAdminEmail } from '@/lib/server/qbAdmin';
import { disconnect } from '@/lib/server/quickbooks';

// Settings → Connections → Disconnect (Super Admin / Admin): forget a company's QuickBooks sign-in.
export async function POST(req: NextRequest) {
  const email = await qbAdminEmail();
  if (!email) return NextResponse.json({ error: 'Only Super Admins and Admins can change connections.' }, { status: 403 });
  const co = req.nextUrl.searchParams.get('company');
  if (!isQbCompanyKey(co)) return NextResponse.json({ error: 'Unknown company.' }, { status: 400 });
  try {
    await disconnect(co);
    bust('qb:');
    bust('connections');
    await logActivity(email, 'Connections', [{ target: qbCompany(co).name, change: `disconnected ${qbCompany(co).name} from QuickBooks` }]);
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error('QuickBooks disconnect failed', e instanceof Error ? e.message : e);
    return NextResponse.json({ error: 'Couldn’t disconnect right now. Try again in a minute.' }, { status: 502 });
  }
}
