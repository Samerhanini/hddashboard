import { bust, cached } from './cache';
import { portalId, projectsBase, zohoGet, zohoReady, zohoWrite } from './zoho';

// Agenda → Zoho (Dec 10, 2026, Aldeeri: "yes, give access for a 2 way comm to zoho, to delete or
// complete is fine" … "or change owner or date is fine"). The ONLY Zoho Projects writes the dashboard
// makes: complete a task (and put it back with Undo), delete a task, change its owner, change its due
// date. Every write first reads the task and checks its name still matches what the person saw.
// Needs the Zoho token scopes ZohoProjects.tasks.UPDATE and ZohoProjects.tasks.DELETE.

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;

/** The portal's own "Closed" status (Standard layout); used when a project has no closed task to copy from. */
const PORTAL_CLOSED_STATUS = '2317912000000016071';

/**
 * The on/off switch (Dec 10, 2026, Aldeeri: "ok make it read only for now, i think we need samer to adjust
 * that"). Zoho task writes are OFF unless the Vercel env var ZOHO_TASK_WRITES is "on". Turn it on only after
 * Zoho is reconnected with ZohoProjects.tasks.UPDATE + DELETE (README scope list).
 */
export const zohoTaskWritesOn = () => (process.env.ZOHO_TASK_WRITES || '').trim().toLowerCase() === 'on';

export class TaskWriteError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

const taskUrl = (projectId: string, taskId: string) => `${projectsBase()}/projects/${projectId}/tasks/${taskId}`;
const oneTask = (ans: Any): Any => {
  const root = ans && (ans.data || ans);
  if (Array.isArray(root?.tasks)) return root.tasks[0] || null;
  return root && root.id ? root : null;
};
const decode = (s: unknown) => String(s ?? '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").trim();

/** Read the task and check it is the one the person saw (same project, same name). */
async function readTask(projectId: string, taskId: string, name: string): Promise<Any> {
  let t: Any;
  try { t = oneTask(await zohoGet(taskUrl(projectId, taskId))); } catch { t = null; }
  if (!t) throw new TaskWriteError('That task is no longer in Zoho. The list is refreshed now.', 404);
  if (decode(t.name) !== name.trim()) throw new TaskWriteError('That task changed in Zoho meanwhile, so nothing was changed. The list is refreshed now.', 409);
  return t;
}

/** A closed-type status this project already uses ("Closed" first, then "Completed"), else the portal's Closed. */
function closedStatusId(projectId: string): Promise<string> {
  return cached(`zoho:${portalId()}:closedstatus:${projectId}`, async () => {
    try {
      const ans: Any = await zohoGet(`${projectsBase()}/projects/${projectId}/tasks`, {
        per_page: 50,
        filter: JSON.stringify({ criteria: [{ field_name: 'status', criteria_condition: 'is', value: ['${ALL_CLOSED}'] }], pattern: '1' }),
      });
      const list: Any[] = ((ans && (ans.data || ans))?.tasks) || [];
      const sts = list.map((t) => t.status).filter((s) => s && s.id && s.is_closed_type);
      const pick = sts.find((s) => /^closed$/i.test(s.name)) || sts.find((s) => /^completed$/i.test(s.name)) || sts[0];
      return String(pick?.id || PORTAL_CLOSED_STATUS);
    } catch {
      return PORTAL_CLOSED_STATUS;
    }
  });
}

/** Keep the due date's time of day as Zoho had it (portals differ); default noon UTC. */
function withTime(day: string, old: unknown): string {
  const m = String(old || '').match(/T(\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2}))$/);
  return `${day}T${m ? m[1] : '12:00:00.000Z'}`;
}

function forget(projectId: string) {
  bust(`zoho:${portalId()}:tasks:${projectId}`);
  bust(`zoho:${portalId()}:alltasks:${projectId}`);
  bust('mytasks');
}

export type TaskWrite =
  | { action: 'done' }
  | { action: 'reopen'; status_id: string }
  | { action: 'delete' }
  | { action: 'owner'; owner: string }
  | { action: 'due'; due: string };

/** Make one allowed change to one Zoho task. Returns what Undo needs (the old status for a completed task). */
export async function writeZohoTask(projectId: string, taskId: string, name: string, w: TaskWrite): Promise<{ ok: true; old_status_id?: string }> {
  if (!zohoReady()) throw new TaskWriteError('Zoho isn’t connected here, so nothing was changed.', 503);
  const t = await readTask(projectId, taskId, name);
  const url = taskUrl(projectId, taskId);
  let out: { ok: true; old_status_id?: string } = { ok: true };
  if (w.action === 'done') {
    if (t.status?.is_closed_type || t.is_completed) throw new TaskWriteError('That task is already closed in Zoho.', 409);
    await zohoWrite('PATCH', url, { status: { id: await closedStatusId(projectId) } });
    out = { ok: true, old_status_id: String(t.status?.id || '') };
  } else if (w.action === 'reopen') {
    if (!t.status?.is_closed_type && !t.is_completed) return out;
    await zohoWrite('PATCH', url, { status: { id: w.status_id } });
  } else if (w.action === 'delete') {
    await zohoWrite('DELETE', url);
  } else if (w.action === 'owner') {
    // One owner: the person picked replaces the task's owners (Zoho's "replace" form).
    await zohoWrite('PATCH', url, { owners_and_work: { owners: [{ zpuid: w.owner }] } });
  } else {
    const body: Any = { end_date: withTime(w.due, t.end_date) };
    // Zoho refuses a due date before the start date: move the start to the same day.
    const start = String(t.start_date || '').slice(0, 10);
    if (start && start > w.due) body.start_date = withTime(w.due, t.start_date);
    await zohoWrite('PATCH', url, body);
  }
  forget(projectId);
  return out;
}

/** The people on a Zoho project (for the owner picker): Zoho's project user id, name, email. */
export async function loadProjectPeople(projectId: string): Promise<{ id: string; name: string; email: string }[]> {
  if (!zohoReady()) return [];
  return cached(`zoho:${portalId()}:people:${projectId}`, async () => {
    const out: { id: string; name: string; email: string }[] = [];
    for (let page = 1; page <= 5; page++) {
      const ans: Any = await zohoGet(`${projectsBase()}/projects/${projectId}/users`, { per_page: 200, page });
      const root = ans && (ans.data || ans);
      const list: Any[] = Array.isArray(root) ? root : root?.users || [];
      for (const u of list) {
        const id = String(u.id || u.zpuid || '');
        const nm = decode(u.full_name || u.display_name || [u.first_name, u.last_name].filter(Boolean).join(' ') || u.name);
        if (id && nm) out.push({ id, name: nm, email: String(u.email || '').toLowerCase() });
      }
      if (!(root?.page_info?.has_next_page)) break;
    }
    return out.sort((a, b) => a.name.localeCompare(b.name));
  });
}
