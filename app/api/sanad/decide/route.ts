import { NextResponse } from 'next/server';
import { auth } from '@/auth';
import { canEditForEmail } from '@/lib/server/access';
import { requireFeature } from '@/lib/server/features';
import { badInput } from '@/lib/server/respond';
import { decideSanadItems } from '@/lib/server/sanadInbox';

// POST { ids: string[], action: 'approve', project: string } or { ids, action: 'drop' }.
// Approve appends the tasks to the project's hub Tasks tab in Sanad's sheet and
// marks the Inbox rows approved; drop only marks them. Only the person's own
// meetings' pending items can be decided (checked again here).
export async function POST(req: Request) {
  const off = await requireFeature('sanad');
  if (off) return off;
  const session = await auth();
  const email = session?.user?.email || '';
  if (!email) return NextResponse.json({ error: 'Your session has ended. Reload the page to sign in again.' }, { status: 401 });
  if (!(await canEditForEmail(email))) return NextResponse.json({ error: 'Your access level is read-only.' }, { status: 403 });
  const body = (await req.json().catch(() => null)) as { ids?: unknown; action?: unknown; project?: unknown } | null;
  const ids = Array.isArray(body?.ids) ? body!.ids.filter((x): x is string => typeof x === 'string').slice(0, 200) : [];
  const action = body?.action === 'approve' || body?.action === 'drop' ? body.action : null;
  if (!ids.length || !action) return badInput('Send ids and an action (approve or drop).');
  const project = typeof body?.project === 'string' ? body.project : undefined;
  if (action === 'approve' && !project) return badInput('Pick a project.');
  const token = (session as { accessToken?: string } | null)?.accessToken || null;
  try {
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
