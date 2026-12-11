import NextAuth from 'next-auth';
import Google from 'next-auth/providers/google';

// Google sign-in, limited to the group's Google Workspace domains: the main
// domain (AUTH_ALLOWED_DOMAIN, hanini.com by default) plus the group companies
// (AUTH_EXTRA_DOMAINS, comma-separated; default Brick Studios, UrbanCore
// Builders and Skye Property Management). Dec 8, 2026: added the group companies.
// Settings come from the environment: AUTH_SECRET, AUTH_GOOGLE_ID, AUTH_GOOGLE_SECRET, AUTH_ALLOWED_DOMAIN, AUTH_EXTRA_DOMAINS.

export const ALLOWED_DOMAIN = (process.env.AUTH_ALLOWED_DOMAIN || 'hanini.com').trim().toLowerCase();

/** Every domain whose Workspace accounts may sign in; the main domain first. */
export const ALLOWED_DOMAINS: string[] = [...new Set([
  ALLOWED_DOMAIN,
  ...(process.env.AUTH_EXTRA_DOMAINS ?? 'brick-studios.com,ubuilders.com,skyemanage.com')
    .split(',').map((d) => d.trim().toLowerCase()).filter(Boolean),
])];

/** True once the Google sign-in credentials are set. Until then nobody can sign in, so the site stays locked. */
export const authConfigured = !!(process.env.AUTH_SECRET && process.env.AUTH_GOOGLE_ID && process.env.AUTH_GOOGLE_SECRET);

/**
 * The welcome screen reads the signed-in user's own Google Calendar, so sign-in
 * also requests read-only calendar access (offline, so a refresh token is issued
 * on the first consent and the calendar keeps working between sign-ins). The
 * access token lives in the encrypted JWT cookie and is only read server-side
 * (lib/server/userGoogle.ts); it is not on the session object.
 *
 * The People page's contact cards (Dec 10, 2026) read the signed-in user's own
 * Gmail the same way (lib/server/gmailActivity.ts): GMAIL_SCOPE below. Sessions
 * from before it was added need one sign-out/sign-in to grant it.
 */
declare module '@auth/core/jwt' {
  interface JWT {
    accessToken?: string;
    refreshToken?: string;
    /** Access-token expiry, epoch ms. */
    accessTokenExpires?: number;
    /** Scopes Google granted at sign-in (space-separated). */
    scope?: string;
  }
}

const CALENDAR_SCOPE = 'https://www.googleapis.com/auth/calendar.readonly';
/**
 * Two-way calendar on the Tier 3 Meetings page (Dec 9, 2026, Aldeeri's go-ahead):
 * create, edit, delete and RSVP to events on the signed-in person's own calendar.
 * Sessions from before this need one sign-out/sign-in to grant it.
 */
export const CALENDAR_EVENTS_SCOPE = 'https://www.googleapis.com/auth/calendar.events';
/** Read-only Gmail, for the recent emails on a People contact card (Dec 10, 2026). */
export const GMAIL_SCOPE = 'https://www.googleapis.com/auth/gmail.readonly';
/** Read-only company directory, for staff photos on the avatar icons (lib/server/avatars.ts). */
const DIRECTORY_SCOPE = 'https://www.googleapis.com/auth/directory.readonly';
/**
 * Drive, so a saved NDA/LOI is created as the signed-in person inside the
 * project's own Drive folder, using the access they already have there
 * (lib/server/legalSaved.ts). The full drive scope is needed: drive.file
 * can't write into folders the app didn't create. Only used server-side.
 */
export const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive';

export async function refreshAccessToken(token: { refreshToken?: string }): Promise<{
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
      // `hd` narrows Google's account chooser: to our domain when there is only
      // one, otherwise to Workspace accounts ('*'). The signIn check enforces the list.
      authorization: {
        params: {
          hd: ALLOWED_DOMAINS.length === 1 ? ALLOWED_DOMAIN : '*',
          // 'consent' forces Google to re-show the Allow screen even when the
          // user already granted the basic scopes, so a newly requested scope
          // (calendar) is actually granted instead of silently skipped.
          // 'select_account' keeps the account chooser. Without 'consent',
          // Google reused the old grant and the dashboard never got a token.
          prompt: 'consent select_account',
          scope: `openid email profile ${CALENDAR_SCOPE} ${CALENDAR_EVENTS_SCOPE} ${DIRECTORY_SCOPE} ${DRIVE_SCOPE} ${GMAIL_SCOPE}`,
          access_type: 'offline',
        },
      },
    }),
  ],
  pages: { signIn: '/signin', error: '/signin' },
  session: { strategy: 'jwt', maxAge: 30 * 24 * 60 * 60 },
  callbacks: {
    signIn({ account, profile }) {
      if (account?.provider !== 'google' || !profile) return false;
      const email = String(profile.email || '').toLowerCase();
      const hd = String((profile as { hd?: string }).hd || '').toLowerCase();
      const domain = email.slice(email.lastIndexOf('@') + 1);
      // The email's domain must be on the list, and the account must be a
      // Workspace account (hd) of a listed domain — never a consumer Google
      // account that happens to use a company address.
      return profile.email_verified === true && email.includes('@') && ALLOWED_DOMAINS.includes(domain) && ALLOWED_DOMAINS.includes(hd);
    },
    async jwt({ token, account }) {
      if (account) {
        // Fresh sign-in: store the tokens Google just issued.
        token.accessToken = account.access_token;
        if (account.refresh_token) token.refreshToken = account.refresh_token;
        token.accessTokenExpires = account.expires_at ? account.expires_at * 1000 : 0;
        token.scope = typeof account.scope === 'string' ? account.scope : '';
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
    // The Google token stays in the encrypted cookie and is read server-side
    // by lib/server/userGoogle.ts. It is not copied onto the session, which
    // /api/auth/session hands to the browser.
    async session({ session }) {
      return session;
    },
  },
});
