import { NextResponse, type NextRequest } from 'next/server';
import { auth } from '@/auth';
import { canEditForEmail, loadAccessRules } from '@/lib/server/access';
import { requireFeature } from '@/lib/server/features';
import { badInput } from '@/lib/server/respond';
import { requireSession } from '@/lib/server/session';
import { ZohoScopeError } from '@/lib/server/zoho';
import { loadProjects } from '@/lib/server/zohoProjects';
import { TaskWriteError, writeZohoTask, zohoTaskWritesOn, type TaskWrite } from '@/lib/server/zohoTaskWrite';
import { projectVisible } from '@/lib/rules';
import { ADMIN_EMAIL } from '@/lib/types';
import { isValid } from '@/lib/validate';

// Agenda → Zoho (Dec 10, 2026, Aldeeri's go-ahead): complete (and Undo), delete, change owner, change due date.
// POST { project_id, task_id, task, action: 'done' | 'reopen' | 'delete' | 'owner' | 'due', status_id?, owner?, due? }.
// Nothing else is ever written to Zoho.
const DIGITS = /^\d{1,25}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** GET: whether Zoho task changes are switched on (the Agenda shows its Zoho buttons only then). */
export async function GET() {
  const denied = await requireSession();
  if (denied) return denied;
  return NextResponse.json({ enabled: zohoTaskWritesOn() }, { headers: { 'Cache-Control': 'no-store' } });
}

export async function POST(req: NextRequest) {
  const denied = await requireSession();
  if (denied) return denied;
  if (!zohoTaskWritesOn()) return NextResponse.json({ error: 'off', message: 'Changing Zoho tasks from the dashboard is switched off for now.' }, { status: 403 });
  const off = await requireFeature('agenda');
  if (off) return off;
  const email = (await auth())?.user?.email || '';
  if (!(await canEditForEmail(email))) return NextResponse.json({ error: 'forbidden', message: 'Your access level is read-only.' }, { status: 403 });

  const b = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const str = (k: string) => (typeof b?.[k] === 'string' ? (b[k] as string) : '');
  const projectId = str('project_id'), taskId = str('task_id'), task = str('task'), action = str('action');
  const bad = () => badInput('That change couldn’t be saved. Reload the page and try again.');
  if (!isValid('project_id', projectId) || !DIGITS.test(taskId) || !task || task.length > 500) return bad();
  let w: TaskWrite;
  if (action === 'done' || action === 'delete') w = { action };
  else if (action === 'reopen' && DIGITS.test(str('status_id'))) w = { action, status_id: str('status_id') };
  else if (action === 'owner' && DIGITS.test(str('owner'))) w = { action, owner: str('owner') };
  else if (action === 'due' && DAY.test(str('due')) && Number.isFinite(Date.parse(str('due')))) w = { action, due: str('due') };
  else return bad();

  // Only a project this person can see.
  if (email.toLowerCase() !== ADMIN_EMAIL) {
    const [{ rows: projects }, rules] = await Promise.all([loadProjects(), loadAccessRules().catch(() => ({ rows: [] }))]);
    const rule = rules.rows.find((r) => r.email.toLowerCase() === email.toLowerCase()) || null;
    const p = projects.find((x) => x.id === projectId);
    if (!p || !projectVisible(p, rule)) return NextResponse.json({ error: 'forbidden', message: 'You can’t change tasks in this project.' }, { status: 403 });
  }

  try {
    const out = await writeZohoTask(projectId, taskId, task, w);
    console.info('zoho task write', action, projectId, taskId, 'by', email);
    return NextResponse.json(out);
  } catch (err) {
    if (err instanceof TaskWriteError) return NextResponse.json({ error: 'failed', message: err.message }, { status: err.status });
    if (err instanceof ZohoScopeError) {
      return NextResponse.json({ error: 'scope', message: 'The dashboard’s Zoho connection can only read tasks so far, so nothing was changed. An admin needs to reconnect Zoho with permission to edit and delete tasks.' }, { status: 403 });
    }
    console.error('zoho task write failed', action, err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'failed', message: 'Zoho didn’t accept the change, so nothing was changed. Try again.' }, { status: 502 });
  }
}
