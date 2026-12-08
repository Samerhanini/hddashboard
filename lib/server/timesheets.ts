import type { AccessLevel, AccessRule, ProjectRateRow, ProjectRow, TimesheetAnswer, TimesheetEntry } from '../types';
import { homeDeptOf, projectVisible, rowDept } from '../rules';
import { loadAccessRules, roleFor } from './access';
import { sameLocal } from './myTasks';
import { mapLimit } from './zoho';
import { loadProjectRates, loadProjectTimeEntries, loadProjects } from './zohoProjects';

// Timesheets page (Dec 8, 2026): every project's Zoho time logs, by day,
// cut to the asked date range and to what the viewer may see:
// - Super Admin / Admin: every project, with billable value (hours × the
//   person's billable rate on that project; never budget.cost_per_hour);
// - Manager: the projects in their own departments and listed projects
//   (projectVisible, the same rule as the sidebar), hours only;
// - Associate / Intern, and anyone with no Access row: only their own hours
//   (stricter than the fail-open sidebar, because these are other people's hours).
// Enforced here; the browser only gets the filtered entries.

const norm = (e: string | undefined) => String(e || '').trim().toLowerCase();

/** Department family for the Timesheets department row (same codes as Tier 1). */
function deptFamily(p: ProjectRow): string {
  const d = rowDept(p) || homeDeptOf(p.name) || (/^SK/i.test(p.name) ? 'SK' : null);
  if (!d) return 'Other';
  if (d === 'HDO') return 'HD';
  if (d === 'BSO') return 'BS';
  if (d === 'HC') return 'VN';
  return d;
}

export async function loadTimesheet(viewer: { email: string; name: string }, from: string, to: string): Promise<TimesheetAnswer> {
  // If the Access tab can't be read, everyone but Samer falls back to their own hours (fail closed here, since these are other people's hours).
  const [{ rows: rules }, projects] = await Promise.all([loadAccessRules().catch(() => ({ rows: [] as AccessRule[] })), loadProjects()]);
  const me = norm(viewer.email);
  const role: AccessLevel | null = roleFor(me, rules);
  const rule = rules.find((r) => norm(r.email) === me) || null;
  const admin = role === 'super-admin' || role === 'admin';
  const scope: TimesheetAnswer['scope'] = admin ? 'all' : role === 'manager' ? 'projects' : 'own';
  const list = scope === 'projects' ? projects.rows.filter((p) => projectVisible(p, rule)) : projects.rows;
  const myName = viewer.name.trim().toLowerCase();
  const mine = (e: { email?: string; person: string }) => {
    const em = norm(e.email);
    if (em) return em === me || sameLocal(em, me);
    return !!myName && e.person.trim().toLowerCase() === myName;
  };

  const failed: string[] = [];
  const per = await mapLimit(list, 6, async (p) => {
    try {
      const got = await loadProjectTimeEntries(p.id);
      let rows = got.rows.filter((e) => e.date && e.date >= from && e.date <= to);
      if (scope === 'own') rows = rows.filter(mine);
      if (!rows.length) return [] as TimesheetEntry[];
      const dept = deptFamily(p);
      let rates: ProjectRateRow[] = [];
      if (admin) rates = await loadProjectRates(p.id).then((r) => r.rows).catch(() => []);
      const byEmail = new Map(rates.filter((x) => x.email).map((x) => [norm(x.email), x.rate_per_hour]));
      const byName = new Map(rates.map((x) => [x.person.trim().toLowerCase(), x.rate_per_hour]));
      return rows.map((e) => {
        const out: TimesheetEntry = { ...e, project_id: p.id, project: p.name, dept, mine: mine(e) };
        if (admin) {
          const rate = (e.email ? byEmail.get(norm(e.email)) : undefined) ?? byName.get(e.person.trim().toLowerCase());
          if (rate && rate > 0) out.value = Math.round(e.hours * rate * 100) / 100;
        }
        return out;
      });
    } catch (err) {
      console.warn('timesheets: project failed', p.name, err instanceof Error ? err.message : err);
      failed.push(p.name);
      return [] as TimesheetEntry[];
    }
  });
  const entries = per.flat();
  if (list.length && failed.length === list.length) throw new Error('Could not read any project’s time logs from Zoho.');
  return { entries, scope, showValue: admin, source: projects.source === 'sample' ? 'sample' : 'live', failed, from, to };
}
