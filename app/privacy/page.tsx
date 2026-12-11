import type { Metadata, Viewport } from 'next';

export const metadata: Metadata = { title: 'Privacy Policy · Hanini Hub' };

// Public page (see proxy.ts): Intuit and anyone else must be able to read
// it without signing in, so it uses the device width like /signin.
export const viewport: Viewport = { width: 'device-width', initialScale: 1 };

export default function PrivacyPage() {
  return (
    <main className="pt-legal-doc">
      <div className="pt-legal-doc-inner">
        <h1>Privacy Policy</h1>
        <p className="pt-legal-sub">Hanini Hub · Last updated December 11, 2026</p>
        <p>
          Hanini Hub is an internal dashboard for Hanini Group staff. It brings together the
          company&apos;s project, finance and property information in one place. Only people
          with an authorised company Google account can sign in.
        </p>
        <h2>What data the Hub reads</h2>
        <p>The Hub reads company data from the services the company already uses:</p>
        <ul>
          <li>Zoho Projects and Zoho CRM — projects, tasks, phases and contacts.</li>
          <li>Google Workspace — calendar events and meeting notes, and Gmail messages for the contact activity view.</li>
          <li>AppFolio — property, rent roll, lease and work order information.</li>
          <li>QuickBooks Online — sales and accounts receivable figures.</li>
        </ul>
        <h2>How the data is used</h2>
        <p>
          The data is shown only to signed-in company staff, for running the company&apos;s
          development, design, construction and property management work. The Hub does not
          sell company data and does not share it with anyone outside the company, except the
          service providers that host and run it (Vercel, Google, Zoho and Intuit) under their
          own terms.
        </p>
        <h2>Your account</h2>
        <p>
          Sign-in is by company Google account. Do not share your account with anyone else.
          If you leave the company, or your access should end, tell the administrator so your
          access can be removed.
        </p>
        <h2>Questions</h2>
        <p>Contact Samer Hanini, Hanini Group, at samer@hanini.com.</p>
        <p className="pt-legal-note">
          This policy is a starting template for an internal company tool. Have counsel review
          it before relying on it.
        </p>
      </div>
    </main>
  );
}
