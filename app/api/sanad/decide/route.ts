import { NextResponse } from 'next/server';
import { auth } from '@/auth';
import { canEditForEmail } from '@/lib/server/access';
import { requireFeature } from '@/lib/server/features';
import { badInput } from '@/lib/server/respond';
import { userGoogleAccess } from '@/lib/server/userGoogle';
import { decideSanadItems, editSanadItem, mergeSanadItem, moveSentTasks, restoreSanadItems, restoreSentTasks } from '@/lib/server/sanadInbox';

// POST { ids: string[], action: 'approve', project: string }, { ids, action: 'drop' },
// { ids: [id], action: 'edit', task, owner, due } (fix a pending task in its Inbox row),
// { ids: [id], action: 'merge', target } (fold a repeat note into the current task `target`),
// or { ids, action: 'restore' } (undo your own drop).
// Tasks already sent: { ids, action: 'move', project } (another project; another
// hub copies the row there and removes it here), { ids, action: 'unsend' } (bin:
// removes the rows, returns them) and { action: 'resend', rows } (undo a bin).
// Approve appends the tasks to the project's hub Tasks tab in Sanad's sheet and
// marks the Inbox rows approved; drop only marks them. Only the person's own
// meetings' pending items can be decided (checked again here, with the
// person's own Google token read from the session cookie: since Dec 8 the
// token is no longer on the session object).
export async function POST(req: Request) {
  const off = await requireFeature('sanad');
  if (off) return off;
  const session = await auth();
  const email = session?.user?.email || '';
  if (!email) return NextResponse.json({ error: 'Your session has ended. Reload the page to sign in again.' }, { status: 401 });
  if (!(await canEditForEmail(email))) return NextResponse.json({ error: 'Your access level is read-only.' }, { status: 403 });
  const body = (await req.json().catch(() => null)) as { ids?: unknown; action?: unknown; project?: unknown; task?: unknown; owner?: unknown; due?: unknown; rows?: unknown; target?: unknown } | null;
  if (body?.action === 'resend') {
    const rows = Array.isArray(body.rows) ? (body.rows as { prefix?: unknown; values?: unknown }[]).filter((r) => typeof r?.prefix === 'string' && Array.isArray(r.values)).map((r) => ({ prefix: r.prefix as string, values: r.values as unknown[] })) : [];
    if (!rows.length) return badInput('Nothing to bring back.');
    try {
      return NextResponse.json({ done: await restoreSentTasks(rows) });
    } catch (err) {
      console.error('sanad resend failed', err instanceof Error ? err.message : err);
      return NextResponse.json({ error: 'Could not put the tasks back in Sanad’s sheet.' }, { status: 502 });
    }
  }
  if (body?.action === 'move' || body?.action === 'unsend') {
    const sids = Array.isArray(body.ids) ? body.ids.filter((x): x is string => typeof x === 'string').slice(0, 200) : [];
    const to = body.action === 'move' && typeof body.project === 'string' ? body.project : null;
    if (!sids.length || (body.action === 'move' && !to)) return badInput('Send ids (and a project to move to).');
    try {
      return NextResponse.json(await moveSentTasks({ ids: sids, projectKey: to, name: session?.user?.name || email }));
    } catch (err) {
      const status = (err as { status?: number }).status || 502;
      const msg = err instanceof Error ? err.message : 'Could not change Sanad’s sheet.';
      console.error('sanad move failed', msg);
      return NextResponse.json({ error: status === 502 ? 'Could not change Sanad’s sheet.' : msg }, { status });
    }
  }
  if (body?.action === 'merge') {
    const id = Array.isArray(body.ids) && typeof body.ids[0] === 'string' ? body.ids[0] : '';
    const target = typeof body.target === 'string' ? body.target.slice(0, 80) : '';
    if (!id || !target) return badInput('Send the note id and the task to update.');
    const token = (await userGoogleAccess())?.token || null;
    try {
      return NextResponse.json(await mergeSanadItem({ token, name: session?.user?.name || email, id, target }));
    } catch (err) {
      const status = (err as { status?: number }).status || 502;
      const msg = err instanceof Error ? err.message : 'Could not save to Sanad’s sheet.';
      console.error('sanad merge failed', msg);
      return NextResponse.json({ error: status === 502 ? 'Could not save to Sanad’s sheet.' : msg }, { status });
    }
  }
  const ids = Array.isArray(body?.ids) ? body!.ids.filter((x): x is string => typeof x === 'string').slice(0, 200) : [];
  const action = body?.action === 'approve' || body?.action === 'drop' || body?.action === 'edit' || body?.action === 'restore' ? body.action : null;
  if (!ids.length || !action) return badInput('Send ids and an action (approve, drop or edit).');
  const project = typeof body?.project === 'string' ? body.project : undefined;
  if (action === 'approve' && !project) return badInput('Pick a project.');
  const token = (await userGoogleAccess())?.token || null;
  try {
    if (action === 'restore') {
      const done = await restoreSanadItems({ ids, name: session?.user?.name || email });
      return NextResponse.json({ done });
    }
    if (action === 'edit') {
      const due = typeof body?.due === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.due) ? body.due : null;
      if (typeof body?.task !== 'string') return badInput('Send the task text.');
      await editSanadItem({ token, id: ids[0], task: body.task.slice(0, 1000), owner: typeof body?.owner === 'string' ? body.owner.slice(0, 200) : '', due });
      return NextResponse.json({ done: 1 });
    }
    const r = await decideSanadItems({ token, name: session?.user?.name || email, ids, action, projectKey: project });
    return NextResponse.json(r);
  } catch (err) {
    const status = (err as { status?: number }).status || 502;
    const msg = err instanceof Error ? err.message : 'Could not save to Sanad’s sheet.';
    console.error('sanad decide failed', msg);
    const shown = status === 502 && /permission|PERMISSION/i.test(msg) ? 'The dashboard can’t write to Sanad’s sheet yet: it needs Editor access.' : status === 502 ? 'Could not save to Sanad’s sheet.' : msg;
    return NextResponse.json({ error: shown }, { status });
  }
}
