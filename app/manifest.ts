import type { MetadataRoute } from 'next';

// Installable app manifest: Chrome/Edge on Windows and ChromeOS offer "Install Hanini"
// and open it in its own window; iPhone "Add to Home Screen" uses it too.
// Next.js serves this at /manifest.webmanifest and links it automatically.
// Chrome's install check needs name, start_url, display and a 192px + 512px icon;
// no service worker is needed, so nothing (and no signed-in data) is cached offline.
// The icon files are excluded from sign-in in proxy.ts so the browser can fetch them.
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/',
    name: 'Hanini',
    short_name: 'Hanini',
    description: 'Hanini Hub — projects, schedules, finance, meetings and weekly agendas.',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    background_color: '#faf9f7',
    theme_color: '#2f6fbd',
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icons/maskable-192.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
      { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
