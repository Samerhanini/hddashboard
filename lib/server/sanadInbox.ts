import { tier1Of } from '../departments';
import { loadMeetingDepts } from './meetingDepts';
import type { MeetingDeptRow, SanadMeeting, SanadPending, SanadPendingItem, SanadProject, SanadSentItem, SanadTaskRow } from '../types';
import { bust } from './cache';
import { deleteRowsFor, sheetIdsFor, sheetsReady, valuesAppendFor, valuesBatchGet, valuesBatchUpdateFor } from './googleSheets';
import { HUBS, sanadBldg, sanadSpreadsheetId } from './sanad';

// The Sanad view (Dec 8, 2026): meeting next steps are approved on the
// dashboard instead of in a Google Chat card. Sanad (with its "Meeting
// approval" setting on Dashboard) writes each next step to its hub's Inbox
// tab: Captured, Project, Suggested task, Suggested owner, Due, Source
// ("Meeting: <title>, <yyyy-MM-dd>"), Link (the Gemini notes doc), Action.
// Rows with a blank Action are pending. Approving appends the task to the
// chosen project's hub Tasks tab and fills Action, so Sanad and people
// reading the sheet can see what happened. Dropping only fills Action.
// Each person sees only the meetings on their own Google Calendar.
// The service account needs Editor on the Master Sheet for the writes.

const CAL_API = 'https://www.googleapis.com/calendar/v3';
const TZ = 'America/New_York';

const cell = (r: unknown[], i: number): string => (i >= 0 && r[i] != null ? String(r[i]).trim() : '');
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const colLetter = (i: number) => String.fromCharCode(65 + i);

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

/**
 * Meeting approval moved from Sanad's Chat card to the dashboard on this day.
 * Inbox rows captured before it belong to the Chat flow (they were handled
 * there, often reworded, so they can't be matched to a Tasks row), so the
 * Sanad view leaves them alone.
 */
const DASHBOARD_APPROVAL_SINCE = '2026-12-08';

/** "2026-12-10" -> "Dec 10, 2026" (the Tasks tab's date style). */
function sheetDate(iso: string | null): string {
  if (!iso) return '';
  const [y, m, d] = iso.split('-').map(Number);
  return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(y, m - 1, d)));
}

const todayIso = () => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

/** "Meeting: HD-609 x 744 Project Meeting, 2026-12-01" -> title + date. */
function parseSource(source: string): { title: string; date: string | null } {
  const m = source.match(/^\s*meeting:\s*(.*?),\s*(\d{4}-\d{2}-\d{2})\s*$/i);
  if (m) return { title: m[1].trim(), date: m[2] };
  return { title: source.replace(/^\s*meeting:\s*/i, '').trim() || 'Other items', date: null };
}

/** Words that identify a project in free text: its number ("744") or its first word ("Rust"). */
function projectKeys(name: string): string[] {
  const n = norm(name.replace(/\([^)]*\)/g, ''));
  const num = n.match(/\b\d{2,}\b/);
  if (num) return [num[0]];
  const first = n.split(' ')[0];
  return first && first.length >= 4 ? [first] : [n];
}

function guessProject(text: string, projects: SanadProject[]): string {
  const t = ' ' + norm(text) + ' ';
  const hits = projects.filter((p) => projectKeys(p.name).some((k) => t.includes(' ' + k + ' ')));
  const names = new Set(hits.map((p) => p.name.toLowerCase()));
  return names.size === 1 ? hits[0].key : '';
}

/** Task text + meeting title + date, for spotting a task that is already on a Tasks tab. */
function approvedKey(task: string, source: string): string {
  if (!task || !source) return '';
  const { title, date } = parseSource(source);
  return `${norm(task)}|${norm(title)}|${date || ''}`;
}

// Repeat tasks (Dec 9, 2026, Aldeeri): a new meeting note that is the same task as one
// already approved shows as an update to it. Same meeting (title) or same project, the
// same hub or a shared department, and at least two shared words making up 60% of the
// shorter task. The person confirms each one; nothing is merged on its own.
const REPEAT_STOP = new Set(['the', 'and', 'for', 'with', 'from', 'into', 'about', 'that', 'this', 'will', 'need', 'needs', 'send', 'make', 'get', 'follow', 'up', 'on', 'to', 'of', 'all', 'our', 'its', 'are', 'has', 'have', 'next', 'week', 'meeting', 'team']);
function repeatWords(text: string): Set<string> {
  return new Set(norm(text).split(' ').filter((w) => w.length >= 3 && !REPEAT_STOP.has(w)).map((w) => (w.length > 5 ? w.replace(/(ing|ed|es|s)$/, '') : w.replace(/s$/, ''))));
}
function findRepeat(it: SanadPendingItem, sent: SanadSentItem[]): SanadPendingItem['match'] {
  const w = repeatWords(it.task);
  if (w.size < 2) return undefined;
  const title = norm(parseSource(it.source).title);
  let best: SanadSentItem | undefined;
  let bestScore = 0;
  for (const s of sent) {
    if (s.id.startsWith('MOCK|')) continue;
    const near = s.hub === it.hub || (it.depts || []).some((d) => (s.depts || []).includes(d));
    if (!near) continue;
    const sameMeeting = !!title && title !== 'other items' && norm(parseSource(s.source).title) === title;
    const sameProject = !!it.project && it.project === s.project;
    if (!sameMeeting && !sameProject) continue;
    // The project's own name ("744 Broad") is in most of its tasks, so it doesn't count.
    const pw = repeatWords(`${s.projectName} ${it.project.split('|').slice(1).join(' ')}`);
    const a = [...w].filter((x) => !pw.has(x));
    const sw = [...repeatWords(s.task)].filter((x) => !pw.has(x));
    if (a.length < 2 || sw.length < 2) continue;
    let shared = 0;
    for (const x of a) if (sw.includes(x)) shared++;
    if (shared < 2) continue;
    const score = shared / Math.min(a.length, sw.length);
    if (score >= 0.6 && score > bestScore) { best = s; bestScore = score; }
  }
  return best ? { id: best.id, task: best.task, projectName: best.projectName, owner: best.owner, due: best.due } : undefined;
}

const CLOSED_STATUS = new Set(['done', 'cancelled', 'canceled', 'dropped', 'closed', 'removed']);

/** An open Tasks-tab row with its sheet position and raw cells (to copy or restore it). */
type SentRaw = SanadSentItem & { prefix: string; row: number; head: string[]; values: unknown[] };

type TabCols = { task: number; owner: number; due: number; action: number; status: number; decidedBy: number; decidedAt: number; project: number; dept: number; notes?: number };
/** sheet: the tab the row lives on (a hub's Inbox, or a Meeting Tasks tab). */
type Raw = SanadPendingItem & { prefix: string; row: number; sheet: string; link: string; title: string; date: string | null; cols: TabCols };
/** An approved Meeting Tasks row, shown as a current task (it stays on its tab; nothing is copied). */
type TabSent = SanadSentItem & { prefix: string; row: number; sheet: string; cols: TabCols };

/**
 * Every pending Inbox row and every project, across the hubs (no calendar filter).
 * A row whose task is already on a hub Tasks tab from the same meeting (for
 * example, confirmed earlier on Sanad's Chat card) is not pending: it was
 * approved before, so it never asks to be approved again.
 */
