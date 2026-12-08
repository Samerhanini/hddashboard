// Parsers ported from reference/data-loaders.js (projects, projectTasks, projectHours, projectPhases, crmContacts).
// They accept the raw Zoho REST answer (or the connector's { data: ... } wrapper) and return the same row
// shapes the original produced, so the UI code works unchanged.

import type { CrmContactRow, HoursRow, PhaseRow, ProjectRateRow, ProjectRow, TaskRow, TimeEntryRow } from '../../types';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;

export function decode(s: unknown): string {
  return String(s == null ? '' : s).replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
}

function rootOf(answer: Any): Any {
  if (answer && answer.status && answer.status !== 'success' && !answer.data) throw new Error(JSON.stringify(answer).slice(0, 300));
  return answer && answer.data ? answer.data : answer;
}
/** More pages to read? Uses page_info when Zoho sends it; for a plain list, a full page means there may be more. */
export const hasNextPage = (answer: Any, perPage = 200): boolean => {
  const r = rootOf(answer);
  if (Array.isArray(r)) return r.length >= perPage;
  return !!(r && r.page_info && r.page_info.has_next_page);
};
/** Tasks of an answer: Zoho V3 may answer { tasks: [...] } or a plain list (as it does for projects). */
const tasksOf = (root: Any): Any[] => (Array.isArray(root) ? root : (root && root.tasks) || []);

export function parseProjects(answer: Any): ProjectRow[] {
  const root = rootOf(answer);
  const list: Any[] = Array.isArray(root) ? root : (root && (root.result || root.projects)) || [];
  return list.map((p) => ({
    id: String(p.id),
    name: decode(p.name),
    group: decode(p.project_group && p.project_group.name) || 'Ungrouped',
    status: (p.status && p.status.name) || '',
    owner: (p.owner && (p.owner.full_name || p.owner.name)) || '',
    percent_complete: Number(p.percent_complete || 0),
    open_tasks: Number((p.tasks && p.tasks.open_count) || 0),
    closed_tasks: Number((p.tasks && p.tasks.closed_count) || 0),
    start_date: p.start_date || null,
    end_date: p.end_date || null,
  }));
}

export function parseTasks(answer: Any): TaskRow[] {
  const root = rootOf(answer);
  const list: Any[] = tasksOf(root);
  return list.map((t) => {
    const people: Any[] = ((t.owners_and_work && t.owners_and_work.owners) || []).filter((o: Any) => o && o.name && o.name !== 'Unassigned User');
    const owners = people.map((o: Any) => o.name);
    const ownerEmails = people.map((o: Any) => String(o.email || '').trim().toLowerCase()).filter((e: string) => e.includes('@'));
    return {
      id: String(t.id),
      project_id: String((t.project && t.project.id) || ''),
      task: decode(t.name),
      tasklist: decode(t.tasklist && t.tasklist.name),
      depth: Number(t.depth || 0),
      owners: owners.length ? owners.join(', ') : 'Unassigned',
      owner_emails: ownerEmails,
      status: (t.status && t.status.name) || '',
      completion: Number(t.completion_percentage || 0),
      start: t.start_date || null,
      due: t.end_date || null,
      milestone_id: String((t.milestone && t.milestone.id) || ''),
      priority: String(t.priority || 'none').toLowerCase(),
    };
  });
}

/** "12:30" -> 12.5 hours. */
const hrs = (s: unknown) => { if (!s) return 0; const m = String(s).match(/^(\d+):(\d+)$/); return m ? Number(m[1]) + Number(m[2]) / 60 : Number(s) || 0; };

/**
 * Exact hours from Zoho Projects Bulk Time Logs (V3):
 * GET /portal/{portal}/projects/{project}/timelogs?view_type=projectspan
 * Response: { time_logs: [{ date, log_details: [{ owner, module_detail,
 * log_hour: "HH:MM", billing_status, project }, ...] }], page_info }.
 * One row per (task, person who actually logged time), hours summed from
 * that person's own log entries — never split between task owners.
 */
