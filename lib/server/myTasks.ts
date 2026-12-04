import { loadAccessRules } from './access';
import { cached } from './cache';
import { ADMIN_EMAIL, type ApiRows, type MyTaskRow } from '../types';
import { projectVisible } from '../rules';
import { mapLimit, zohoReady } from './zoho';
import { loadProjectTasks, loadProjects } from './zohoProjects';

// The welcome screen's "your tasks": every open Zoho task assigned to the
// signed-in user, across every project they can see (soonest due first).
// A task matches when one of its owners is the user by full name, or by first
// name alone (Zoho sometimes records just "Samer"). The per-project task
// reads are already cached 5 minutes; the aggregate is cached the same way.

export async function loadMyTasks(email: string, name: string): Promise<ApiRows<MyTaskRow>> {
  if (!zohoReady()) return { rows: [], source: 'sample' as const };
  const full = name.trim().toLowerCase();
  const first = full.split(/\s+/)[0] || '';
  const mine = (owners: string): boolean => {
    const list = owners
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    return list.some((o) => o === full || (first !== '' && o.split(/\s+/)[0] === first));
  };
  return cached(`mytasks:${email.toLowerCase()}`, async () => {
    const { rows: projects } = await loadProjects();
    let visible = projects;
    if (email.toLowerCase() !== ADMIN_EMAIL) {
      const rules = await loadAccessRules().catch(() => ({ rows: [], source: 'live' as const }));
      const rule = rules.rows.find((r) => r.email.toLowerCase() === email.toLowerCase()) || null;
      visible = projects.filter((p) => projectVisible(p, rule));
    }
    const per = await mapLimit(visible, 6, async (p) => {
      try {
        const r = await loadProjectTasks(p.id);
        return { project: p, tasks: r.rows, failed: false };
      } catch {
        return { project: p, tasks: [], failed: true };
      }
    });
    // If every project failed to load, say so instead of reporting a confident
    // empty list: the welcome screen would otherwise tell the user they have
    // no tasks at all. A throw is never cached, so the next load retries.
    const failed = per.filter((x) => x.failed).length;
    if (visible.length > 0 && failed === per.length) {
      throw new Error('Could not load tasks from Zoho');
    }
    const rows: MyTaskRow[] = [];
    for (const { project, tasks } of per) {
      for (const t of tasks) {
        if (mine(t.owners)) rows.push({ ...t, project_name: project.name });
      }
    }
    rows.sort(
      (a, b) =>
        (Date.parse(a.due || '') || Infinity) - (Date.parse(b.due || '') || Infinity) ||
        a.project_name.localeCompare(b.project_name) ||
        a.task.localeCompare(b.task),
    );
    return { rows, source: 'live' as const };
  });
}