async function loadRaw(): Promise<{ projects: SanadProject[]; people: { hub: string; name: string; email: string }[]; items: Raw[]; sent: SentRaw[]; approved: Set<string> }> {
  const ranges: string[] = [];
  for (const h of HUBS) ranges.push(`'${h.prefix}Inbox'!A1:H1000`, `'${h.prefix}Projects'!A1:A100`, `'${h.prefix}Team'!A1:E100`, `'${h.prefix}Tasks'!A1:I3000`);
  const got = await valuesBatchGet(sanadSpreadsheetId(), ranges);
  const projects: SanadProject[] = [];
  const people: { hub: string; name: string; email: string }[] = [];
  HUBS.forEach((h, i) => {
    const seenP = new Set<string>();
    const team = got[i * 4 + 2] || [];
    const th = (team[0] || []).map((x) => String(x ?? '').trim().toLowerCase());
    const ec = th.findIndex((x) => x.includes('email'));
    for (const r of team.slice(1)) {
      const name = cell(r, 0);
      if (!name || name.toLowerCase() === 'name' || seenP.has(name.toLowerCase())) continue;
      seenP.add(name.toLowerCase());
      people.push({ hub: h.name, name, email: cell(r, ec).toLowerCase() });
    }
    const seen = new Set<string>();
    for (const r of (got[i * 4 + 1] || []).slice(1)) {
      const name = cell(r, 0);
      if (!name || name.toLowerCase() === 'project' || seen.has(name.toLowerCase())) continue;
      seen.add(name.toLowerCase());
      projects.push({ key: `${h.prefix}|${name}`, hub: h.name, prefix: h.prefix, name });
    }
  });
  // Tasks already approved (in any hub), keyed by task text + meeting; and
  // the open ones per project, for the project filter.
  const approved = new Set<string>();
  const sent: SentRaw[] = [];
  HUBS.forEach((h, i) => {
    const tasks = got[i * 4 + 3] || [];
    if (!tasks.length) return;
    const head = tasks[0].map((x) => String(x ?? '').trim().toLowerCase());
    const col = (name: string) => head.findIndex((x) => x === name || x.startsWith(name));
    const t = head.findIndex((x) => x === 'task');
    const s = head.findIndex((x) => x === 'source');
    const pj = col('project');
    const ow = col('owner');
    const du = col('due');
    const st = col('status');
    if (t < 0 || s < 0) return;
    const own = projects.filter((p) => p.prefix === h.prefix);
    tasks.slice(1).forEach((r, n) => {
      const k = approvedKey(cell(r, t), cell(r, s));
      if (k) approved.add(k);
      const task = cell(r, t);
      const pname = cell(r, pj);
      const status = cell(r, st);
      if (!task || CLOSED_STATUS.has(status.toLowerCase())) return;
      const p = pname ? own.find((x) => x.name.toLowerCase() === pname.toLowerCase()) : undefined;
      sent.push({
        id: `${h.prefix}|${n + 2}`,
        hub: h.name,
        project: p ? p.key : '',
        projectName: pname,
        task,
        owner: cell(r, ow),
        due: isoDay(cell(r, du)),
        status: status || 'Not started',
        source: cell(r, s),
        prefix: h.prefix,
        row: n + 2,
        head,
        values: head.map((_x, j) => (r[j] == null ? '' : r[j])),
      });
    });
  });
  const items: Raw[] = [];
  HUBS.forEach((h, i) => {
    const inbox = got[i * 4] || [];
    if (!inbox.length) return;
    const head = inbox[0].map((x) => String(x ?? '').trim().toLowerCase());
    const col = (name: string) => head.findIndex((x) => x === name || x.startsWith(name));
    const c = { captured: col('captured'), project: col('project'), task: col('suggested task'), owner: col('suggested owner'), due: col('due'), source: col('source'), link: col('link'), action: col('action') };
    if (c.task < 0 || c.action < 0) return;
    const own = projects.filter((p) => p.prefix === h.prefix);
    inbox.slice(1).forEach((r, n) => {
      const task = cell(r, c.task);
      if (!task || cell(r, c.action)) return;
      const captured = isoDay(cell(r, c.captured));
      if (captured && captured < DASHBOARD_APPROVAL_SINCE) return;
      const source = cell(r, c.source);
      const k = approvedKey(task, source);
      if (k && approved.has(k)) return;
      const { title, date } = parseSource(source);
      const named = cell(r, c.project);
      const exact = named ? own.find((p) => p.name.toLowerCase() === named.toLowerCase()) || projects.find((p) => p.name.toLowerCase() === named.toLowerCase()) : undefined;
      items.push({
        id: `${h.prefix}|${n + 2}`,
        hub: h.name,
        task,
        owner: cell(r, c.owner),
        due: isoDay(cell(r, c.due)),
        source,
        project: exact ? exact.key : guessProject(task, own) || guessProject(task, projects),
        prefix: h.prefix,
        row: n + 2,
        sheet: `${h.prefix}Inbox`,
        link: cell(r, c.link),
        title,
        date,
        cols: { task: c.task, owner: c.owner, due: c.due, action: c.action, status: -1, decidedBy: -1, decidedAt: -1, project: c.project, dept: -1 },
      });
    });
  });
  return { projects, people, items, sent, approved };
}

type CalEvent = { id: string; series: string; ical: string; title: string; start: string; docs: string[] };

/**
 * Test tab (Dec 9, 2026): "Mock Meeting Tasks" on Sanad's sheet holds approved-task rows
 * (Dept, Project, Task, Owner, Due, Priority, Status, Next step / notes, Source, Added,
 * Approved by) for trying the Sanad page. They show as current tasks under their
 * department, read-only (they are not on a hub's Tasks tab, so moves refuse them).
 * SANAD_MOCK_TAB names the tab; set it to "off" to hide them.
 */
const MOCK_HUB: Record<string, string> = {
  HD: 'Development', 'HD+BS': 'HD + BS Joint', JT: 'HD + BS Joint', BS: 'Brick Studios', UC: 'Urban Core',
  SK: 'Property Management', PM: 'Property Management', AI: 'AI', MK: 'Marketing', AC: 'Accounting',
};
async function loadMockTasks(projects: SanadProject[]): Promise<SanadSentItem[]> {
  const tab = (process.env.SANAD_MOCK_TAB ?? 'Mock Meeting Tasks').trim();
  if (!tab || tab.toLowerCase() === 'off') return [];
  let rows: unknown[][] = [];
  try { [rows = []] = await valuesBatchGet(sanadSpreadsheetId(), [`'${tab}'!A1:K1000`]); } catch { return []; }
  if (!rows.length) return [];
  const head = rows[0].map((x) => String(x ?? '').trim().toLowerCase());
  const col = (name: string) => head.findIndex((x) => x === name || x.startsWith(name));
  const c = { dept: col('dept'), project: col('project'), task: col('task'), owner: col('owner'), due: col('due'), status: col('status'), source: col('source') };
  if (c.task < 0 || c.dept < 0) return [];
  const out: SanadSentItem[] = [];
  rows.slice(1).forEach((r, n) => {
    const task = cell(r, c.task);
    const status = cell(r, c.status);
    const code = cell(r, c.dept).toUpperCase().replace(/\s+/g, '');
    const hub = MOCK_HUB[code];
    if (!task || !hub || CLOSED_STATUS.has(status.toLowerCase())) return;
    const pname = cell(r, c.project);
    const p = pname ? projects.find((x) => x.hub === hub && x.name.toLowerCase() === pname.toLowerCase()) : undefined;
    const depts = code.split('+').map((x) => tier1Of(x === 'PM' ? 'SK' : x)).filter((x): x is NonNullable<typeof x> => !!x);
    out.push({ id: `MOCK|${n + 2}`, hub, project: p ? p.key : '', projectName: pname, task, owner: cell(r, c.owner), due: isoDay(cell(r, c.due)), status: status || 'Not started', source: cell(r, c.source), depts });
  });
  return out;
}

