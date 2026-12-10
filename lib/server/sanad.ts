import type { ApiRows, SanadTaskRow } from '../types';
import { cached } from './cache';
import { bldgOf } from '../rules';
import { sheetsReady, valuesBatchGet } from './googleSheets';

// Sanad, the Google Chat task bot, keeps its tasks in the "Hanini Group Master
// Sheet". The dashboard reads it READ-ONLY (step 1 of the Sanad / Agenda /
// Zoho plan, Dec 7 2026): open tasks show in the Agenda (matched to the Zoho
// project by building) and in Home's task list (matched to the signed-in
// user by email). Nothing here writes to the sheet, to Sanad or to Zoho.
// The sheet must be shared (Viewer is enough) with the service account.
//
// One hub per department, each with its own tabs: "<prefix>Tasks"
// (Project, Task, Owner, Due, Priority, Status, Next step / notes, Source,
// Added) and "<prefix>Team" (Name, Email, Role, Chat user ID, Also called).

const SANAD_SPREADSHEET_ID = '10IDsgjpIVWCFlCDeOwBUYQH2sIV8hcE7odIQDQo8tl8';
export const sanadSpreadsheetId = () => (process.env.SANAD_SPREADSHEET_ID || SANAD_SPREADSHEET_ID).trim();

export const HUBS: { prefix: string; name: string; depts: string[] }[] = [
  { prefix: '', name: 'Development', depts: ['HD'] },
  { prefix: 'JT ', name: 'HD + BS Joint', depts: ['HD', 'BS'] },
  { prefix: 'BS ', name: 'Brick Studios', depts: ['BS'] },
  { prefix: 'UC ', name: 'Urban Core', depts: ['UC'] },
  { prefix: 'AI ', name: 'AI', depts: [] },
  { prefix: 'MK ', name: 'Marketing', depts: [] },
  { prefix: 'AC ', name: 'Accounting', depts: [] },
  { prefix: 'PM ', name: 'Property Management', depts: [] },
];

const CLOSED = new Set(['done', 'cancelled', 'canceled', 'dropped', 'closed', 'removed']);

/** Building key of a Sanad project name, in the same form bldgOf() gives a Zoho name:
    "744 Broad" -> "744", "24 Commerce" -> "24 Comm", "77 University" -> "77 Univ", "Rust Mall" -> "RUSTMALL". */
export function sanadBldg(project: string): string {
  const s = String(project || '').trim();
  if (!s) return '';
  // A Zoho project name ("HD24COMM-Main"), written by the Notes view since Dec 9: same key as bldgOf().
  if (/^[A-Z]{2,3}\d/.test(s) || /^[A-Z]{2}-/.test(s)) return bldgOf(s);
  const m = s.match(/^(\d+)\s*([A-Za-z]*)/);
  if (m && m[1].length >= 3) return m[1];
  if (m) return m[1] + ' ' + (m[2].charAt(0).toUpperCase() + m[2].slice(1, 4).toLowerCase());
  return s.replace(/\([^)]*\)/g, '').replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 30);
}

