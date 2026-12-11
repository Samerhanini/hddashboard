import type { Metadata, Viewport } from 'next';

export const metadata: Metadata = { title: 'Terms of Use · Hanini Hub' };

// Public page (see proxy.ts): Intuit and anyone else must be able to read
// it without signing in, so it uses the device width like /signin.
export const viewport: Viewport = { width: 'device-width', initialScale: 1 };

export default function TermsPage() {
  return (
    <main className="pt-legal-doc">
      <div className="pt-legal-doc-inner">
        <h1>Terms of Use</h1>
        <p className="pt-legal-sub">Hanini Hub · Last updated December 11, 2026</p>
        <p>
          Hanini Hub is an internal dashboard for Hanini Group. These terms cover its use by
          the company&apos;s staff and authorised collaborators.
        </p>
        <h2>Who may use it</h2>
        <p>
          Only people the company has authorised may use the Hub, and only with their own
          company Google account. Do not share your account, and do not let anyone else use
          the Hub under your sign-in.
        </p>
        <h2>Company information</h2>
        <p>
          The Hub shows company project, financial and property information. Keep it inside
          the company. Do not copy, forward or publish Hub data outside the company without
          permission, and do not use it for anything other than company work.
        </p>
        <h2>Acceptable use</h2>
        <p>
          Do not try to break, bypass or misuse the Hub, its sign-in, or the services it
          connects to. Do not upload anything unlawful, and do not use the Hub to harm the
          company, its staff, or anyone else.
        </p>
        <h2>Availability</h2>
        <p>
          The Hub is provided as is for internal use. The company may change, suspend or end
          access at any time. The Hub is a working tool, not a record of account — always
          check the underlying system (Zoho, QuickBooks, AppFolio) before relying on a figure.
        </p>
        <h2>Questions</h2>
        <p>Contact Samer Hanini, Hanini Group, at samer@hanini.com.</p>
        <p className="pt-legal-note">
          These terms are a starting template for an internal company tool. Have counsel review
          them before relying on them.
        </p>
      </div>
    </main>
  );
}