/**
 * Sanad's own meeting-task tabs (Dec 9, 2026): "Meeting Tasks" (Sanad writes every
 * meeting's next steps there: Captured, Dept, Project, Task, Owner, Due, Meeting,
 * Meeting date, Notes link, Approver, Status, Decided by, Decided at, ...) and the
 * "Mock Meeting Inbox" test tab (Dept, Captured, Project, Suggested task, Suggested
 * owner, Due, Source, Link, Action). The tab holds every task; the dashboard maps,
 * approves and drops them in place (Dec 9): approving writes Status "Approved",
 * Decided by / at, Project and Dept on the row itself and copies nothing to a hub's
 * Tasks tab; dropping writes Status "Dropped". The test tab has no Status, so its
 * Action cell carries the note, as a hub Inbox does. Open rows join Waiting under
 * their department (Dept, plus any meeting ticks) or "No department"; approved rows
 * are current tasks.
 */
export const MEETING_TASK_TABS: { tab: string; prefix: string }[] = [
  { tab: 'Meeting Tasks', prefix: 'MT' },
  { tab: 'Mock Meeting Inbox', prefix: 'MI' },
];
const tabOfPrefix = (prefix: string) => MEETING_TASK_TABS.find((t) => t.prefix === prefix);
export const isTabId = (id: string) => MEETING_TASK_TABS.some((t) => id.startsWith(`${t.prefix}|`));
const OPEN_STATUS = new Set(['', 'pending', 'waiting', 'new', 'open']);
/** The Dept code Sanad's tabs use for a hub. */
const HUB_DEPT: Record<string, string> = {
  Development: 'HD', 'HD + BS Joint': 'HD+BS', 'Brick Studios': 'BS', 'Urban Core': 'UC',
  'Property Management': 'PM', AI: 'AI', Marketing: 'MK', Accounting: 'AC',
};
const deptsOfCode = (code: string) => (code === 'JT' ? ['HD', 'BS']
  : code.split('+').map((x) => tier1Of(x === 'PM' ? 'SK' : x)).filter((x): x is NonNullable<typeof x> => !!x));
const isApprovedNote = (s: string) => s.toLowerCase().startsWith('approved');
async function loadMeetingTaskTabs(projects: SanadProject[]): Promise<{ pending: Raw[]; approved: TabSent[] }> {
  const pending: Raw[] = [];
  const approved: TabSent[] = [];
  const got = await Promise.all(MEETING_TASK_TABS.map((t) =>
    valuesBatchGet(sanadSpreadsheetId(), [`'${t.tab}'!A1:P3000`]).then(([v]) => v || []).catch(() => [] as unknown[][])));
  MEETING_TASK_TABS.forEach((t, ti) => {
    const rows = got[ti];
    if (!rows.length) return;
    const head = rows[0].map((x) => String(x ?? '').trim().toLowerCase());
    const exact = (...names: string[]) => head.findIndex((x) => names.includes(x));
    const c = {
      dept: exact('dept', 'department'), project: exact('project'), task: exact('task', 'suggested task'), owner: exact('owner', 'suggested owner'),
      due: exact('due'), meeting: exact('meeting'), mdate: exact('meeting date'), source: exact('source'), link: exact('notes link', 'link'),
      status: exact('status'), action: exact('action'), decidedBy: exact('decided by'), decidedAt: exact('decided at'),
      notes: exact('notes', 'note', 'updates', 'update', 'history'),
    };
    // A row needs a Status or an Action cell to record a decision.
    if (c.task < 0 || (c.status < 0 && c.action < 0)) return;
    const cols: TabCols = { task: c.task, owner: c.owner, due: c.due, action: c.action, status: c.status, decidedBy: c.decidedBy, decidedAt: c.decidedAt, project: c.project, dept: c.dept, notes: c.notes };
    rows.slice(1).forEach((r, n) => {
      const task = cell(r, c.task);
      if (!task) return;
      const status = cell(r, c.status);
      const action = cell(r, c.action);
      const isOpen = !action && OPEN_STATUS.has(status.toLowerCase());
      const isApproved = c.status >= 0 ? status.toLowerCase() === 'approved' : isApprovedNote(action);
      if (!isOpen && !isApproved) return;
      const code = cell(r, c.dept).toUpperCase().replace(/\s+/g, '');
      const hub = MOCK_HUB[code] || '';
      const mdate = isoDay(cell(r, c.mdate));
      const source = c.source >= 0 ? cell(r, c.source) : `Meeting: ${cell(r, c.meeting)}${mdate ? `, ${mdate}` : ''}`;
      const pname = cell(r, c.project);
      const own = projects.filter((p) => p.hub === hub);
      const p = pname ? own.find((x) => x.name.toLowerCase() === pname.toLowerCase()) || projects.find((x) => x.name.toLowerCase() === pname.toLowerCase()) : undefined;
      const depts = deptsOfCode(code);
      const id = `${t.prefix}|${n + 2}`;
      if (isApproved) {
        approved.push({ id, hub: p ? p.hub : hub, project: p ? p.key : '', projectName: pname, task, owner: cell(r, c.owner), due: isoDay(cell(r, c.due)),
          status: 'Approved', source, depts, prefix: t.prefix, row: n + 2, sheet: t.tab, cols });
        return;
      }
      const { title, date } = parseSource(source);
      pending.push({
        id, hub, task, owner: cell(r, c.owner), due: isoDay(cell(r, c.due)), source,
        project: p ? p.key : guessProject(task, own) || '', depts,
        prefix: t.prefix, row: n + 2, sheet: t.tab, link: cell(r, c.link), title, date, cols,
      });
    });
  });
  return { pending, approved };
}

