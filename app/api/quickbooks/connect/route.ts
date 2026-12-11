import { NextResponse, type NextRequest } from 'next/server';
import { isQbCompanyKey } from '@/lib/qbCompanies';
import { kvConfigured } from '@/lib/server/env';
import { qbAdminEmail, qbRedirectUri, qbResultPage } from '@/lib/server/qbAdmin';
import { qboAppReady, startConnect } from '@/lib/server/quickbooks';

// Settings → Connections → Connect (Super Admin / Admin): send the browser to QuickBooks to pick
// the company. Asks for accounting access; the hub only ever reads.
export async function GET(req: NextRequest) {
  const email = await qbAdminEmail();
  if (!email) return qbResultPage(false, 'Only Super Admins and Admins can connect QuickBooks.');
  const co = req.nextUrl.searchParams.get('company');
  if (!isQbCompanyKey(co)) return qbResultPage(false, 'Unknown company.');
  if (!qboAppReady()) return qbResultPage(false, 'The hub’s QuickBooks app isn’t set up on the server yet.');
  if (!kvConfigured()) return qbResultPage(false, 'The hub’s token storage isn’t set up on the server.');
  try {
    return NextResponse.redirect(await startConnect(co, email, qbRedirectUri(req)));
  } catch (e) {
    console.error('QuickBooks connect failed', e instanceof Error ? e.message : e);
    return qbResultPage(false, 'Couldn’t start the QuickBooks sign-in. Try again in a minute.');
  }
}
