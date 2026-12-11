import { NextResponse, type NextRequest } from 'next/server';
import { requireSession } from '@/lib/server/session';
import { badInput } from '@/lib/server/respond';
import { listCrmContacts } from '@/lib/server/zohoCrm';
import { loadContactEmails } from '@/lib/server/gmailActivity';
import { MOCK_CONTACT_ISSUES } from '@/lib/server/contactIssues';

// GET /api/contact-activity?email=<email>: recent activity for one People
// contact (Dec 10, 2026 pilot). The email must belong to a contact in the
// live Zoho list, otherwise the request is rejected. Emails come from the
// signed-in user's own Gmail (latest 5 where the contact is sender or
// recipient); answers source 'unavailable' when the sign-in has no Gmail
// token yet. Calls are always [] — no calls are logged in Zoho for any
// contact. Issues are MOCK data for the pilot (lib/server/contactIssues.ts).
// Read-only: no Gmail sends, no Zoho writes. Never cached.
const EMAIL = /^[^\s@,]+@[^@\s,]+\.[^@\s,]+$/;

export async function GET(req: NextRequest) {
  const denied = await requireSession();
  if (denied) return denied;
  const email = (req.nextUrl.searchParams.get('email') || '').trim().toLowerCase();
  if (!EMAIL.test(email)) return badInput('Give a valid email address.');
  try {
    const contacts = await listCrmContacts();
    const known = contacts.rows.some((c) => (c.email || '').trim().toLowerCase() === email);
    if (!known) return badInput('That email isn’t a People contact.');
    const { emails, source } = await loadContactEmails(email);
    return NextResponse.json(
      { email, emails, calls: [], issues: MOCK_CONTACT_ISSUES, source },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (err) {
    console.error('contact activity failed', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'Could not load activity for this contact.' }, { status: 502 });
  }
}