/** Titles and attached doc ids of the person's calendar events around each date (and the events, to tag a meeting's departments). */
async function calendarFor(token: string, dates: string[]): Promise<{ titles: Set<string>; docs: Set<string>; events: CalEvent[] } | { error: string }> {
  const titles = new Set<string>();
  const docs = new Set<string>();
  const events: CalEvent[] = [];
  const headers = { Authorization: `Bearer ${token}` };
  // One request over the whole span (Meeting Tasks can hold weeks of meetings), not one per date.
  const sorted = [...dates].sort();
  for (const [lo, hi] of sorted.length ? [[sorted[0], sorted[sorted.length - 1]]] : []) {
    const [y, m, day] = lo.split('-').map(Number);
    const [y2, m2, day2] = hi.split('-').map(Number);
    const q = new URLSearchParams({
      timeMin: new Date(Date.UTC(y, m - 1, day - 1)).toISOString(),
      timeMax: new Date(Date.UTC(y2, m2 - 1, day2 + 2)).toISOString(),
      singleEvents: 'true',
      maxResults: '2500',
      fields: 'items(id,recurringEventId,iCalUID,summary,start(dateTime,date),attachments(fileId,fileUrl))',
    });
    const res = await fetch(`${CAL_API}/calendars/primary/events?${q.toString()}`, { headers });
    if (!res.ok) {
      // Google's error body names the cause; keep only its short status/reason words, never anything token-like.
      const body = (await res.json().catch(() => ({}))) as { error?: { status?: string; errors?: { reason?: string }[]; details?: { reason?: string }[] } };
      const words = [body.error?.status, ...(body.error?.details || []).map((x) => x.reason), ...(body.error?.errors || []).map((x) => x.reason)]
        .filter((x): x is string => !!x && /^[A-Za-z_]{3,60}$/.test(x));
      const why = [...new Set(words)].join(' ') || `HTTP_${res.status}`;
      console.error('sanad calendar lookup failed', res.status, why);
      return { error: why };
    }
    const body = (await res.json().catch(() => ({}))) as { items?: { id?: string; recurringEventId?: string; iCalUID?: string; summary?: string; start?: { dateTime?: string; date?: string }; attachments?: { fileId?: string; fileUrl?: string }[] }[] };
    for (const ev of body.items || []) {
      if (ev.summary) titles.add(norm(ev.summary));
      const evDocs: string[] = [];
      for (const a of ev.attachments || []) {
        if (a.fileId) evDocs.push(a.fileId);
        const m = (a.fileUrl || '').match(/\/d\/([\w-]{20,})/);
        if (m) evDocs.push(m[1]);
      }
      evDocs.forEach((x) => docs.add(x));
      const start = ev.start?.dateTime || ev.start?.date || '';
      if (ev.id && start && !events.some((x) => x.id === ev.id)) events.push({ id: ev.id, series: ev.recurringEventId || '', ical: ev.iCalUID || '', title: ev.summary || '', start, docs: evDocs });
    }
  }
  return { titles, docs, events };
}

/**
 * Departments ticked on the calendar meeting a Sanad item came from (Meetings page,
 * "Meeting Departments" tab): same date (the event's start) and the same title, or
 * one title holding the other once both are 8+ characters, as the calendar check does.
 */
function meetingDeptsFinder(rows: MeetingDeptRow[]) {
  const byDate = new Map<string, MeetingDeptRow[]>();
  for (const r of rows) {
    if (!r.depts.length) continue;
    const d = r.start.slice(0, 10);
    if (!byDate.has(d)) byDate.set(d, []);
    byDate.get(d)!.push(r);
  }
  return (source: string): string[] => {
    const { title, date } = parseSource(source);
    const t = norm(title);
    if (!date || !t) return [];
    const out = new Set<string>();
    for (const r of byDate.get(date) || []) {
      const x = norm(r.title);
      if (x === t || (x.length >= 8 && t.length >= 8 && (x.includes(t) || t.includes(x)))) r.depts.forEach((d) => out.add(d));
    }
    return [...out];
  };
}

const docId = (link: string) => (link.match(/\/d\/([\w-]{20,})/) || [])[1] || '';

function groupMeetings(items: Raw[]): SanadMeeting[] {
  const out = new Map<string, SanadMeeting>();
  for (const it of items) {
    const key = `${norm(it.title)}|${it.date || ''}`;
    let m = out.get(key);
    if (!m) {
      m = { key, title: it.title, date: it.date, link: it.link, items: [] };
      out.set(key, m);
    }
    if (!m.link && it.link) m.link = it.link;
    m.items.push({ id: it.id, hub: it.hub, task: it.task, owner: it.owner, due: it.due, source: it.source, project: it.project, depts: it.depts || [] });
  }
  return [...out.values()].sort((a, b) => (b.date || '').localeCompare(a.date || '') || a.title.localeCompare(b.title));
}

/**
 * The pending meetings this person may see: those on their Google Calendar
 * (same title on that date, or the notes doc attached to the event).
 * token: the person's own Google token; null in a preview or before the
 * calendar scope was granted, and then no meetings are shown.
 */
/** Approved Meeting Tasks rows as Sanad task rows (for the Agenda and "my tasks"); mock rows left out. */
export async function loadApprovedMeetingTasks(): Promise<SanadTaskRow[]> {
  if (!sheetsReady()) return [];
  const { approved } = await loadMeetingTaskTabs([]);
  return approved.filter((r) => !r.id.startsWith('MOCK|')).map((r) => ({
    id: r.id, hub: r.hub, depts: r.depts || [], project: r.projectName, bldg: sanadBldg(r.projectName), task: r.task,
    owner: r.owner, owner_email: '', due: r.due, status: 'Approved', priority: '', source: r.source, added: '',
  }));
}

export async function loadSanadPending(token: string | null, previewing: boolean, me?: { email: string; name: string }): Promise<SanadPending & { raw: Raw[]; sentRaw: SentRaw[]; tabSent: TabSent[] }> {
  if (!sheetsReady()) return { projects: [], people: [], meetings: [], sent: [], myNames: [], calendar: 'sample', raw: [], sentRaw: [], tabSent: [] };
  const [{ projects, people: team, items: rawItems, sent: sentRaw, approved: onTasks }, tags] = await Promise.all([
    loadRaw(),
    // Meeting department ticks are extra: if the tab can't be read, Sanad still loads.
    loadMeetingDepts().then((r) => r.rows).catch(() => [] as MeetingDeptRow[]),
  ]);
  const deptsOf = meetingDeptsFinder(tags);
  const items = rawItems.map((it) => ({ ...it, depts: deptsOf(it.source) }));
  const [mock, tabs] = await Promise.all([loadMockTasks(projects), loadMeetingTaskTabs(projects)]);
  // Meeting Tasks rows: skip any already in a hub Inbox or already on a hub Tasks tab
  // (same task + meeting, e.g. approved earlier on Sanad's Chat card); add meeting ticks.
  const seenTask = new Set(items.map((it) => approvedKey(it.task, it.source)));
  const known = (task: string, source: string) => { const k = approvedKey(task, source); return !!k && (seenTask.has(k) || onTasks.has(k)); };
  const extra = tabs.pending
    .filter((it) => !known(it.task, it.source))
    .map((it) => ({ ...it, depts: [...new Set([...(it.depts || []), ...deptsOf(it.source)])] }));
  const tabSent = tabs.approved.filter((x) => { const k = approvedKey(x.task, x.source); return !k || !onTasks.has(k); });
  const strip = ({ prefix: _p, row: _r, sheet: _s, cols: _c, ...x }: TabSent): SanadSentItem => x;
  const sent: SanadSentItem[] = [
    ...sentRaw.map((x) => ({ id: x.id, hub: x.hub, project: x.project, projectName: x.projectName, task: x.task, owner: x.owner, due: x.due, status: x.status, source: x.source, depts: deptsOf(x.source) })),
    ...tabSent.map((x) => ({ ...strip(x), depts: [...new Set([...(x.depts || []), ...deptsOf(x.source)])] })),
    ...mock.map((x) => ({ ...x, depts: [...new Set([...(x.depts || []), ...deptsOf(x.source)])] })),
  ];
  // The names this person goes by on Sanad's Team tabs (matched by email), for "My tasks only".
  const myNames = (() => {
    if (!me) return [];
    const e = me.email.trim().toLowerCase();
    const local = e.split('@')[0];
    const names = new Set<string>();
    for (const t of team) if (t.email && (t.email === e || t.email.split('@')[0] === local)) names.add(t.name);
    if (me.name) names.add(me.name);
    return [...names];
  })();
  const people = team.map((t) => ({ hub: t.hub, name: t.name }));
  const base = { projects, people, sent, sentRaw, tabSent, myNames };
  if (previewing) return { ...base, meetings: [], calendar: 'preview', raw: [] };
  if (!token) return { ...base, meetings: [], calendar: 'unavailable', calendarReason: 'no-token', raw: [] };
  const dates = [...new Set([...items, ...extra].map((i) => i.date).filter((d): d is string => !!d))];
  // With nothing pending, still look at today's calendar so a missing permission shows up at once.
  const cal = await calendarFor(token, dates.length ? dates : [new Date().toISOString().slice(0, 10)]);
  if ('error' in cal) return { ...base, meetings: [], calendar: 'unavailable', calendarReason: cal.error, raw: [] };
  const isMine = (it: Raw) => {
    if (!it.date) return false;
    const d = docId(it.link);
    if (d && cal.docs.has(d)) return true;
    const t = norm(it.title);
    return !!t && [...cal.titles].some((x) => x === t || (x.length >= 8 && t.length >= 8 && (x.includes(t) || t.includes(x))));
  };
  const mine = [...items, ...extra].filter(isMine).map((it) => {
    const match = findRepeat(it, sent);
    return match ? { ...it, match } : it;
  });
  // Each meeting's calendar event (its notes doc attached, else same date and title), so a
  // drop on a department square can tick that department on the Meetings calendar.
  const meetings = groupMeetings(mine).map((m) => {
    const d = docId(m.link);
    const t = norm(m.title);
    const ev = (d && cal.events.find((e) => e.docs.includes(d)))
      || cal.events.find((e) => {
        if (e.start.slice(0, 10) !== m.date) return false;
        const x = norm(e.title);
        return !!x && !!t && (x === t || (x.length >= 8 && t.length >= 8 && (x.includes(t) || t.includes(x))));
      });
    // A tick on a repeating meeting is saved under the series id (or shares its iCal UID).
    const fromTags = ev ? tags.filter((r) => r.id === ev.id || (!!ev.series && r.id === ev.series) || (!!ev.ical && r.ical === ev.ical)).flatMap((r) => r.depts) : [];
    const depts = [...new Set([...fromTags, ...m.items.flatMap((i) => i.depts || [])])];
    return { ...m, depts, ticked: [...new Set(fromTags)],
    // Saved under the series id for a repeating meeting, as the Meetings page does.
    event: ev ? { id: ev.series || ev.id, ical: ev.ical, title: ev.title, start: ev.start } : null };
  });
  return { ...base, meetings, calendar: 'ok', raw: mine };
}

