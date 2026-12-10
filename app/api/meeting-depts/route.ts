import { NextResponse, type NextRequest } from 'next/server';
import { auth } from '@/auth';
import { canEditForEmail } from '@/lib/server/access';
import { requireFeature } from '@/lib/server/features';
import { MEETING_DEPTS, loadMeetingDepts, saveMeetingDepts } from '@/lib/server/meetingDepts';
import { badInput, rowsResponse } from '@/lib/server/respond';

// Department tags on calendar meetings (Meetings page tick boxes), kept in the
// "Meeting Departments" tab of the Project Roles Matrix sheet (lib/server/meetingDepts.ts).

export async function GET() {
  const off = await requireFeature('sanad', 'dept-meetings', 'agenda');
  if (off) return off;
  return rowsResponse('meeting departments from Google Sheets', loadMeetingDepts, 'no-store');
}

const str = (v: unknown, max: number): v is string => typeof v === 'string' && v.length <= max;

export async function POST(req: NextRequest) {
  const off = await requireFeature('sanad', 'dept-meetings');
  if (off) return off;
  const session = await auth();
  const email = session?.user?.email || '';
  if (!email) return NextResponse.json({ error: 'Your session has ended. Reload the page to sign in again.' }, { status: 401 });
  if (!(await canEditForEmail(email))) return NextResponse.json({ error: 'forbidden', message: 'Your access level is read-only.' }, { status: 403 });
  let b: Record<string, unknown> | null = null;
  try { const j = await req.json(); b = j && typeof j === 'object' ? j : null; } catch { b = null; }
  if (!b || !str(b.id, 1024) || !b.id.trim() || !str(b.ical, 1024) || !str(b.title, 300) || !str(b.start, 40) || !Array.isArray(b.depts)) return badInput('Invalid meeting tag.');
  const depts = (b.depts as unknown[]).map((d) => String(d).toUpperCase());
  if (depts.some((d) => !(MEETING_DEPTS as readonly string[]).includes(d))) return badInput('Unknown department.');
  try {
    await saveMeetingDepts({ id: (b.id as string).trim(), ical: (b.ical as string).trim(), depts, title: (b.title as string).trim(), start: b.start as string, by: email });
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('meeting-depts save failed', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'failed', message: 'Google Sheets didn’t answer, so the tag wasn’t saved. Try again.' }, { status: 502 });
  }
}
