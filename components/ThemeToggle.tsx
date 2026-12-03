'use client';

import { useEffect, useState } from 'react';

/** localStorage key for the light/dark choice; read before paint by the script in app/layout.tsx. */
export const THEME_KEY = 'pt-theme';

/** Light/dark switch. Sets <html data-theme> and remembers the choice in this browser. */
export default function ThemeToggle() {
  const [dark, setDark] = useState(false);
  useEffect(() => { setDark(document.documentElement.dataset.theme === 'dark'); }, []);

  const toggle = () => {
    const next = !dark;
    setDark(next);
    if (next) document.documentElement.dataset.theme = 'dark';
    else delete document.documentElement.dataset.theme;
    try { localStorage.setItem(THEME_KEY, next ? 'dark' : 'light'); } catch { /* storage blocked */ }
  };

  const label = dark ? 'Switch to light mode' : 'Switch to dark mode';
  return (
    <button type="button" className="pt-theme-toggle" aria-label={label} title={label} aria-pressed={dark} onClick={toggle}>
      {dark ? (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4" /><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4" /></svg>
      ) : (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z" /></svg>
      )}
    </button>
  );
}
