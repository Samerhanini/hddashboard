import { loadAccessRules } from './access';
import { cached } from './cache';
import { ADMIN_EMAIL, type ApiRows, type MyTaskRow } from '../types';
import { projectVisible } from '../rules';
import { mapLimit, zohoReady } from './zoho';
import { loadProjectTasks, loadProjects } from './zohoProjects';

// The welcome screen's "your tasks": every open Zoho task assigned to the
// signed-in user, across every project they can see (soonest due first).
// A task matches when one of its owners has the user's email (Zoho records it
// on every owner; see GROUP_DOMAINS for sister-company addresses). Only a task with no owner emails falls back to the full
// name; first names alone never match, since several people share one.
// Template tasks are left out: the same task name assigned to the user on
// TEMPLATE_MIN or more projects (e.g. "HD-01 General + Staff Meetings", put on
// every HD project for the whole team) is a shared placeholder, not their work.
// The per-project task reads are already cached 5 minutes; the aggregate is
// cached the same way.

const TEMPLATE_MIN = 3;

// Group companies whose staff sign in with @hanini.com but may sit in Zoho
// under another company address (marah@brick-studios.com signs in as
// marah@hanini.com): the same name before the @ counts as the same person.
const GROUP_DOMAINS = ['hanini.com', 'brick-studios.com'];
export const sameLocal = (a: string, b: string): boolean => {
  const [la, da] = a.split('@');
  const [lb, db] = b.split('@');
  return !!la && la === lb && GROUP_DOMAINS.includes(da) && GROUP_DOMAINS.includes(db);
};

export async function loadMyTasks(email: string, name: string): Promise<ApiRows<MyTaskRow>> {
  if (!zohoReady()) return { rows: [], source: 'sample' as const };
  const me = email.trim().toLowerCase();
  const full = name.trim().toLowerCase();
  const mine = (t: { owners: string; owner_emails?: string[] }): boolean => {
    if (t.owner_emails && t.owner_emails.length) return t.owner_emails.some((e) => e === me || sameLocal(e, me));
    return t.owners
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .some((o) => o !== '' && o === full);
  };
  return cached(`mytasks2:${email.toLowerCase()}`, async () => {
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
    const matched: MyTaskRow[] = [];
    for (const { project, tasks } of per) {
      for (const t of tasks) {
        if (mine(t)) matched.push({ ...t, project_name: project.name });
      }
    }
    const key = (t: MyTaskRow) => t.task.trim().toLowerCase().replace(/\s+/g, ' ');
    const spread = new Map<string, Set<string>>();
    for (const t of matched) {
      const k = key(t);
      if (!spread.has(k)) spread.set(k, new Set());
      spread.get(k)!.add(t.project_id);
    }
    const rows = matched.filter((t) => (spread.get(key(t))?.size || 0) < TEMPLATE_MIN);
    rows.sort(
      (a, b) =>
        (Date.parse(a.due || '') || Infinity) - (Date.parse(b.due || '') || Infinity) ||
        a.project_name.localeCompare(b.project_name) ||
        a.task.localeCompare(b.task),
    );
    return { rows, source: 'live' as const };
  });
}
