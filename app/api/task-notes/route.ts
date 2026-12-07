import { NextResponse, type NextRequest } from 'next/server';
import { auth } from '@/auth';
import { canEditForEmail } from '@/lib/server/access';
import { loadTaskNotes, saveTaskNote } from '@/lib/server/taskNotes';
import { badInput, rowsResponse } from '@/lib/server/respond';
import { requireSession } from '@/lib/server/session';
import { addTaskComment } from '@/lib/server/zohoProjects';
import { zohoReady } from '@/lib/server/zoho';
import { requireFeature } from '@/lib/server/features';

// GET reads the manual task notes from the "Task Notes" tab of the Project
// Roles Matrix sheet. POST saves (or clears, when note is '') one task's note.
// A saved (non-empty) note also posts as a comment on the Zoho Projects task;
// the sheet save always wins — a Zoho failure is reported, not fatal.
// The notes are never cached, so a save shows on the next load.

export async function GET() {
  const off = await requireFeature('agenda');
  if (off) return off;
  return rowsResponse('manual task notes from Google Sheets', loadTaskNotes, 'no-store');
}

const str = (v: unknown, max: number): v is string => typeof v === 'string' && v.length <= max;

export async function POST(req: NextRequest) {
  const denied = await requireSession();
  if (denied) return denied;
  const off = await requireFeature('agenda');
  if (off) return off;
  // Read-only levels (Associate, Intern) can't save notes — or post to Zoho.
  const session = await auth();
  if (!(await canEditForEmail(session?.user?.email))) {
    return NextResponse.json({ error: 'forbidden', message: 'Your access level is read-only.' }, { status: 403 });
  }
  let b: Record<string, unknown> | null = null;
  try { const j = await req.json(); b = j && typeof j === 'object' ? j : null; } catch { b = null; }
  if (!b || !str(b.project_id, 40) || !b.project_id.trim() || !str(b.task_id, 40) || !b.task_id.trim()
    || !str(b.task, 300) || !str(b.note, 1000)) return badInput('Invalid task note.');
  try {
    const note = (b.note as string).trim();
    await saveTaskNote((b.project_id as string).trim(), (b.task_id as string).trim(), (b.task as string).trim(), note);
    // Write back to Zoho Projects as a task comment. Clearing a note posts nothing.
    if (!note) return NextResponse.json({ ok: true, zoho: 'skipped' });
    if (!zohoReady()) return NextResponse.json({ ok: true, zoho: 'unavailable' });
    try {
      await addTaskComment((b.project_id as string).trim(), (b.task_id as string).trim(), note);
      return NextResponse.json({ ok: true, zoho: 'posted' });
    } catch (err) {
      console.error('task-notes zoho comment failed', err);
      return NextResponse.json({ ok: true, zoho: 'failed', zohoMessage: 'Note saved to the sheet, but the comment didn’t reach Zoho Projects. Try saving again.' });
    }
  } catch (err) {
    console.error('task-notes save failed', err);
    return NextResponse.json({ error: 'failed', message: 'Google Sheets didn’t answer. The note may or may not have been saved; check the sheet before trying again.' }, { status: 502 });
  }
}
