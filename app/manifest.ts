import type { MetadataRoute } from 'next';

// Home-screen / mobile shortcut manifest for the dashboard (was 'hanini').
// Next.js serves this at /manifest.webmanifest and links it automatically.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Hanini Base',
    short_name: 'Hanini Base',
    description: 'Hanini Base — projects, schedules, finance, meetings and weekly agendas.',
    start_url: '/',
    display: 'standalone',
    background_color: '#faf9f7',
    theme_color: '#2f6fbd',
    icons: [
      { src: '/icon.png', sizes: '512x512', type: 'image/png' },
      { src: '/apple-icon.png', sizes: '180x180', type: 'image/png' },
    ],
  };
}
