import { NextResponse, type NextRequest } from 'next/server';
import { requireFeature } from '@/lib/server/features';
import { CalendarWriteError, deleteMyMeeting, updateMyMeeting, type MeetingChange } from '@/lib/server/googleCalendar';

// Two-way calendar (Dec 9, 2026): change or delete one event on the signed-in
// person's own Google Calendar, with their own token. Google checks what they may
// change; the loader also refuses edits to events they don't organise.
const ID = /^[A-Za-z0-9_@.-]{1,1024}$/;

function fail(err: unknown): NextResponse {
  if (err instanceof CalendarWriteError) return NextResponse.json({ error: err.message }, { status: err.status });
  console.error('calendar write failed', err instanceof Error ? err.message : err);
  return NextResponse.json({ error: 'Couldn’t save the change to Google Calendar.' }, { status: 502 });
}

/** PATCH { summary?, start?, end?, description?, guests?, response? }. */
export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const denied = await requireFeature('sanad', 'dept-meetings');
  if (denied) return denied;
  const { id } = await ctx.params;
  if (!ID.test(id)) return NextResponse.json({ error: 'Unknown event.' }, { status: 400 });
  const body = (await req.json().catch(() => null)) as MeetingChange | null;
  if (!body || typeof body !== 'object') return NextResponse.json({ error: 'Nothing to save.' }, { status: 400 });
  try {
    await updateMyMeeting(id, body);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return fail(err);
  }
}

export async function DELETE(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const denied = await requireFeature('sanad', 'dept-meetings');
  if (denied) return denied;
  const { id } = await ctx.params;
  if (!ID.test(id)) return NextResponse.json({ error: 'Unknown event.' }, { status: 400 });
  try {
    await deleteMyMeeting(id);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return fail(err);
  }
}
