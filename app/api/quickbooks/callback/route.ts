import type { NextRequest } from 'next/server';
import { bust } from '@/lib/server/cache';
import { qbCompany } from '@/lib/qbCompanies';
import { logActivity } from '@/lib/server/activityLog';
import { qbAdminEmail, qbRedirectUri, qbResultPage } from '@/lib/server/qbAdmin';
import { finishConnect } from '@/lib/server/quickbooks';

// QuickBooks sends the browser back here after the company is picked.
export async function GET(req: NextRequest) {
  const email = await qbAdminEmail();
  if (!email) return qbResultPage(false, 'Only Super Admins and Admins can connect QuickBooks.');
  const q = req.nextUrl.searchParams;
  if (q.get('error')) return qbResultPage(false, 'QuickBooks sign-in was cancelled.');
  const code = q.get('code') || '', state = q.get('state') || '', realmId = q.get('realmId') || '';
  if (!code || !state) return qbResultPage(false, 'QuickBooks didn’t send the sign-in back. Start again from Settings.');
  try {
    const { co, companyName } = await finishConnect(state, code, realmId, email, qbRedirectUri(req));
    bust('qb:');
    bust('connections');
    const label = qbCompany(co).name;
    await logActivity(email, 'Connections', [{ target: label, change: `connected ${label} to QuickBooks${companyName ? ` (${companyName})` : ''}` }]);
    return qbResultPage(true, `${label} is connected to QuickBooks${companyName ? ` (${companyName})` : ''}. The hub reads it, and never changes anything in QuickBooks.`);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error('QuickBooks callback failed', msg);
    return qbResultPage(false, /^(This|That|Unknown|QuickBooks didn)/.test(msg) ? msg : 'QuickBooks didn’t accept the sign-in. Start again from Settings.');
  }
}