export function parseTimelogs(answer: Any | Any[]): HoursRow[] {
  // Accept one page's answer, or several pages: aggregation is across all
  // pages, so a person with entries on two pages still gets one row.
  const answers: Any[] = Array.isArray(answer) ? answer : [answer];
  const groups: Any[] = answers.flatMap((a) => { const r = rootOf(a); return (r && r.time_logs) || []; });
  // Aggregate per (task, person) first, so several entries on one task by
  // the same person become a single row with the exact summed hours.
  const byTaskPerson = new Map<string, { project_id: string; task_id: string; task: string; person: string; email: string; hours: number; entries: number }>();
  const taskTotals = new Map<string, { hours: number; people: Set<string> }>();
  groups.forEach((g: Any) => {
    ((g && g.log_details) || []).forEach((d: Any) => {
      const h = hrs(d && d.log_hour);
      if (!h) return;
      const owner = (d && d.owner) || {};
      const person = [owner.first_name, owner.last_name].filter(Boolean).join(' ') || owner.name || owner.email || 'Unassigned';
      const mod = (d && d.module_detail) || {};
      const type = mod.type || d.type || 'task';
      const taskId = String(mod.id || 'general');
      const taskName = decode(mod.name || (type === 'general' ? 'General log' : type === 'issue' || type === 'bug' ? 'Issue log' : ''));
      const projectId = String((d && d.project && d.project.id) || '');
      const key = taskId + '|' + person;
      const e = byTaskPerson.get(key) || { project_id: projectId, task_id: taskId, task: taskName, person, email: String(owner.email || ''), hours: 0, entries: 0 };
      e.hours += h; e.entries += 1;
      byTaskPerson.set(key, e);
      const t = taskTotals.get(taskId) || { hours: 0, people: new Set<string>() };
      t.hours += h; t.people.add(person);
      taskTotals.set(taskId, t);
    });
  });
  return [...byTaskPerson.values()].map((e) => {
    const t = taskTotals.get(e.task_id)!;
    return {
      project_id: e.project_id, task_id: e.task_id, task: e.task, person: e.person, email: e.email || undefined,
      owners: t.people.size, task_hours: Math.round(t.hours * 100) / 100,
      hours: Math.round(e.hours * 100) / 100, entries: e.entries,
    };
  });
}

/** A Zoho date ("12-08-2026", "2026-12-08", "Dec 08, 2026" or epoch ms) as YYYY-MM-DD; '' if unreadable. */
export function zohoYmd(v: unknown): string {
  if (v == null || v === '') return '';
  if (typeof v === 'number' || /^\d{11,13}$/.test(String(v))) {
    const d = new Date(Number(v));
    return isNaN(+d) ? '' : d.toISOString().slice(0, 10);
  }
  const s = String(v).trim();
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})/); // portal format MM-DD-YYYY
  if (m) return `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`;
  const t = Date.parse(s);
  if (isNaN(t)) return '';
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Billable unless Zoho says non-billable. */
function isBillable(d: Any): boolean {
  const v = String((d && (d.billing_status ?? d.bill_status ?? d.billing_type)) ?? '').toLowerCase().replace(/[\s_-]+/g, '');
  if (d && d.is_billable === false) return false;
  return !v.startsWith('non') && v !== 'false';
}

/**
 * Same Bulk Time Logs answer as parseTimelogs, but kept by day: one row per
 * (date, task, person, billable), so the Timesheets page and the Resources
 * period picker can cut it into weeks and months.
 */
export function parseTimeEntries(answer: Any | Any[]): TimeEntryRow[] {
  const answers: Any[] = Array.isArray(answer) ? answer : [answer];
  const groups: Any[] = answers.flatMap((a) => { const r = rootOf(a); return (r && r.time_logs) || []; });
  const out = new Map<string, TimeEntryRow>();
  groups.forEach((g: Any) => {
    ((g && g.log_details) || []).forEach((d: Any) => {
      const h = hrs(d && d.log_hour);
      if (!h) return;
      const owner = (d && d.owner) || {};
      const person = [owner.first_name, owner.last_name].filter(Boolean).join(' ') || owner.name || owner.email || 'Unassigned';
      const mod = (d && d.module_detail) || {};
      const type = mod.type || d.type || 'task';
      const taskId = String(mod.id || 'general');
      const task = decode(mod.name || (type === 'general' ? 'General log' : type === 'issue' || type === 'bug' ? 'Issue log' : ''));
      const date = zohoYmd((d && (d.date ?? d.log_date)) ?? (g && g.date));
      const billable = isBillable(d);
      const key = [date, taskId, person, billable ? 1 : 0].join('|');
      const e = out.get(key) || {
        project_id: String((d && d.project && d.project.id) || ''), task_id: taskId, task, person,
        email: owner.email ? String(owner.email) : undefined, date, hours: 0, billable,
      };
      e.hours += h;
      out.set(key, e);
    });
  });
  return [...out.values()].map((e) => ({ ...e, hours: Math.round(e.hours * 100) / 100 }));
}

/**
 * Fallback, kept only while the Zoho token lacks the timesheets scope:
 * one row per owner of each task with logged hours, each owner getting an
 * even share of the task's total. This is an ESTIMATE, not a timesheet
 * record — the task's owners are not necessarily the people who logged time.
 */
export function parseHours(answer: Any): HoursRow[] {
  const root = rootOf(answer);
  const rows: HoursRow[] = [];
  tasksOf(root).forEach((t: Any) => {
    const total = hrs(t.log_hours && t.log_hours.total_hours);
    if (!total) return;
    const owners = ((t.owners_and_work && t.owners_and_work.owners) || []).filter((o: Any) => o && o.name !== 'Unassigned User');
    const names: string[] = owners.length ? owners.map((o: Any) => [o.first_name, o.last_name].filter(Boolean).join(' ') || o.name) : ['Unassigned'];
    names.forEach((n) => rows.push({ project_id: String((t.project && t.project.id) || ''), task_id: String(t.id), person: n, owners: names.length, task_hours: Math.round(total * 100) / 100, hours: Math.round((total / names.length) * 100) / 100 }));
  });
  return rows;
}

