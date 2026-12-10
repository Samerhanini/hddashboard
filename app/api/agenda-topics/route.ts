import { NextResponse, type NextRequest } from 'next/server';
import { auth } from '@/auth';
import { canEditForEmail } from '@/lib/server/access';
import { loadAgendaMarks, saveAgendaMark } from '@/lib/server/agendaTopics';
import { badInput, rowsResponse } from '@/lib/server/respond';
import { requireSession } from '@/lib/server/session';
import { requireFeature } from '@/lib/server/features';

// The Agenda's own choices (Dec 8, 2026): which topic a Sanad item was dragged
// onto, and which tasks are starred for the meeting. Stored in the "Agenda
// Topics" tab of the Project Roles Matrix sheet (lib/server/agendaTopics.ts);
// nothing is written to Zoho or to Sanad's Master Sheet.

export async function GET(req: NextRequest) {
  const off = await requireFeature('agenda');
  if (off) return off;
  const project = (req.nextUrl.searchParams.get('project') || '').trim().slice(0, 40) || undefined;
  return rowsResponse('agenda topics from Google Sheets', () => loadAgendaMarks(project), 'no-store');
}

const str = (v: unknown, max: number): v is string => typeof v === 'string' && v.length <= max;

export async function POST(req: NextRequest) {
  const denied = await requireSession();
  if (denied) return denied;
  const off = await requireFeature('agenda');
  if (off) return off;
  const session = await auth();
  const email = session?.user?.email || '';
  if (!(await canEditForEmail(email))) {
    return NextResponse.json({ error: 'forbidden', message: 'Your access level is read-only.' }, { status: 403 });
  }
  let b: Record<string, unknown> | null = null;
  try { const j = await req.json(); b = j && typeof j === 'object' ? j : null; } catch { b = null; }
  if (!b || !str(b.project_id, 40) || !b.project_id.trim() || (b.kind !== 'sanad' && b.kind !== 'star')
    || !str(b.key, 400) || !b.key.trim() || !str(b.value, 200) || !str(b.task, 300)) return badInput('That change couldn’t be saved. Reload the page and try again.');
  const value = (b.value as string).trim();
  // Since Dec 9 the Agenda cards are the project's own Zoho task lists, so a Sanad item's
  // value is a task list name ("Pre-construction", "No task list"), not a two-letter topic code.
  // Plain text only (saved as text, see saveAgendaMark).
  if (b.kind === 'sanad' && value && /[\u0000-\u001f]/.test(value)) return badInput('That card name can’t be saved.');
  // '0' = a Sanad item unstarred (Sanad items are starred unless someone unstars them, Dec 10, 2026).
  if (b.kind === 'star' && value && value !== '1' && value !== '0') return badInput('Invalid star.');
  try {
    await saveAgendaMark({ project_id: (b.project_id as string).trim(), kind: b.kind, key: (b.key as string).trim(), value, task: (b.task as string).trim(), by: email });
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('agenda-topics save failed', err);
    return NextResponse.json({ error: 'failed', message: 'Google Sheets didn’t answer, so the change wasn’t saved. Try again.' }, { status: 502 });
  }
}
