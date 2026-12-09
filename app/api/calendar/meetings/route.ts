import { NextResponse, type NextRequest } from 'next/server';
import { requireFeature } from '@/lib/server/features';
import { loadMyMeetings } from '@/lib/server/googleCalendar';

// GET ?from=YYYY-MM-DD&days=7: the meetings on the signed-in person's own
// calendar (the Tier 3 Meetings page). Answers source 'unavailable' when the
// person's Google sign-in has no calendar access yet. Never cached.
const YMD = /^\d{4}-\d{2}-\d{2}$/;

export async function GET(req: NextRequest) {
  const denied = await requireFeature('dept-meetings');
  if (denied) return denied;
  const from = req.nextUrl.searchParams.get('from') || '';
  const days = Number(req.nextUrl.searchParams.get('days') || '7');
  if (!YMD.test(from) || !Number.isFinite(Date.parse(from))) return NextResponse.json({ error: 'Pick a valid week.' }, { status: 400 });
  if (!Number.isInteger(days) || days < 1 || days > 42) return NextResponse.json({ error: 'Pick 1 to 42 days.' }, { status: 400 });
  try {
    return NextResponse.json(await loadMyMeetings(from, days), { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    console.error('my meetings failed', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'Could not load your calendar.' }, { status: 502 });
  }
}