/** The person's pending items for a write; a calendar failure is its own error, not "already handled". */
async function pendingForWrite(token: string | null) {
  const p = await loadSanadPending(token, false);
  if (p.calendar !== 'ok') {
    const why = p.calendarReason ? ` (Google says: ${p.calendarReason})` : '';
    throw Object.assign(new Error(`Couldn’t check your Google Calendar just now, so nothing was changed${why}. Try again in a minute.`), { status: 503 });
  }
  return p;
}

/**
 * Approve (to a project) or drop pending items. Only items the person can
 * see (their meetings, still pending) are touched; anything else is refused.
 */

/**
 * The project a dashboard approve / move points at: one of Sanad's Projects-tab rows, or
 * (Dec 9, 2026) a Zoho project from the Meetings page's project squares, keyed
 * `${hub prefix}|${Zoho project name}`; its tasks go to that hub's Tasks tab under the Zoho name.
 */
/** Dec 10, 2026 (Aldeeri): "map to no project, so it becomes a department task". Key `dept:HD`:
 *  the row gets Dept and an empty Project; hub inbox rows go to the department's hub Tasks tab. */
const DEPT_HUB: Record<string, string> = { HD: '', VN: '', OP: '', BS: 'BS ', UC: 'UC ', SK: 'PM ' };
/** The Dept code written for a department task (Sanad calls SK "PM"). */
const deptCell = (p: SanadProject) => (p.dept ? (p.dept === 'SK' ? 'PM' : p.dept) : HUB_DEPT[p.hub] || '');
function findProject(projects: SanadProject[], key: string | null | undefined): SanadProject | undefined {
  if (!key) return undefined;
  const dm = key.match(/^dept:([A-Z]{2})$/);
  if (dm) {
    const prefix = DEPT_HUB[dm[1]];
    const hub = prefix === undefined ? undefined : HUBS.find((h) => h.prefix === prefix);
    return hub ? { key, hub: hub.name, prefix, name: '', dept: dm[1] } : undefined;
  }
  const hit = projects.find((p) => p.key === key);
  if (hit) return hit;
  const at = key.indexOf('|');
  if (at < 0) return undefined;
  const prefix = key.slice(0, at);
  const name = key.slice(at + 1).trim();
  const hub = HUBS.find((h) => h.prefix === prefix);
  if (!hub || !name || name.length > 120 || !/^[A-Z]{2}/i.test(name)) return undefined;
  return { key, hub: hub.name, prefix, name };
}

export async function decideSanadItems(opts: {
  token: string | null;
  name: string;
  ids: string[];
  action: 'approve' | 'drop';
  projectKey?: string;
}): Promise<{ done: number; project?: string }> {
  const { projects, raw } = await pendingForWrite(opts.token);
  const byId = new Map(raw.map((r) => [r.id, r]));
  const picked = opts.ids.map((id) => byId.get(id));
  const missing = picked.filter((p) => !p).length;
  if (!picked.length || missing) {
    const what = missing === picked.length ? (picked.length === 1 ? 'This task was' : 'These tasks were') : `${missing} of these ${picked.length} tasks were`;
    throw Object.assign(new Error(`${what} already handled by someone else, so nothing was changed. The list is refreshed now.`), { status: 409 });
  }
  const all = picked as Raw[];
  const items = all.filter((it) => !isTabId(it.id));
  const tabItems = all.filter((it) => isTabId(it.id));
  const by = opts.name || 'dashboard';
  const today = todayIso();
  const sid = sanadSpreadsheetId();
  let project: SanadProject | undefined;
  if (opts.action === 'approve') {
    project = findProject(projects, opts.projectKey);
    if (!project) throw Object.assign(new Error('Pick a project for these tasks.'), { status: 400 });
  }
  if (opts.action === 'approve' && items.length) {
    const [head] = await valuesBatchGet(sid, [`'${project!.prefix}Tasks'!A1:J1`]);
    const h = (head[0] || []).map((x) => String(x ?? '').trim().toLowerCase());
    if (!h.length) throw new Error('That hub’s Tasks tab has no header row.');
    const rows = items.map((it) => {
      const v: Record<string, string> = {
        project: project!.name,
        task: it.task,
        owner: it.owner,
        due: sheetDate(it.due),
        priority: 'Medium',
        status: 'Not started',
        'next step': '',
        source: it.source,
        added: sheetDate(today),
      };
      return h.map((name) => {
        const k = Object.keys(v).find((key) => name === key || name.startsWith(key));
        return k ? v[k] : '';
      });
    });
    await valuesAppendFor(sid, `'${project!.prefix}Tasks'!A1`, rows);
  }
  const note = opts.action === 'approve' ? `Approved on dashboard by ${by}, ${today} → ${project!.name || `${project!.dept} (no project)`}` : `Dropped on dashboard by ${by}, ${today}`;
  const data = items.map((it) => ({ range: `'${it.sheet}'!${colLetter(it.cols.action)}${it.row}`, values: [[note]] }));
  // Meeting Tasks rows: the decision is written on the row itself; nothing is copied anywhere.
  for (const it of tabItems) {
    const put = (col: number, v: string) => { if (col >= 0) data.push({ range: `'${it.sheet}'!${colLetter(col)}${it.row}`, values: [[v]] }); };
    if (it.cols.status >= 0) {
      put(it.cols.status, opts.action === 'approve' ? 'Approved' : 'Dropped');
      put(it.cols.decidedBy, by);
      put(it.cols.decidedAt, today);
    } else put(it.cols.action, note);
    if (project) {
      put(it.cols.project, project.name);
      put(it.cols.dept, deptCell(project));
    }
  }
  await valuesBatchUpdateFor(sid, data);
  bust('sheets:sanad:');
  return { done: all.length, project: project ? project.name || `${project.dept} (no project)` : undefined };
}

