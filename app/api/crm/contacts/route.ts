import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';
import { searchCrmContacts, createCrmContact } from '@/lib/server/zohoCrm';
import { badInput, rowsResponse } from '@/lib/server/respond';
import { hasSheetApiKey, requireSession } from '@/lib/server/session';
import { isValid } from '@/lib/validate';

export async function GET(req: NextRequest) {
  const q = (req.nextUrl.searchParams.get('q') || '').trim();
  if (!isValid('crmq', q)) return badInput('Type at least 2 letters (letters, numbers, spaces, . @ - only).');
  // The matrix sheet's CRM panel authenticates with a shared secret, not a session.
  if (hasSheetApiKey(req)) {
    try {
      const data = await searchCrmContacts(q);
      return NextResponse.json(data, { headers: { 'Cache-Control': 'private, max-age=300' } });
    } catch (err) {
      console.error('Zoho CRM contacts failed', err);
      return NextResponse.json({ error: 'Could not load Zoho CRM contacts.' }, { status: 502 });
    }
  }
  return rowsResponse('Zoho CRM contacts', () => searchCrmContacts(q));
}

// Names for the create call: letters, numbers, spaces, . @ - and apostrophe, up to 40 chars.
const NAME = /^[\p{L}\p{M}\p{N} .@'-]{1,40}$/u;

/**
 * Create one CRM contact (first + last name only). Used by the matrix sheet's CRM panel;
 * every create is one explicit click in the sheet, never automatic. Needs
 * ZohoCRM.modules.contacts.CREATE on the dashboard's Zoho token.
 */
export async function POST(req: NextRequest) {
  if (!hasSheetApiKey(req)) {
    const denied = await requireSession();
    if (denied) return denied;
  }
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return badInput('Send a JSON body with firstName and lastName.');
  }
  const first = typeof (body as { firstName?: unknown })?.firstName === 'string' ? ((body as { firstName: string }).firstName || '').trim() : '';
  const last = typeof (body as { lastName?: unknown })?.lastName === 'string' ? ((body as { lastName: string }).lastName || '').trim() : '';
  if (!last || !NAME.test(last)) return badInput('A last name is required (letters, numbers, spaces, . @ - and apostrophe, up to 40 characters).');
  if (first && !NAME.test(first)) return badInput('The first name may only contain letters, numbers, spaces, . @ - and apostrophe, up to 40 characters.');
  try {
    const contact = await createCrmContact(first, last);
    return NextResponse.json({ ok: true, contact }, { status: 201 });
  } catch (err) {
    console.error('Zoho CRM contact create failed', err);
    return NextResponse.json({ error: 'Could not create the contact in Zoho CRM.' }, { status: 502 });
  }
}