/** "Nov 5, 2026" -> "2026-11-05"; anything unreadable -> null. */
function isoDay(v: string): string | null {
  const s = String(v || '').trim();
  if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const t = Date.parse(s);
  if (isNaN(t)) return null;
  const d = new Date(t);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

const cell = (r: unknown[], i: number): string => (i >= 0 && r[i] != null ? String(r[i]).trim() : '');

/** Every open Sanad task across the hubs (duplicates within a hub collapsed). Cached 5 minutes. */
export async function loadSanadTasks(): Promise<ApiRows<SanadTaskRow>> {
  if (!sheetsReady()) return { rows: [], source: 'sample' as const };
  return cached('sheets:sanad:tasks', async () => {
    const ranges: string[] = [];
    for (const h of HUBS) ranges.push(`'${h.prefix}Tasks'!A1:J1000`, `'${h.prefix}Team'!A1:E100`);
    const got = await valuesBatchGet(sanadSpreadsheetId(), ranges);
    const rows: SanadTaskRow[] = [];
    // Everyone on any hub's team, for owners named on a different hub's task.
    const allPeople: { keys: string[]; email: string }[] = [];
    const teams = HUBS.map((_, i) => {
      const team = got[i * 2 + 1] || [];
      const head = (team[0] || []).map((h) => String(h ?? '').trim().toLowerCase());
      const ni = head.indexOf('name');
      const ei = head.indexOf('email');
      const ai = head.findIndex((h) => h.startsWith('also called'));
      const people = team.slice(1).map((r) => {
        const email = cell(r, ei).toLowerCase();
        const keys = [cell(r, ni), email, ...cell(r, ai).split(',')].map((k) => k.trim().toLowerCase()).filter(Boolean);
        return { keys, email };
      }).filter((p) => p.email);
      allPeople.push(...people);
      return people;
    });
    const emailFor = (owner: string, hubIdx: number): string => {
      const o = owner.trim().toLowerCase();
      if (!o) return '';
      const hit = teams[hubIdx].find((p) => p.keys.includes(o)) || allPeople.find((p) => p.keys.includes(o));
      return hit ? hit.email : '';
    };
    HUBS.forEach((hub, hi) => {
      const tasks = got[hi * 2] || [];
      if (!tasks.length) return;
      const head = tasks[0].map((h) => String(h ?? '').trim().toLowerCase());
      const col = (name: string) => head.findIndex((h) => h === name || h.startsWith(name + ' '));
      const c = { project: col('project'), task: col('task'), owner: col('owner'), due: col('due'), priority: col('priority'), status: col('status'), source: col('source'), added: col('added') };
      const seen = new Set<string>();
      tasks.slice(1).forEach((r, n) => {
        const task = cell(r, c.task);
        const status = cell(r, c.status);
        if (!task || CLOSED.has(status.toLowerCase())) return;
        const project = cell(r, c.project);
        const owner = cell(r, c.owner);
        const key = [project, task, owner].join('|').toLowerCase();
        if (seen.has(key)) return;
        seen.add(key);
        rows.push({
          id: `${hub.prefix.trim() || 'HD'}-${n + 2}`,
          hub: hub.name,
          depts: hub.depts,
          project,
          bldg: sanadBldg(project),
          task,
          owner,
          owner_email: emailFor(owner, hi),
          due: isoDay(cell(r, c.due)),
          status: status || 'Not started',
          priority: cell(r, c.priority),
          source: cell(r, c.source),
          added: cell(r, c.added),
        });
      });
    });
    // Approved rows on the Meeting Tasks tab stay there (nothing is copied to a hub Tasks tab,
    // Dec 9, 2026), so the Agenda and "my tasks" read them from there too.
    const { loadApprovedMeetingTasks } = await import('./sanadInbox');
    const have = new Set(rows.map((r) => [r.project, r.task, r.owner].join('|').toLowerCase()));
    for (const r of await loadApprovedMeetingTasks().catch(() => [] as SanadTaskRow[])) {
      const k = [r.project, r.task, r.owner].join('|').toLowerCase();
      if (have.has(k)) continue;
      have.add(k);
      const byName = allPeople.find((p) => p.keys.includes(r.owner.trim().toLowerCase()));
      rows.push({ ...r, owner_email: byName ? byName.email : '' });
    }
    rows.sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999') || a.hub.localeCompare(b.hub) || a.task.localeCompare(b.task));
    return { rows, source: 'live' as const };
  });
}

/** The signed-in user's open Sanad tasks: owner email matches, or (no email on the team) the full name exactly. First names alone never match: several people share one. */
export async function loadMySanadTasks(email: string, name: string): Promise<ApiRows<SanadTaskRow>> {
  const all = await loadSanadTasks();
  const e = email.trim().toLowerCase();
  const full = name.trim().toLowerCase();
  const rows = all.rows.filter((t) => {
    if (t.owner_email) return t.owner_email === e;
    const o = t.owner.trim().toLowerCase();
    return !!o && o === full;
  });
  return { rows, source: all.source };
}