/**
 * Fold a pending note into a current task it repeats (Dec 9, 2026, Aldeeri): the current
 * task keeps its row, project, Agenda card and wording; it takes the note's owner and due
 * date when the note has them, and the note's wording is added to its Notes column when the
 * tab has one. The note's own row is marked Merged (Status) or gets an Action note.
 * Sanad's sheet only; nothing is written to Zoho.
 */
export async function mergeSanadItem(opts: { token: string | null; name: string; id: string; target: string }): Promise<{ done: number; task: string }> {
  if (opts.target.startsWith('MOCK|')) throw Object.assign(new Error('Test tasks from the Mock Meeting Tasks tab are read-only, so nothing was changed.'), { status: 400 });
  const p = await pendingForWrite(opts.token);
  const it = p.raw.find((r) => r.id === opts.id);
  if (!it) throw Object.assign(new Error('This note was already handled by someone else. The list is refreshed now.'), { status: 409 });
  const hub = p.sentRaw.find((r) => r.id === opts.target);
  const tab = hub ? undefined : p.tabSent.find((r) => r.id === opts.target);
  if (!hub && !tab) throw Object.assign(new Error('That task was changed or closed in Sanad meanwhile, so nothing was changed. The list is refreshed now.'), { status: 409 });
  const sid = sanadSpreadsheetId();
  const by = opts.name || 'dashboard';
  const today = todayIso();
  const { title, date } = parseSource(it.source);
  const line = `${date || today}: ${it.task}${title && title !== 'Other items' ? ` (${title})` : ''}`;
  const data: { range: string; values: string[][] }[] = [];
  const target = (hub || tab)!;
  if (hub) {
    const col = (name: string) => hub.head.findIndex((x) => x === name || x.startsWith(name));
    const put = (c: number, v: string) => { if (c >= 0) data.push({ range: `'${hub.prefix}Tasks'!${colLetter(c)}${hub.row}`, values: [[v]] }); };
    if (it.owner) put(col('owner'), it.owner);
    if (it.due) put(col('due'), sheetDate(it.due));
    const nc = ['notes', 'note', 'updates', 'update', 'history'].map(col).find((c) => c >= 0) ?? -1;
    if (nc >= 0) { const old = String(hub.values[nc] ?? '').trim(); put(nc, old ? `${old}\n${line}` : line); }
  } else if (tab) {
    const put = (c: number | undefined, v: string) => { if (c != null && c >= 0) data.push({ range: `'${tab.sheet}'!${colLetter(c)}${tab.row}`, values: [[v]] }); };
    if (it.owner) put(tab.cols.owner, it.owner);
    if (it.due) put(tab.cols.due, it.due);
    if (tab.cols.notes != null && tab.cols.notes >= 0) {
      const [[old = ''] = []] = (await valuesBatchGet(sid, [`'${tab.sheet}'!${colLetter(tab.cols.notes)}${tab.row}`]))[0] || [];
      const prev = String(old ?? '').trim();
      put(tab.cols.notes, prev ? `${prev}\n${line}` : line);
    }
  }
  const put = (c: number, v: string) => { if (c >= 0) data.push({ range: `'${it.sheet}'!${colLetter(c)}${it.row}`, values: [[v]] }); };
  if (isTabId(it.id) && it.cols.status >= 0) {
    put(it.cols.status, 'Merged');
    put(it.cols.decidedBy, by);
    put(it.cols.decidedAt, today);
    put(it.cols.project, target.projectName);
  } else put(it.cols.action, `Merged on dashboard by ${by}, ${today} → ${target.task}`);
  await valuesBatchUpdateFor(sid, data);
  bust('sheets:sanad:');
  return { done: 1, task: target.task };
}

/**
 * Fix a pending task before it is approved: its description, owner and due
 * date, written straight to its Inbox row (Suggested task / Suggested owner /
 * Due), so the edit sticks and approval sends the corrected task.
 */
export async function editSanadItem(opts: { token: string | null; id: string; task: string; owner: string; due: string | null }): Promise<void> {
  const { raw } = await pendingForWrite(opts.token);
  const it = raw.find((r) => r.id === opts.id);
  if (!it) throw Object.assign(new Error('This task was already handled by someone else. The list is refreshed now.'), { status: 409 });
  const task = opts.task.trim();
  if (!task) throw Object.assign(new Error('The task can’t be empty.'), { status: 400 });
  const data = [{ range: `'${it.sheet}'!${colLetter(it.cols.task)}${it.row}`, values: [[task]] }];
  if (it.cols.owner >= 0) data.push({ range: `'${it.sheet}'!${colLetter(it.cols.owner)}${it.row}`, values: [[opts.owner.trim()]] });
  if (it.cols.due >= 0) data.push({ range: `'${it.sheet}'!${colLetter(it.cols.due)}${it.row}`, values: [[opts.due || '']] });
  await valuesBatchUpdateFor(sanadSpreadsheetId(), data);
}

/**
 * Undo a drop: clear the Action cell of rows this person dropped on the
 * dashboard, so they are pending again.
 */
export async function restoreSanadItems(opts: { ids: string[]; name: string }): Promise<number> {
  const sid = sanadSpreadsheetId();
  const fromTabs = await restoreTabDrops(opts.ids.filter(isTabId), opts.name);
  const rows = opts.ids.filter((id) => !isTabId(id)).map((id) => {
    const i = id.lastIndexOf('|');
    return { prefix: id.slice(0, i), row: Number(id.slice(i + 1)) };
  }).filter((r) => HUBS.some((h) => h.prefix === r.prefix) && r.row >= 2);
  if (!rows.length) return 0;
  const prefixes = [...new Set(rows.map((r) => r.prefix))];
  const heads = await valuesBatchGet(sid, prefixes.map((p) => `'${p}Inbox'!A1:H1`));
  const actionCol = new Map(prefixes.map((p, i) => [p, (heads[i][0] || []).map((x) => String(x ?? '').trim().toLowerCase()).findIndex((x) => x.startsWith('action'))]));
  const cells = rows.map((r) => ({ ...r, col: actionCol.get(r.prefix) ?? -1 })).filter((r) => r.col >= 0);
  const got = await valuesBatchGet(sid, cells.map((c) => `'${c.prefix}Inbox'!${colLetter(c.col)}${c.row}`));
  const mine = `dropped on dashboard by ${opts.name}`.toLowerCase();
  const clear = cells.filter((c, i) => String((got[i][0] || [])[0] ?? '').toLowerCase().startsWith(mine));
  await valuesBatchUpdateFor(sid, clear.map((c) => ({ range: `'${c.prefix}Inbox'!${colLetter(c.col)}${c.row}`, values: [['']] })));
  return clear.length + fromTabs;
}

