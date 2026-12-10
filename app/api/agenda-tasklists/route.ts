import { NextResponse, type NextRequest } from 'next/server';
import { auth } from '@/auth';
import { canManageAccessRole, loadAccessRules, roleFor } from '@/lib/server/access';
import { requireSession } from '@/lib/server/session';
import { badInput } from '@/lib/server/respond';
import { cached } from '@/lib/server/cache';
import { mapLimit } from '@/lib/server/zoho';
import { loadProjectTasks, loadProjects } from '@/lib/server/zohoProjects';
import { TIER1_CODES, tier1Of } from '@/lib/departments';
import { projectDept } from '@/lib/rules';
import { isTemplateTask } from '@/lib/agendaTopics';
import { listKey } from '@/lib/agendaSettings';

// Settings → Agenda (Dec 10, 2026): every Zoho task list in a department's active
// projects, for the topic mapper. Read-only. Uses the same 5-minute per-project task
// reads as the Agenda board and "my tasks", so it adds few Zoho calls; the list
// itself is kept 10 minutes. Admins only (only they can change the topics).

export interface TaskListRow { name: string; projects: number; tasks: number }

const NO_LIST = 'No task list';

export async function GET(req: NextRequest) {
  const denied = await requireSession();
  if (denied) return denied;
  const dept = (req.nextUrl.searchParams.get('dept') || '').trim().toUpperCase();
  if (!(TIER1_CODES as string[]).includes(dept)) return badInput('Unknown department.');
  const email = ((await auth())?.user?.email || '').toLowerCase();
  try {
    const { rows } = await loadAccessRules().catch(() => ({ rows: [] }));
    if (!canManageAccessRole(roleFor(email, rows))) {
      return NextResponse.json({ error: 'Only Super Admins and Admins can see this.' }, { status: 403 });
    }
    const data = await cached(`agenda-tasklists:${dept}`, async () => {
      const { rows: projects, source } = await loadProjects();
      const mine = projects.filter((p) => tier1Of(projectDept(p)) === dept && p.status !== 'Completed' && p.status !== 'Cancelled');
      const per = await mapLimit(mine, 6, async (p) => {
        try { return (await loadProjectTasks(p.id)).rows; } catch { return null; }
      });
      if (mine.length && per.every((x) => x === null)) throw new Error('Could not load tasks from Zoho');
      const lists = new Map<string, { name: string; projects: Set<string>; tasks: number }>();
      for (const [i, tasks] of per.entries()) {
        for (const t of tasks || []) {
          if (t.project_id && t.project_id !== mine[i].id) continue;
          if (isTemplateTask(t.task)) continue;
          const name = (t.tasklist || '').trim().replace(/\s+/g, ' ') || NO_LIST;
          const k = listKey(name);
          const e = lists.get(k) || { name, projects: new Set<string>(), tasks: 0 };
          e.projects.add(mine[i].id);
          e.tasks += 1;
          lists.set(k, e);
        }
      }
      const out: TaskListRow[] = [...lists.values()]
        .map((e) => ({ name: e.name, projects: e.projects.size, tasks: e.tasks }))
        .sort((a, b) => (a.name === NO_LIST ? 1 : 0) - (b.name === NO_LIST ? 1 : 0) || b.projects - a.projects || a.name.localeCompare(b.name));
      return { rows: out, projects: mine.length, failed: per.filter((x) => x === null).length, source };
    }, 10 * 60 * 1000);
    return NextResponse.json(data, { headers: { 'Cache-Control': 'private, max-age=120' } });
  } catch (err) {
    console.error('agenda task lists failed', err);
    return NextResponse.json({ error: 'Zoho didn’t answer, so the task lists couldn’t be loaded. Try again in a minute.' }, { status: 502 });
  }
}
