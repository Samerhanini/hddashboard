import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { requireSession } from '@/lib/server/session';
import { staffPhoto } from '@/lib/server/avatars';

// GET /api/avatar?email=name@hanini.com -> the person's photo bytes; 404 when
// they have no photo (the Avatar component then shows initials); 503 with a
// short reason when the lookup failed right now (not cached, so signing in
// again or enabling the API takes effect at once). Signed-in staff only; the
// image is marked private so shared caches never keep it.
export async function GET(req: NextRequest) {
  const denied = await requireSession();
  if (denied) return denied;
  const email = req.nextUrl.searchParams.get('email') || '';
  const { photo, error } = await staffPhoto(email);
  if (error) return NextResponse.json({ error }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
  if (!photo) return new NextResponse(null, { status: 404, headers: { 'Cache-Control': 'private, max-age=3600' } });
  return new NextResponse(photo.bytes, {
    headers: {
      'Content-Type': photo.type,
      'Cache-Control': 'private, max-age=86400',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