/** Undo a drop on a Meeting Tasks row: back to Pending (or a blank Action), only if this person dropped it. */
async function restoreTabDrops(ids: string[], name: string): Promise<number> {
  if (!ids.length) return 0;
  const sid = sanadSpreadsheetId();
  const data: { range: string; values: string[][] }[] = [];
  let done = 0;
  for (const t of MEETING_TASK_TABS) {
    const rows = ids.filter((id) => id.startsWith(`${t.prefix}|`)).map((id) => Number(id.slice(t.prefix.length + 1))).filter((n) => n >= 2);
    if (!rows.length) continue;
    const [head = []] = await valuesBatchGet(sid, [`'${t.tab}'!A1:P1`]);
    const h = (head[0] || []).map((x) => String(x ?? '').trim().toLowerCase());
    const st = h.indexOf('status');
    const by = h.indexOf('decided by');
    const at = h.indexOf('decided at');
    const ac = h.indexOf('action');
    const got = await valuesBatchGet(sid, rows.map((r) => `'${t.tab}'!A${r}:P${r}`));
    rows.forEach((r, i) => {
      const v = (got[i] || [])[0] || [];
      const put = (col: number, x: string) => { if (col >= 0) data.push({ range: `'${t.tab}'!${colLetter(col)}${r}`, values: [[x]] }); };
      if (st >= 0) {
        if (cell(v, st).toLowerCase() !== 'dropped' || (by >= 0 && cell(v, by) !== name)) return;
        put(st, 'Pending'); put(by, ''); put(at, '');
        done++;
      } else if (ac >= 0 && cell(v, ac).toLowerCase().startsWith(`dropped on dashboard by ${name}`.toLowerCase())) { put(ac, ''); done++; }
    });
  }
  if (data.length) await valuesBatchUpdateFor(sid, data);
  bust('sheets:sanad:');
  return done;
}

/**
 * Move tasks already sent to a project (rows on a hub's Tasks tab) to another
 * project, or take them off (bin). Same hub: only the Project cell changes.
 * Another hub: the row is copied to that hub's Tasks tab, then removed from
 * the old one. Bin removes the row. Sanad's Status column only allows Not
 * started / In progress / Waiting on others / Done, so there is no
 * "cancelled" to mark; the removed rows are returned so Undo can put them back.
 * Any Admin with the Sanad view can do this (not limited to their meetings).
 */
export async function moveSentTasks(opts: { ids: string[]; projectKey: string | null; name: string }): Promise<{ done: number; project?: string; removed: { prefix: string; values: unknown[] }[] }> {
  if (opts.ids.some((id) => id.startsWith('MOCK|'))) throw Object.assign(new Error('Test tasks from the Mock Meeting Tasks tab are read-only, so nothing was changed.'), { status: 400 });
  const { projects, sent } = await loadRaw();
  if (opts.ids.some(isTabId)) {
    if (!opts.ids.every(isTabId)) throw Object.assign(new Error('Move tasks from the Meeting Tasks tab on their own, so nothing was changed.'), { status: 400 });
    return moveTabTasks(opts, projects);
  }
  const byId = new Map(sent.map((r) => [r.id, r]));
  const picked = opts.ids.map((id) => byId.get(id));
  const missing = picked.filter((p) => !p).length;
  if (!picked.length || missing) {
    throw Object.assign(new Error(`${missing === picked.length ? 'These tasks were' : `${missing} of these tasks were`} changed or closed in Sanad meanwhile, so nothing was changed. The list is refreshed now.`), { status: 409 });
  }
  const rows = picked as SentRaw[];
  const sid = sanadSpreadsheetId();
  let target: SanadProject | undefined;
  if (opts.projectKey) {
    target = findProject(projects, opts.projectKey);
    if (!target) throw Object.assign(new Error('Pick a project for these tasks.'), { status: 400 });
  }
  const t = target;
  const stay = t ? rows.filter((r) => r.prefix === t.prefix) : [];
  const leave = t ? rows.filter((r) => r.prefix !== t.prefix) : rows;
  // Same hub: rename the project on the row.
  if (t && stay.length) {
    await valuesBatchUpdateFor(sid, stay.map((r) => {
      const c = r.head.findIndex((x) => x === 'project' || x.startsWith('project'));
      return { range: `'${r.prefix}Tasks'!${colLetter(c)}${r.row}`, values: [[t.name]] };
    }));
  }
  // Another hub: copy the row over, mapped by the target tab's header.
  if (t && leave.length) {
    const [head] = await valuesBatchGet(sid, [`'${t.prefix}Tasks'!A1:J1`]);
    const th = (head[0] || []).map((x) => String(x ?? '').trim().toLowerCase());
    if (!th.length) throw new Error('That hub’s Tasks tab has no header row.');
    const copy = leave.map((r) => th.map((name) => {
      if (name === 'project' || name.startsWith('project')) return t.name;
      const j = r.head.findIndex((x) => x === name);
      return j >= 0 ? r.values[j] ?? '' : '';
    }));
    await valuesAppendFor(sid, `'${t.prefix}Tasks'!A1`, copy);
  }
  // Remove the rows that left their hub (or were binned).
  if (leave.length) {
    const ids = await sheetIdsFor(sid);
    await deleteRowsFor(sid, leave.map((r) => {
      const sheetId = ids.get(`${r.prefix}Tasks`);
      if (sheetId == null) throw new Error(`Couldn’t find the ${r.prefix}Tasks tab.`);
      return { sheetId, row: r.row };
    }));
  }
  bust('sheets:sanad:');
  return {
    done: rows.length,
    project: t?.name,
    removed: t ? [] : leave.map((r) => ({ prefix: r.prefix, values: r.values })),
  };
}

/**
 * Move approved Meeting Tasks rows to another project (Project and Dept cells change on
 * the row), or bin them (Status "Removed", or an Action note on the test tab). Undo of a
 * bin gets back { prefix, values: [row, old cell value] } and writes the old value back.
 */
