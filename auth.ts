import NextAuth from 'next-auth';
import Google from 'next-auth/providers/google';

import { STAFF_DOMAIN } from './lib/staff';

// Google sign-in. Staff: accounts on the company Google Workspace domain
// (hanini.com by default). Invited guests (Dec 8, 2026): any other verified
// Google account whose email is on the Settings access list (Access tab).
// Nobody else; there is no open sign-up.
// Settings come from the environment: AUTH_SECRET, AUTH_GOOGLE_ID, AUTH_GOOGLE_SECRET, AUTH_ALLOWED_DOMAIN.

export const ALLOWED_DOMAIN = STAFF_DOMAIN;

/**
 * Authorization params for the two sign-in buttons (app/signin/page.tsx).
 * Staff: the account chooser limited to the domain (`hd`), plus read-only
 * calendar + directory scopes (calendar, staff photos). Guests: no `hd`, so
 * any Google account can be picked, and only the basic scopes, so Google
 * doesn't ask an outsider for calendar or directory access.
 */
const CALENDAR_SCOPE = 'https://www.googleapis.com/auth/calendar.readonly';
/** Read-only company directory, for staff photos on the avatar icons (lib/server/avatars.ts). */
const DIRECTORY_SCOPE = 'https://www.googleapis.com/auth/directory.readonly';

export const STAFF_SIGNIN_PARAMS: Record<string, string> = {
  hd: STAFF_DOMAIN,
  // 'consent' forces Google to re-show the Allow screen even when the user
  // already granted the basic scopes, so a newly requested scope (calendar)
  // is actually granted instead of silently skipped. 'select_account' keeps
  // the account chooser. Without 'consent', Google reused the old grant and
  // the dashboard never got a token.
  prompt: 'consent select_account',
  scope: `openid email profile ${CALENDAR_SCOPE} ${DIRECTORY_SCOPE}`,
  access_type: 'offline',
};
export const GUEST_SIGNIN_PARAMS: Record<string, string> = {
  prompt: 'select_account',
  scope: 'openid email profile',
};

/** True once the Google sign-in credentials are set. Until then nobody can sign in, so the site stays locked. */
export const authConfigured = !!(process.env.AUTH_SECRET && process.env.AUTH_GOOGLE_ID && process.env.AUTH_GOOGLE_SECRET);

/**
 * The welcome screen reads the signed-in user's own Google Calendar, so sign-in
 * also requests read-only calendar access (offline, so a refresh token is issued
 * on the first consent and the calendar keeps working between sign-ins). The
 * access token lives in the encrypted JWT session and is only read server-side
 * (lib/server/googleCalendar.ts); the app never calls useSession, so it never
 * reaches browser JavaScript.
 */
declare module 'next-auth' {
  interface Session {
    accessToken?: string;
  }
}

declare module '@auth/core/jwt' {
  interface JWT {
    accessToken?: string;
    refreshToken?: string;
    /** Access-token expiry, epoch ms. */
    accessTokenExpires?: number;
  }
}


/** A non-staff account may sign in only when its email is on the access list. Fail closed. */
async function invited(email: string): Promise<boolean> {
  if (!email) return false;
  try {
    // Loaded lazily: proxy.ts imports this file, and the Sheets client is only needed at sign-in.
    const { loadAccessRules } = await import('./lib/server/access');
    const { rows } = await loadAccessRules();
    return rows.some((r) => r.email.trim().toLowerCase() === email);
  } catch (err) {
    console.error('guest sign-in: access list unreadable', err);
    return false;
  }
}

async function refreshAccessToken(token: { refreshToken?: string }): Promise<{
  accessToken?: string;
  accessTokenExpires?: number;
  refreshToken?: string;
} | null> {
  if (!token.refreshToken) return null;
  try {
    const res = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: process.env.AUTH_GOOGLE_ID || '',
        client_secret: process.env.AUTH_GOOGLE_SECRET || '',
        grant_type: 'refresh_token',
        refresh_token: token.refreshToken,
      }),
    });
    const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok || typeof body.access_token !== 'string') return null;
    return {
      accessToken: body.access_token,
      accessTokenExpires:
        Date.now() + (typeof body.expires_in === 'number' ? body.expires_in : 3600) * 1000,
      refreshToken: typeof body.refresh_token === 'string' ? body.refresh_token : undefined,
    };
  } catch {
    return null;
  }
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  providers: [
    Google({
      // Defaults are the guest-safe ones (no `hd`, basic scopes). The staff
      // button passes STAFF_SIGNIN_PARAMS, which override these per sign-in.
      authorization: { params: GUEST_SIGNIN_PARAMS },
    }),
  ],
  pages: { signIn: '/signin', error: '/signin' },
  session: { strategy: 'jwt', maxAge: 30 * 24 * 60 * 60 },
  callbacks: {
    async signIn({ account, profile }) {
      if (account?.provider !== 'google' || !profile) return false;
      if (profile.email_verified !== true) return false;
      const email = String(profile.email || '').trim().toLowerCase();
      const hd = String((profile as { hd?: string }).hd || '').toLowerCase();
      // Staff: a staff-domain email must come from the Workspace itself (hd),
      // never from a consumer Google account that happens to use that address.
      if (email.endsWith('@' + ALLOWED_DOMAIN)) return hd === ALLOWED_DOMAIN;
      // Everyone else: only when invited (on the Settings access list).
      return invited(email);
    },
    async jwt({ token, account }) {
      if (account) {
        // Fresh sign-in: store the tokens Google just issued.
        token.accessToken = account.access_token;
        if (account.refresh_token) token.refreshToken = account.refresh_token;
        token.accessTokenExpires = account.expires_at ? account.expires_at * 1000 : 0;
        return token;
      }
      // Still valid: nothing to do.
      if (token.accessToken && token.accessTokenExpires && Date.now() < token.accessTokenExpires - 60_000) {
        return token;
      }
      // Expired (or signed in before the calendar scope existed): refresh if we can.
      // Without a refresh token the calendar stays unavailable until the next sign-in.
      const next = await refreshAccessToken(token);
      if (!next) return token;
      token.accessToken = next.accessToken;
      token.accessTokenExpires = next.accessTokenExpires;
      if (next.refreshToken) token.refreshToken = next.refreshToken;
      return token;
    },
    async session({ session, token }) {
      session.accessToken = token.accessToken;
      return session;
    },
  },
});