/**
 * Billable rates of a project's users, from Zoho Projects V3
 * GET /portal/{portal}/projects/{project}/users (scope ZohoProjects.users.READ).
 * Each user carries `invoice` — the billable rate per hour set for that user
 * on this project — and `budget.rate_per_hour` (same billing rate).
 * `budget.cost_per_hour` is the internal staff cost and is deliberately NOT
 * read: the dashboard shows the billable number, never the staff cost.
 */
export function parseProjectUsers(answer: Any): ProjectRateRow[] {
  const root = rootOf(answer);
  const list: Any[] = Array.isArray(root) ? root : (root && root.users) || [];
  return list.map((u: Any) => ({
    person: decode(u.full_name || u.display_name || [u.first_name, u.last_name].filter(Boolean).join(' ') || u.name || ''),
    email: String(u.email || ''),
    rate_per_hour: Number(u.invoice ?? (u.budget && u.budget.rate_per_hour) ?? 0) || 0,
  })).filter((r) => r.person);
}

/** Phase ids and names used by the tasks in an answer (milestone "None" is skipped). */
export function phaseIdsOf(answer: Any, into: Map<string, string>) {
  const root = rootOf(answer);
  tasksOf(root).forEach((t: Any) => { const m = t.milestone; if (m && m.id && m.name && m.name !== 'None') into.set(String(m.id), decode(m.name)); });
}

export function parsePhase(answer: Any, fallbackName: string, projectId: string): PhaseRow | null {
  const m = answer && (answer.data || answer);
  if (!m || !m.id) return null;
  // Zoho's phase responses carry the state in more than one shape: the
  // project-style nested status object ({ name, color_hexcode,
  // is_closed_type }), top-level fields on list responses (status_type:
  // "open" / "closed", is_closed), and — on the per-phase DETAILS response
  // this loader actually reads — a top-level is_completed boolean plus
  // completion_percent (see the Get Phase Details sample response). Reading
  // only the nested object left every phase with a blank status and
  // closed=false even when Zoho shows the milestone Completed (HD24COMM
  // Acquisition, Nov 29 2026). Read every shape; treat the string "false"
  // as false, not truthy.
  const isClosedValue = (v: unknown) => v === true || v === 'true' || v === 'True' || v === 1 || v === '1';
  const statusObj = m.status && typeof m.status === 'object' ? m.status : null;
  const statusType = String(m.status_type || m.statusType || '');
  const closed = isClosedValue(statusObj && (statusObj.is_closed_type ?? statusObj.is_closed))
    || isClosedValue(m.is_closed)
    || isClosedValue(m.is_completed)
    || statusType === 'closed'
    || statusType === 'completed';
  const status = closed
    ? 'Completed'
    : (statusObj && statusObj.name)
      || (statusType ? statusType.charAt(0).toUpperCase() + statusType.slice(1) : '')
      || '';
  return {
    id: String(m.id),
    project_id: String((m.project && m.project.id) || projectId || ''),
    phase: decode(m.name || fallbackName),
    owner: m.owner ? [m.owner.first_name, m.owner.last_name].filter(Boolean).join(' ') || m.owner.name || '' : '',
    status,
    status_color: (statusObj && (statusObj.color_hexcode || statusObj.color)) || '',
    closed,
    start_date: m.start_date || null,
    end_date: m.end_date || null,
  };
}

export function parseCrmContacts(answer: Any): { rows: CrmContactRow[]; more: boolean } {
  if (answer && answer.status && answer.status !== 'success' && !answer.data) throw new Error(JSON.stringify(answer).slice(0, 300));
  const root = answer && answer.data && !Array.isArray(answer.data) ? answer.data : answer;
  const list: Any[] = root && Array.isArray(root.data) ? root.data : Array.isArray(root) ? root : [];
  const rows = list.map((c) => ({
    id: String(c.id),
    name: c.Full_Name || [c.First_Name, c.Last_Name].filter(Boolean).join(' '),
    company: (c.Account_Name && c.Account_Name.name) || '',
    title: c.Title || '',
    email: c.Email || '',
    mobile: c.Mobile || c.Phone || '',
    street: c.Mailing_Street || '',
    cityStateZip: [[c.Mailing_City, c.Mailing_State].filter(Boolean).join(', '), c.Mailing_Zip].filter(Boolean).join(' '),
    category: c.Category || '',
    deptNew: c.Department_new || '',
    dept: c.Department || '',
  }));
  return { rows, more: !!(root && root.info && root.info.more_records) };
}
