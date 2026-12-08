import type { Metadata, Viewport } from 'next';
import { redirect } from 'next/navigation';
import { ALLOWED_DOMAIN, auth, authConfigured, GUEST_SIGNIN_PARAMS, signIn, STAFF_SIGNIN_PARAMS } from '@/auth';

export const metadata: Metadata = { title: 'Sign in · Hanini Hub' };

// The dashboard renders at a fixed 1440px viewport (see layout.tsx), but
// that pushes the sign-in button below the fold on a phone — Samer had to
// scroll to find it (Dec 6, 2026). The sign-in page alone uses the device
// width, so the card fits a phone screen with the button visible at once.
// Desktop is unaffected (the card is 380px max, centred either way).
export const viewport: Viewport = { width: 'device-width', initialScale: 1 };

/** Only same-site paths are allowed as the place to return to after signing in. */
function safeReturn(v: string | string[] | undefined): string {
  const s = Array.isArray(v) ? v[0] : v;
  return s && s.startsWith('/') && !s.startsWith('//') && !s.startsWith('/\\') ? s : '/';
}

const ERRORS: Record<string, string> = {
  AccessDenied: `That Google account isn’t on the Hanini Hub access list. Staff: use your @${ALLOWED_DOMAIN} account. Guests: use the email you were invited with, or ask a Hanini admin to add you.`,
  Configuration: 'Sign-in isn’t set up correctly. Ask the site administrator to check the Google sign-in settings.',
};

export default async function SignInPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const returnTo = safeReturn(params.callbackUrl);
  if (authConfigured && (await auth())?.user) redirect(returnTo);
  const error = typeof params.error === 'string' ? ERRORS[params.error] || 'Sign-in didn’t work. Please try again.' : null;

  return (
    <main className="pt-signin">
      <div className="pt-card pt-signin-card">
        <h1 className="pt-signin-title">Hanini Hub</h1>
        <p className="pt-sub">Hub Dashboard for Development, Design, Construction, and Property Management.</p>
        {!authConfigured ? (
          <p className="pt-notice">Sign-in isn’t set up yet. The site stays locked until the Google sign-in settings are added.</p>
        ) : (
          <>
            {error && <p className="pt-signin-error" role="alert">{error}</p>}
            <form action={async () => { 'use server'; await signIn('google', { redirectTo: returnTo }, STAFF_SIGNIN_PARAMS); }}>
              <button type="submit" className="pt-signin-btn">
                <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="#4285F4" d="M22.6 12.2c0-.8-.1-1.5-.2-2.2H12v4.2h5.9a5 5 0 0 1-2.2 3.3v2.7h3.6c2-1.9 3.3-4.7 3.3-8z" /><path fill="#34A853" d="M12 23c3 0 5.5-1 7.3-2.7l-3.6-2.7c-1 .7-2.2 1.1-3.7 1.1-2.9 0-5.3-1.9-6.2-4.5H2.1v2.8A11 11 0 0 0 12 23z" /><path fill="#FBBC05" d="M5.8 14.2a6.6 6.6 0 0 1 0-4.3V7.1H2.1a11 11 0 0 0 0 9.9l3.7-2.8z" /><path fill="#EA4335" d="M12 5.4c1.6 0 3 .6 4.2 1.6l3.1-3.1A11 11 0 0 0 2.1 7.1l3.7 2.8C6.7 7.3 9.1 5.4 12 5.4z" /></svg>
                Sign in with Google
              </button>
            </form>
            <p className="pt-sub pt-signin-note">Use your @{ALLOWED_DOMAIN} account.</p>
            {/* Invited guests (Dec 8, 2026): any Google account on the Settings access list. */}
            <form action={async () => { 'use server'; await signIn('google', { redirectTo: returnTo }, GUEST_SIGNIN_PARAMS); }}>
              <button type="submit" className="pt-signin-guest">Invited guest? Sign in with your Google account</button>
            </form>
          </>
        )}
      </div>
    </main>
  );
}