async function moveTabTasks(opts: { ids: string[]; projectKey: string | null; name: string }, projects: SanadProject[]): Promise<{ done: number; project?: string; removed: { prefix: string; values: unknown[] }[] }> {
  const { approved } = await loadMeetingTaskTabs(projects);
  const byId = new Map(approved.map((r) => [r.id, r]));
  const picked = opts.ids.map((id) => byId.get(id));
  const missing = picked.filter((p) => !p).length;
  if (!picked.length || missing) {
    throw Object.assign(new Error(`${missing === picked.length ? 'These tasks were' : `${missing} of these tasks were`} changed in Sanad meanwhile, so nothing was changed. The list is refreshed now.`), { status: 409 });
  }
  const rows = picked as TabSent[];
  let target: SanadProject | undefined;
  if (opts.projectKey) {
    target = findProject(projects, opts.projectKey);
    if (!target) throw Object.assign(new Error('Pick a project for these tasks.'), { status: 400 });
  }
  const data: { range: string; values: string[][] }[] = [];
  const removed: { prefix: string; values: unknown[] }[] = [];
  const note = `Removed on dashboard by ${opts.name || 'dashboard'}, ${todayIso()}`;
  for (const r of rows) {
    const put = (col: number, v: string) => { if (col >= 0) data.push({ range: `'${r.sheet}'!${colLetter(col)}${r.row}`, values: [[v]] }); };
    if (target) {
      put(r.cols.project, target.name);
      put(r.cols.dept, deptCell(target));
    } else if (r.cols.status >= 0) {
      put(r.cols.status, 'Removed');
      removed.push({ prefix: r.prefix, values: [r.row, 'Approved'] });
    } else {
      // The test tab's Action held the approve note; keep it to put back on Undo.
      const [[old = ''] = []] = (await valuesBatchGet(sanadSpreadsheetId(), [`'${r.sheet}'!${colLetter(r.cols.action)}${r.row}`]))[0] || [];
      put(r.cols.action, note);
      removed.push({ prefix: r.prefix, values: [r.row, String(old ?? '')] });
    }
  }
  if (data.length) await valuesBatchUpdateFor(sanadSpreadsheetId(), data);
  bust('sheets:sanad:');
  return { done: rows.length, project: target?.name, removed };
}

/** Undo a bin of Meeting Tasks rows: the Status (or test-tab Action) goes back to what it was. */
async function restoreTabSent(rows: { prefix: string; values: unknown[] }[]): Promise<number> {
  const sid = sanadSpreadsheetId();
  const data: { range: string; values: string[][] }[] = [];
  for (const t of MEETING_TASK_TABS) {
    const mine = rows.filter((r) => r.prefix === t.prefix && Number.isInteger(r.values[0]) && (r.values[0] as number) >= 2);
    if (!mine.length) continue;
    const [head = []] = await valuesBatchGet(sid, [`'${t.tab}'!A1:P1`]);
    const h = (head[0] || []).map((x) => String(x ?? '').trim().toLowerCase());
    const st = h.indexOf('status');
    const col = st >= 0 ? st : h.indexOf('action');
    if (col < 0) continue;
    for (const r of mine) {
      const old = String(r.values[1] ?? '').slice(0, 300);
      // Only an approved state goes back, never anything else a caller sends.
      if (st >= 0 ? old !== 'Approved' : !isApprovedNote(old)) continue;
      data.push({ range: `'${t.tab}'!${colLetter(col)}${r.values[0]}`, values: [[old]] });
    }
  }
  if (data.length) await valuesBatchUpdateFor(sid, data);
  bust('sheets:sanad:');
  return data.length;
}

/** Undo a bin of sent tasks: put the removed rows back at the end of their hub's Tasks tab. */
export async function restoreSentTasks(rows: { prefix: string; values: unknown[] }[]): Promise<number> {
  const fromTabs = await restoreTabSent(rows.filter((r) => !!tabOfPrefix(r.prefix)).slice(0, 200));
  const valid = new Set(HUBS.map((h) => h.prefix));
  const ok = rows.filter((r) => valid.has(r.prefix) && Array.isArray(r.values) && r.values.length <= 20).slice(0, 200);
  const sid = sanadSpreadsheetId();
  for (const prefix of new Set(ok.map((r) => r.prefix))) {
    await valuesAppendFor(sid, `'${prefix}Tasks'!A1`, ok.filter((r) => r.prefix === prefix).map((r) => r.values.map((v) => (typeof v === 'string' || typeof v === 'number' ? v : ''))));
  }
  bust('sheets:sanad:');
  return ok.length + fromTabs;
}

/**
 * Agenda (Dec 10, 2026, Aldeeri: "i need to be able to delete/complete tasks from the agenda view"):
 * close a Sanad task in place. Complete writes Status "Done", delete writes Status "Removed", both on
 * the task's own row (a hub's Tasks tab, or the Meeting Tasks tab for approved meeting tasks), so the
 * Sheets history keeps it and Undo can put the old Status back. Sanad's sheet only; never Zoho.
 * Each row's task text is checked first, so a row that moved in the meantime is never changed.
 */
type AgendaRef = { tab: string; row: number };
function agendaRef(id: string): AgendaRef | null {
  const tm = id.match(/^([A-Z]{2})\|(\d+)$/);
  if (tm) {
    const t = tabOfPrefix(tm[1]);
    // Only the real Meeting Tasks tab: the Mock tab is a read-only test.
    return t && t.prefix === 'MT' ? { tab: t.tab, row: Number(tm[2]) } : null;
  }
  const hm = id.match(/^([A-Z]{2})-(\d+)$/);
  if (!hm) return null;
  const hub = HUBS.find((h) => (h.prefix.trim() || 'HD') === hm[1]);
  return hub ? { tab: `${hub.prefix}Tasks`, row: Number(hm[2]) } : null;
}

export async function setAgendaSanadStatus(opts: {
  items: { id: string; task: string; status?: string }[];
  action: 'done' | 'delete' | 'undo';
}): Promise<{ done: number; old: { id: string; task: string; status: string }[] }> {
  const sid = sanadSpreadsheetId();
  const refs = opts.items.map((it) => ({ it, ref: agendaRef(it.id) }));
  if (!refs.length || refs.some((r) => !r.ref || r.ref.row < 2)) {
    throw Object.assign(new Error('This task can’t be changed from here.'), { status: 400 });
  }
  const ranges = refs.flatMap(({ ref }) => [`'${ref!.tab}'!A1:P1`, `'${ref!.tab}'!A${ref!.row}:P${ref!.row}`]);
  const got = await valuesBatchGet(sid, ranges);
  const data: { range: string; values: string[][] }[] = [];
  const old: { id: string; task: string; status: string }[] = [];
  refs.forEach(({ it, ref }, i) => {
    const head = ((got[i * 2] || [])[0] || []).map((x) => String(x ?? '').trim().toLowerCase());
    const row = (got[i * 2 + 1] || [])[0] || [];
    const exact = (...names: string[]) => head.findIndex((x) => names.includes(x));
    const tc = exact('task', 'suggested task');
    const sc = exact('status');
    if (tc < 0 || sc < 0) throw Object.assign(new Error('Sanad’s sheet has no Status column there, so nothing was changed.'), { status: 400 });
    if (String(row[tc] ?? '').trim() !== it.task.trim()) {
      throw Object.assign(new Error('That task changed in Sanad’s sheet meanwhile, so nothing was changed. The list is refreshed now.'), { status: 409 });
    }
    const cur = String(row[sc] ?? '').trim();
    let next: string;
    if (opts.action === 'undo') {
      // Only a task closed here goes back, and only to an open status.
      if (!/^(done|removed)$/i.test(cur)) return;
      next = String(it.status ?? '').slice(0, 40);
      if (CLOSED_STATUS.has(next.toLowerCase())) return;
    } else {
      next = opts.action === 'done' ? 'Done' : 'Removed';
    }
    old.push({ id: it.id, task: it.task, status: cur });
    data.push({ range: `'${ref!.tab}'!${colLetter(sc)}${ref!.row}`, values: [[next]] });
  });
  if (data.length) await valuesBatchUpdateFor(sid, data);
  bust('sheets:sanad:');
  return { done: data.length, old };
}
