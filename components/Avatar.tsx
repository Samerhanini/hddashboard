'use client';

import { useState } from 'react';

// Round staff avatar: the person's Google Workspace photo, served through
// /api/avatar (never a Google URL in the browser), or their initials when there
// is no photo. Non-staff emails come back 404 and show initials too.

const COLORS = ['#2f6fbd', '#d9822b', '#800020', '#3d9970', '#6b5bb5', '#a1662f'];

function initials(name: string, email: string): string {
  const words = (name || email.split('@')[0] || '').replace(/[._-]+/g, ' ').trim().split(/\s+/).filter(Boolean);
  if (!words.length) return '?';
  const first = words[0][0] || '';
  const last = words.length > 1 ? words[words.length - 1][0] || '' : '';
  return (first + last).toUpperCase();
}

function colorFor(key: string): string {
  let h = 0;
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) >>> 0;
  return COLORS[h % COLORS.length];
}

export default function Avatar({ email, name, size = 28 }: { email?: string; name?: string; size?: number }) {
  const e = (email || '').trim().toLowerCase();
  const n = (name || '').trim();
  const [failed, setFailed] = useState(false);
  const showPhoto = !!e && e.includes('@') && !failed;
  const label = n || e;
  return (
    <span className="pt-avatar" title={label || undefined} aria-hidden="true"
      style={{ width: size, height: size, fontSize: Math.round(size * 0.4), background: showPhoto ? undefined : colorFor(e || n) }}>
      {showPhoto
        // eslint-disable-next-line @next/next/no-img-element
        ? <img src={'/api/avatar?v=2&email=' + encodeURIComponent(e)} alt="" width={size} height={size} loading="lazy" onError={() => setFailed(true)} />
        : initials(n, e)}
    </span>
  );
}
