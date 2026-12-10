import { NextResponse, type NextRequest } from 'next/server';
import { requireFeature } from '@/lib/server/features';
import { CalendarWriteError, createMyMeeting, loadMyMeetings, type MeetingChange } from '@/lib/server/googleCalendar';

// GET ?from=YYYY-MM-DD&days=7: the meetings on the signed-in person's own
// calendar (the Tier 3 Meetings page). Answers source 'unavailable' when the
// person's Google sign-in has no calendar access yet. Never cached.
const YMD = /^\d{4}-\d{2}-\d{2}$/;

export async function GET(req: NextRequest) {
  const denied = await requireFeature('sanad', 'dept-meetings', 'agenda');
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

/** POST { summary, start, end, description?, guests? }: create an event on your own calendar. */
export async function POST(req: NextRequest) {
  const denied = await requireFeature('sanad', 'dept-meetings');
  if (denied) return denied;
  const body = (await req.json().catch(() => null)) as MeetingChange | null;
  if (!body || typeof body !== 'object') return NextResponse.json({ error: 'Nothing to save.' }, { status: 400 });
  try {
    const id = await createMyMeeting(body);
    return NextResponse.json({ ok: true, id });
  } catch (err) {
    return calendarError(err);
  }
}

function calendarError(err: unknown): NextResponse {
  if (err instanceof CalendarWriteError) return NextResponse.json({ error: err.message }, { status: err.status });
  console.error('calendar write failed', err instanceof Error ? err.message : err);
  return NextResponse.json({ error: 'Couldn’t save the change to Google Calendar.' }, { status: 502 });
}
