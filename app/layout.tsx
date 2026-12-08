import type { Metadata, Viewport } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Hanini Hub',
  description: 'Hanini Hub — projects, schedules, finance, meetings and weekly agendas.',
  applicationName: 'Hanini Hub',
  // iPhone "Add to Home Screen": open full screen like an app, named Hanini.
  appleWebApp: { capable: true, title: 'Hanini', statusBarStyle: 'default' },
  robots: { index: false, follow: false },
};

// Phones render the dashboard at a fixed desktop width and shrink it to
// fit, instead of reflowing: the layout viewport is 1440px (sidebar 224 +
// main content incl. the 1080px roster table), so the whole dashboard is
// visible at once and pinch-zoom still works. Desktop browsers ignore the
// viewport width, so nothing changes there. (Full-size scroll-sideways was
// tried Nov 28 and Samer went back to zoomed-out the same morning.)
export const viewport: Viewport = {
  width: 1440,
  // Title bar colour of the installed app window (matches the manifest).
  themeColor: '#2f6fbd',
};

/** Must match THEME_KEY in components/ThemeToggle.tsx. */
const THEME_SCRIPT = "try{if(localStorage.getItem('pt-theme')==='dark')document.documentElement.dataset.theme='dark'}catch(e){}";

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // suppressHydrationWarning: the script below sets data-theme before React hydrates.
    <html lang="en" suppressHydrationWarning>
      <head>
        {/* Apply the saved light/dark choice before first paint, so dark mode doesn't flash white. */}
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
