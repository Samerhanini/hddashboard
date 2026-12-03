import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { auth } from '@/auth';

/**
 * Second line of defence behind proxy.ts: every API route checks the session itself, so a
 * matcher mistake in proxy.ts can never expose data. Returns a 401 response when signed out.
 */
export async function requireSession(): Promise<NextResponse | null> {
  const session = await auth();
  if (session?.user?.email) return null;
  return NextResponse.json({ error: 'Your session has ended. Reload the page to sign in again.' }, { status: 401 });
}

/**
 * The matrix sheet's CRM panel calls /api/crm/contacts with a shared secret instead of a
 * session. Only that route accepts it (proxy.ts lets it through, the route checks it too).
 * Fail closed: no key configured, no key accepted.
 */
export function hasSheetApiKey(req: NextRequest): boolean {
  const key = (process.env.CRM_SHEET_API_KEY || '').trim();
  if (!key) return false;
  return req.headers.get('x-api-key') === key;
}
