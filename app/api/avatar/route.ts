import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { requireSession } from '@/lib/server/session';
import { staffPhoto } from '@/lib/server/avatars';

// GET /api/avatar?email=name@hanini.com -> the person's photo bytes, or 404
// (the Avatar component then shows initials). Signed-in staff only; the image
// is marked private so shared caches never keep it.
export async function GET(req: NextRequest) {
  const denied = await requireSession();
  if (denied) return denied;
  const email = req.nextUrl.searchParams.get('email') || '';
  const photo = await staffPhoto(email);
  if (!photo) return new NextResponse(null, { status: 404, headers: { 'Cache-Control': 'private, max-age=3600' } });
  return new NextResponse(photo.bytes, {
    headers: {
      'Content-Type': photo.type,
      'Cache-Control': 'private, max-age=86400',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
