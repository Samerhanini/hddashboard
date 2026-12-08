import { NextResponse } from 'next/server';
import { auth } from './auth';
import { GUEST_DENIED_MESSAGE, guestMayCall, isStaffEmail } from './lib/staff';

// The matrix sheet's CRM panel calls /api/crm/contacts with a shared secret instead of a
// session. The route checks the key again (second line of defence); this just lets the
// request reach it. Fail closed: no key configured, no key accepted.
function sheetApiKeyOk(req: Request): boolean {
  const key = (process.env.CRM_SHEET_API_KEY || '').trim();
  if (!key) return false;
  return req.headers.get('x-api-key') === key;
}

// Vercel Cron signs its calls with CRON_SECRET; the route checks it again. Fail closed.
function cronOk(req: Request): boolean {
  const secret = (process.env.CRON_SECRET || '').trim();
  return !!secret && req.headers.get('authorization') === `Bearer ${secret}`;
}

// Every page and API route needs a signed-in session: staff (@hanini.com) or an
// invited guest on the Settings access list (auth.ts decides who may sign in).
// Pages redirect to /signin; API routes answer 401 so the page can show "sign in again".
export const proxy = auth((req) => {
  // Preview as is view only: a write carrying the preview header never
  // reaches a route (the routes that read it also check the requester is an admin).
  if (req.headers.get('x-preview-as') && req.method !== 'GET' && req.method !== 'HEAD') {
    return NextResponse.json({ error: 'preview', message: 'Preview is view only. Exit preview to make changes.' }, { status: 403 });
  }
  if (req.auth) {
    // Invited guests (outside the staff domain) reach only a short list of
    // read routes; the routes check their access row again (lib/server/guest.ts).
    const email = req.auth.user?.email;
    if (email && !isStaffEmail(email) && req.nextUrl.pathname.startsWith('/api/') && !guestMayCall(req.nextUrl.pathname, req.method)) {
      return NextResponse.json({ error: 'forbidden', message: GUEST_DENIED_MESSAGE }, { status: 403 });
    }
    return NextResponse.next();
  }
  const { pathname, search } = req.nextUrl;
  if (pathname === '/api/crm/contacts' && sheetApiKeyOk(req)) return NextResponse.next();
  if (pathname.startsWith('/api/cron/') && cronOk(req)) return NextResponse.next();
  if (pathname.startsWith('/api/')) {
    return NextResponse.json({ error: 'Your session has ended. Reload the page to sign in again.' }, { status: 401 });
  }
  const url = new URL('/signin', req.nextUrl.origin);
  if (pathname !== '/') url.searchParams.set('callbackUrl', pathname + search);
  return NextResponse.redirect(url);
});

export const config = {
  // Everything except the sign-in page, Auth.js's own routes and static files.
  matcher: ['/((?!signin|api/auth|_next/static|_next/image|favicon.ico|apple-icon.png|icon.png|hanini-wordmark.png|brands/|robots.txt|manifest.webmanifest).*)'],
};
