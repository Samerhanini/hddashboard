import { headers } from 'next/headers';
import { getToken } from 'next-auth/jwt';
import { refreshAccessToken } from '@/auth';

// The signed-in person's own Google token, read straight from the encrypted
// session cookie on the server (Dec 8, 2026). It is deliberately NOT put on
// the session object: /api/auth/session returns that object to the browser,
// and the token now carries the Drive scope. Refreshes an expired token with
// the stored refresh token (the refreshed token is used for this request
// only; the cookie keeps refreshing through auth.ts as before).

export interface UserGoogleAccess {
  token: string;
  /** Scopes granted at sign-in, space-separated ('' for sessions from before Dec 8, 2026). */
  scope: string;
}

export async function userGoogleAccess(): Promise<UserGoogleAccess | null> {
  try {
    const h = await headers();
    // On https (production) Auth.js names the cookie "__Secure-authjs.session-token";
    // getToken looks for the plain name unless told otherwise.
    const secureCookie = (h.get('cookie') || '').includes('__Secure-authjs.session-token');
    const jwt = await getToken({ req: { headers: h }, secret: process.env.AUTH_SECRET, secureCookie });
    if (!jwt) return null;
    const scope = typeof jwt.scope === 'string' ? jwt.scope : '';
    const exp = typeof jwt.accessTokenExpires === 'number' ? jwt.accessTokenExpires : 0;
    if (typeof jwt.accessToken === 'string' && jwt.accessToken && Date.now() < exp - 60_000) {
      return { token: jwt.accessToken, scope };
    }
    const next = await refreshAccessToken({ refreshToken: typeof jwt.refreshToken === 'string' ? jwt.refreshToken : undefined });
    return next?.accessToken ? { token: next.accessToken, scope } : null;
  } catch (err) {
    console.warn('userGoogleAccess: could not read the session token', err instanceof Error ? err.message : err);
    return null;
  }
}

/** True when the person's sign-in granted the given scope. */
export const hasScope = (a: UserGoogleAccess | null, scope: string): boolean =>
  !!a && a.scope.split(/\s+/).includes(scope);
