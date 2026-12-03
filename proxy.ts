import { NextResponse } from 'next/server';
import { auth } from './auth';
import { cronAuthorized } from './lib/server/session';

// The matrix sheet's CRM panel calls /api/crm/contacts with a shared secret instead of a
// session. The route checks the key again (second line of defence); this just lets the
// request reach it. Fail closed: no key configured, no key accepted.
function sheetApiKeyOk(req: Request): boolean {
  const key = (process.env.CRM_SHEET_API_KEY || '').trim();
  if (!key) return false;
  return req.headers.get('x-api-key') === key;
}

// Every page and API route needs a signed-in @hanini.com session.
// Pages redirect to /signin; API routes answer 401 so the page can show "sign in again".
export const proxy = auth((req) => {
  if (req.auth) return NextResponse.next();
  const { pathname, search } = req.nextUrl;
  if (pathname === '/api/crm/contacts' && sheetApiKeyOk(req)) return NextResponse.next();
  // Vercel Cron carries its own secret instead of a session (the route checks it again).
  if (pathname.startsWith('/api/cron/') && cronAuthorized(req)) return NextResponse.next();
  if (pathname.startsWith('/api/')) {
    return NextResponse.json({ error: 'Your session has ended. Reload the page to sign in again.' }, { status: 401 });
  }
  const url = new URL('/signin', req.nextUrl.origin);
  if (pathname !== '/') url.searchParams.set('callbackUrl', pathname + search);
  return NextResponse.redirect(url);
});

export const config = {
  // Everything except the sign-in page, Auth.js's own routes and static files.
  matcher: ['/((?!signin|api/auth|_next/static|_next/image|favicon.ico|apple-icon.png|icon.png|robots.txt).*)'],
};
