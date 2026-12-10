'use client';

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent } from 'react';
import useSWR from 'swr';
import { SANAD_DOT, bldgOf, primaryDept, rowInDept, sanadBldgOf, sanadHubCode } from '@/lib/rules';
import { TIER1_DEPTS, sanadHubDepts, tier1Info, tier1Of, type Tier1Code } from '@/lib/departments';
import type { Dept, ProjectRow, SanadMeeting, SanadPending, SanadPendingItem, SanadProject, SanadSentItem } from '@/lib/types';
import { useDashboard } from '../DashboardContext';
import { MeetingsWeek } from './DeptMeetingsView';

// Sanad view (Tier 3, Dec 8, 2026): meeting next steps are approved here
// instead of in Sanad's Chat card. The page starts with one row of
// departments (the six Tier 1 departments, then Sanad's AI / MK / AC hubs for
// now; the HD + BS Joint hub shows under both HD and BS); picking one
// opens a second row with its project squares (plus "No project"). Below:
// Current tasks (open rows already on Sanad's Tasks tabs, one card per
// person; with nothing picked, only your own) and Waiting (one square per
// meeting in Sanad's Inbox tabs, only meetings on your own calendar).
// Drag a meeting, a group or a task onto a project square to send it to
// Sanad; hold it over a department to open that department's projects. The
// bin appears at the top right only while something is being dragged.

const DRAG_TYPE = 'application/x-sanad-items';
/** Tasks already sent to a project (rows on a hub's Tasks tab). */
const SENT_TYPE = 'application/x-sanad-sent';

async function fetchPending(url: string): Promise<SanadPending> {
  const res = await fetch(url);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((body as { error?: string }).error || 'Could not load the meeting notes.');
  return body as SanadPending;
}

const fmtDay = (iso: string | null) => {
  if (!iso) return '';
  const [y, m, d] = iso.split('-').map(Number);
  return new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(y, m - 1, d)));
};

const pad2 = (n: number) => String(n).padStart(2, '0');
const localIso = (d: Date) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
const addDays = (iso: string, n: number) => { const [y, m, d] = iso.split('-').map(Number); return localIso(new Date(y, m - 1, d + n)); };
/** Start of the week (Sunday, Dec 10, 2026, Aldeeri). */
const mondayOf = (iso: string) => { const [y, m, d] = iso.split('-').map(Number); return addDays(iso, -new Date(y, m - 1, d).getDay()); };
const dayHead = (iso: string) => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }); };
const fmtShort = (iso: string | null) => {
  if (!iso) return '';
  const [y, m, d] = iso.split('-').map(Number);
  return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(y, m - 1, d))).toUpperCase();
};

/** Hub code in the dashboard's Settings naming (Sanad's PM hub shows as SK, JT as HD+BS). */
const hubCode = (hub: string) => sanadHubCode(hub);
/** Colours: Tier 1 departments from the shared list; AI, MK and AC (kept on this page for now) their own. */
const EXTRA_COLORS: Record<string, string> = { AI: '#7b4fd6', MK: '#a44a8f', AC: '#0f766e', 'HD+BS': 'var(--dept-hd)' };
const hubColor = (code: string) => tier1Info(code)?.color || EXTRA_COLORS[code] || 'var(--dept-none)';

/** A department square: a Tier 1 department (the Sanad hubs that show under it) or one of the kept extra hubs. */
const NO_DEPT = 'none';
type Square = { key: string; code: string; name: string; color: string; hubs: string[]; projects: SanadProject[] };

/** Short label for a 48px project square: the building number (744 / Broad) or initials (RM / Rust). */
function shortCode(name: string): { code: string; sub: string } {
  // A Zoho project name: "HD744BRO-Main" -> 744 / BRO, "HDRUSTMALL-Main" -> RUS / MALL.
  const z = name.match(/^(?:HD|BS|UC|HC|SK)O?-?([A-Za-z0-9]+)(?:-|$)/);
  if (z && /^[A-Z]{2}/.test(name)) {
    const seg = z[1];
    const d = seg.match(/^(\d+)([A-Za-z]*)/);
    if (d) return { code: d[1].slice(0, 4), sub: d[2].slice(0, 6).toUpperCase() };
    return { code: seg.slice(0, 3).toUpperCase(), sub: seg.slice(3, 9).toUpperCase() };
  }
  const words = name.replace(/\(.*?\)/g, ' ').trim().split(/\s+/).filter(Boolean);
  if (!words.length) return { code: '?', sub: '' };
  if (/^\d/.test(words[0])) return { code: words[0].slice(0, 4), sub: words[1] || '' };
  const code = words.length > 1 ? words.map((w) => w[0]).join('').slice(0, 3) : words[0].slice(0, 3);
  return { code: code.toUpperCase(), sub: words[0] };
}

type Group = { key: string; label: string; items: SanadPendingItem[] };

function groupsOf(m: SanadMeeting, projects: SanadProject[]): Group[] {
  const out = new Map<string, Group>();
  for (const it of m.items) {
    const p = projects.find((x) => x.key === it.project);
    const key = p ? p.key : '';
    if (!out.has(key)) out.set(key, { key, label: p ? p.name : 'No project yet', items: [] });
    out.get(key)!.items.push(it);
  }
  return [...out.values()].sort((a, b) => (a.key === '' ? 1 : b.key === '' ? -1 : a.label.localeCompare(b.label)));
}

/** The "No project" square in a department's project row. */
const NONE = '__none';
const cssVars = (v: Record<string, string>) => v as CSSProperties;

/** A drag picture: a little purple card (a stack when it carries several tasks). */
function setGhost(e: DragEvent, n: number, label: string) {
  if (typeof document === 'undefined' || !e.dataTransfer.setDragImage) return;
  const wrap = document.createElement('div');
  wrap.className = 'pt-sn-ghost' + (n > 1 ? ' pt-sn-ghost-stack' : '');
  const card = document.createElement('div');
  card.className = 'pt-sn-ghost-card';
  const count = document.createElement('b');
  count.textContent = String(n);
  const text = document.createElement('span');
  text.textContent = label.length > 48 ? `${label.slice(0, 46)}…` : label;
  card.append(count, text);
  wrap.append(card);
  document.body.append(wrap);
  e.dataTransfer.setDragImage(wrap, 22, 22);
  window.setTimeout(() => wrap.remove(), 0);
}

// Meetings page (Dec 9, 2026, Aldeeri: "rename sanad to meetings", and the
// calendar moved here from the department page, now called Agenda). Since Dec 10
// (Aldeeri) one page: departments + projects on top, Transcripts (every meeting's
// notes in a compact week: waiting ones highlighted, mapped ones faded), then the
// Google Calendar week below, both moved by the same week arrows.

/** "Meeting: HD-609 x 744 Project Meeting, 2026-12-01" -> title + date (as the server reads it). */
function parseSrc(source: string): { title: string; date: string | null } {
  const m = source.match(/^\s*meeting:\s*(.*?),\s*(\d{4}-\d{2}-\d{2})\s*$/i);
  return m ? { title: m[1].trim(), date: m[2] } : { title: '', date: null };
}
const normT = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
/** A transcript already mapped: its meeting's approved tasks (rows on Tasks tabs / Meeting Tasks). */
type DoneMeeting = { key: string; title: string; date: string; items: SanadSentItem[] };

// Project squares from Zoho (Dec 9, 2026, Aldeeri: "under dept.. show project boxes from
// zoho projects not from sanad google sheet"). Each Tier 1 department's row lists its
// active Zoho projects. A Zoho project travels as a SanadProject keyed `${hub prefix}|${Zoho
// name}` so approve / move still write to the right hub's Tasks tab (the server accepts such
// a key even though Sanad's Projects tab doesn't list it). Sanad's own project guesses are
// moved onto the Zoho project with the same building (744 Broad -> HD744BRO-Main).
type ZohoSquare = SanadProject & { t1: Tier1Code };
/** Sanad hub that a Zoho project's tasks are written to: by name prefix, else by department. */
const HUB_BY_CODE: Record<string, { name: string; prefix: string }> = {
  HD: { name: 'Development', prefix: '' }, BS: { name: 'Brick Studios', prefix: 'BS ' },
  UC: { name: 'Urban Core', prefix: 'UC ' }, SK: { name: 'Property Management', prefix: 'PM ' },
};
/** Department tasks (Dec 10, 2026, Aldeeri: "map to no project, so it becomes a department task"):
 *  one pseudo project per Tier 1 department, key `dept:HD`; the server writes Dept and no Project. */
const DEPT_TASKS: SanadProject[] = TIER1_DEPTS.map((d) => {
  const hub = HUB_BY_CODE[d.code] || HUB_BY_CODE.HD;
  return { key: `dept:${d.code}`, hub: hub.name, prefix: hub.prefix, name: `${d.code} · no project`, dept: d.code };
});
function projectDept(p: ProjectRow): Dept | null {
  for (const d of ['OP', 'HDO', 'BSO', 'HD', 'BS', 'UC', 'HC', 'SK'] as Dept[]) if (rowInDept(p, d)) return d;
  return null;
}
function zohoSquares(rows: ProjectRow[]): ZohoSquare[] {
  const out: ZohoSquare[] = [];
  for (const p of rows) {
    if (p.status !== 'Active') continue;
    const t1 = tier1Of(projectDept(p));
    if (!t1) continue;
    const hub = HUB_BY_CODE[p.name.slice(0, 2).toUpperCase()] || HUB_BY_CODE[t1] || HUB_BY_CODE.HD;
    out.push({ key: `${hub.prefix}|${p.name}`, hub: hub.name, prefix: hub.prefix, name: p.name, t1 });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
}
/** Point Sanad's project guesses (its Projects-tab keys) at the matching Zoho project. */
function remapToZoho(d: SanadPending, zoho: ZohoSquare[]): SanadPending {
  if (!zoho.length) return d;
  const sanad = new Map(d.projects.map((p) => [p.key, p]));
  const memo = new Map<string, string>();
  const byName = new Map(zoho.map((z) => [z.name.toLowerCase(), z.key]));
  const to = (key: string, hub: string, pname?: string) => {
    // A row already approved to a Zoho project carries its Zoho name.
    const named = pname ? byName.get(pname.trim().toLowerCase()) : undefined;
    if (named) return named;
    const sp = key ? sanad.get(key) : undefined;
    const sname = sp ? sp.name : pname || '';
    if (!sname) return key;
    const k = `${sname}#${hub}`;
    if (memo.has(k)) return memo.get(k)!;
    const b = sanadBldgOf(sname);
    const want = sanadHubDepts(hub || sp?.hub || '');
    const hits = b ? zoho.filter((z) => bldgOf(z.name).toLowerCase() === b.toLowerCase()) : [];
    const hit = hits.find((z) => want.includes(z.t1) && z.hub === (sp?.hub || hub)) || hits.find((z) => want.includes(z.t1)) || hits[0];
    const v = hit ? hit.key : key;
    memo.set(k, v);
    return v;
  };
  return {
    ...d,
    meetings: d.meetings.map((m) => ({ ...m, items: m.items.map((i) => ({ ...i, project: to(i.project, i.hub) })) })),
    sent: (d.sent || []).map((x) => ({ ...x, project: to(x.project, x.hub, x.projectName) })),
  };
}

/**
 * `project` given (Dec 10, 2026, Aldeeri: "meetings view inside project agendas should match the one in the
 * meetings master view"): the same page inside a project's Agenda → Meetings tab, kept to that project.
 * No department / project squares; transcripts whose tasks went (or are headed) to this project, or whose
 * title names its building; the calendar starts on meetings whose title names it.
 */
export default function SanadView({ project }: { project?: ProjectRow } = {}) {
  return <SanadBoard project={project} />;
}

function SanadBoard({ project: lock }: { project?: ProjectRow }) {
  const { canEdit, projects: zohoRows, dept: dashDept, preview } = useDashboard();
  const { data: raw, error, isLoading, mutate } = useSWR<SanadPending>('/api/sanad/pending', fetchPending, { revalidateOnFocus: false });
  const zoho = useMemo(() => zohoSquares(zohoRows.status === 'ok' ? zohoRows.data : []), [zohoRows.status, zohoRows.data]);
  const data = useMemo(() => (raw ? remapToZoho(raw, zoho) : raw), [raw, zoho]);
  /** Project mode: does a title name this project (its building, or its full name)? Does a task point at it? */
  const lockMatch = useMemo(() => {
    if (!lock) return null;
    const b = bldgOf(lock.name);
    const names = [b && b !== 'none' ? b : '', lock.name].filter(Boolean).map(normT);
    const keys = new Set(zoho.filter((z) => z.name === lock.name).map((z) => z.key));
    const pname = lock.name.trim().toLowerCase();
    return {
      label: b && b !== 'none' ? b : lock.name,
      test: (title: string) => { const t = ` ${normT(title)} `; return names.some((n) => !!n && t.includes(` ${n} `)); },
      item: (x: { project: string; projectName?: string }) => keys.has(x.project) || (!!x.projectName && x.projectName.trim().toLowerCase() === pname),
    };
  }, [lock, zoho]);
  const [open, setOpen] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const [gone, setGone] = useState<Set<string>>(() => new Set());
  const [undo, setUndo] = useState<string[] | null>(null);
  const [undoSent, setUndoSent] = useState<{ prefix: string; values: unknown[] }[] | null>(null);
  /** Row 1: the picked department (hub). Row 2: the picked project square in it, or NONE for its tasks with no project. */
  const [dept, setDept] = useState<string | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  const [mineOnly, setMineOnly] = useState(false);
  /** Monday (YYYY-MM-DD) of the week shown in Waiting; null = this week. */
  const [weekOf, setWeekOf] = useState<string | null>(null);
  /** The person card opened across the full width (click its name bar). */
  const [wide, setWide] = useState<string | null>(null);
  const pickDept = (hub: string) => { setSel(null); setDept((x) => (x === hub ? null : hub)); };
  // The project row pops in once when a department opens (not again after every drag).
  const [popping, setPopping] = useState(false);
  useEffect(() => {
    if (!dept) return;
    setPopping(true);
    const t = window.setTimeout(() => setPopping(false), 700);
    return () => window.clearTimeout(t);
  }, [dept]);
  const pickProject = (key: string) => setSel((x) => (x === key ? null : key));
  const [editing, setEditing] = useState<{ id: string; task: string; owner: string; due: string } | null>(null);

  // Dragging: what is in the air (its ids fade where they sit), the bin
  // showing at the top right, a spring timer that opens a department when a
  // drag rests on it, and the little bursts where something lands.
  const [drag, setDrag] = useState<Set<string> | null>(null);
  const [binGulp, setBinGulp] = useState(false);
  const [landed, setLanded] = useState<string | null>(null);
  const [bursts, setBursts] = useState<{ id: number; x: number; y: number; color: string }[]>([]);
  const spring = useRef<{ hub: string; t: number } | null>(null);
  const binRef = useRef<HTMLDivElement | null>(null);
  const clearSpring = () => { if (spring.current) window.clearTimeout(spring.current.t); spring.current = null; };
  useEffect(() => {
    const end = () => { setDrag(null); setOver(null); setHover(null); setPopping(false); clearSpring(); };
    document.addEventListener('dragend', end);
    document.addEventListener('drop', end);
    return () => { document.removeEventListener('dragend', end); document.removeEventListener('drop', end); };
  }, []);
  const burst = (el: Element | null, color: string) => {
    if (!el) return;
    const r = el.getBoundingClientRect();
    const id = Date.now() + Math.random();
    setBursts((b) => [...b, { id, x: r.left + r.width / 2, y: r.top + r.height / 2, color }]);
    window.setTimeout(() => setBursts((b) => b.filter((x) => x.id !== id)), 800);
  };

  /** Every project a task can point at: the Zoho projects, then Sanad's own (AI, MK, AC hubs and unmatched names). */
  const projects = useMemo<SanadProject[]>(() => {
    const zk = new Set(zoho.map((z) => z.key));
    return [...zoho, ...(data?.projects || []).filter((p) => !zk.has(p.key)), ...DEPT_TASKS];
  }, [data, zoho]);
  const hubs = useMemo(() => {
    const m = new Map<string, SanadProject[]>();
    for (const p of data?.projects || []) {
      if (!m.has(p.hub)) m.set(p.hub, []);
      m.get(p.hub)!.push(p);
    }
    // Departments with tasks but no Projects-tab rows still get a square.
    for (const x of [...(data?.sent || []), ...(data?.meetings || []).flatMap((mt) => mt.items)]) if (x.hub && !m.has(x.hub)) m.set(x.hub, []);
    return [...m.entries()];
  }, [data]);
  /** Department row (Dec 9, 2026): the six Tier 1 departments in sidebar order, then AI, MK and AC
   *  (kept for now). The HD + BS Joint hub shows under both HD and BS. dept holds a square key. */
  const squares = useMemo<Square[]>(() => {
    const out: Square[] = TIER1_DEPTS.map((d) => {
      const hs = hubs.filter(([h]) => sanadHubDepts(h).includes(d.code));
      // Project squares: the department's active Zoho projects (not Sanad's Projects tabs).
      return { key: d.code, code: d.code, name: d.name, color: d.color, hubs: hs.map(([h]) => h), projects: zoho.filter((z) => z.t1 === d.code) };
    });
    for (const [h, list] of hubs) {
      if (!h || sanadHubDepts(h).length) continue;
      const code = hubCode(h);
      out.push({ key: `hub:${h}`, code, name: h, color: hubColor(code), hubs: [h], projects: list });
    }
    // Last: tasks with no Tier 1 department (no hub department, no meeting ticks).
    out.push({ key: NO_DEPT, code: '—', name: 'No department', color: 'var(--dept-none)', hubs: [], projects: [] });
    return out;
  }, [hubs, zoho]);
  const square = squares.find((q) => q.key === dept) || null;
  /** In the picked square: its hub is under it, or its meeting has that department ticked on the Meetings page (so a BS Weekly ticked HD + BS shows under both). */
  const inQ = (q: Square, x: { hub: string; depts?: string[] }): boolean => q.key === NO_DEPT
    ? !routed(x)
    : q.hubs.includes(x.hub) || (x.depts || []).includes(q.code);
  /** Routed: the task sits under at least one department square (its hub, or a department ticked on its meeting). */
  const routed = (x: { hub: string; depts?: string[] }) => squares.some((q) => q.key !== NO_DEPT && inQ(q, x));
  const inSquare = (x: { hub: string; depts?: string[] }) => !!square && inQ(square, x);
  const deptProjects = square ? square.projects : [];
  /** Departments ticked here a moment ago (meeting key -> codes), shown before Sanad reloads. */
  const [tagged, setTagged] = useState<Map<string, string[]>>(() => new Map());
  // A meeting's ticked departments (Meetings page, or a drop on a square here) apply to every item in it.
  const meetings = useMemo(
    () => (data?.meetings || []).map((m) => {
      // A tick or untick made here a moment ago replaces the saved ticks until Sanad reloads.
      const was = m.ticked || [];
      const ticked = tagged.get(m.key) ?? was;
      const dropped = was.filter((c) => !ticked.includes(c));
      const keep = (list: string[] = []) => list.filter((c) => !dropped.includes(c));
      const depts = [...new Set([...keep(m.depts), ...ticked])];
      return { ...m, ticked, depts, items: m.items.filter((i) => !gone.has(i.id)).map((i) => ({ ...i, depts: [...new Set([...keep(i.depts), ...ticked])] })) };
    }).filter((m) => m.items.length > 0),
    [data, gone, tagged],
  );
  const openMeeting = meetings.find((m) => m.key === open) || null;
  // The open transcript is a popup over the page (Dec 10, Aldeeri): Escape closes it.
  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(null); };
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [open]);

  // The "network": while a meeting is hovered, dragged or open, wires run from
  // it to the project squares its tasks are headed for (Sanad's project guess);
  // a project in a closed department wires to its department square instead.
  const [hover, setHover] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  /** Mapped transcripts: approved tasks grouped by the meeting they came from. */
  const doneMeetings = useMemo<DoneMeeting[]>(() => {
    const by = new Map<string, DoneMeeting>();
    for (const x of data?.sent || []) {
      const { title, date } = parseSrc(x.source || '');
      if (!title || !date) continue;
      const key = `done:${normT(title)}|${date}`;
      if (!by.has(key)) by.set(key, { key, title, date, items: [] });
      by.get(key)!.items.push(x);
    }
    return [...by.values()];
  }, [data]);
  const doneFor = (title: string, date: string | null) => (date ? doneMeetings.find((d) => d.key === `done:${normT(title)}|${date}`) : undefined);
  const activeKey = hover || open;
  const activeMeeting = meetings.find((m) => m.key === activeKey) || null;
  const activeDone = activeKey ? doneMeetings.find((d) => d.key === activeKey) || (activeMeeting ? doneFor(activeMeeting.title, activeMeeting.date) : undefined) : undefined;
  /** What the hovered / open transcript points at: its tasks (waiting and mapped), departments and calendar event. */
  const active = useMemo(() => {
    if (!activeMeeting && !activeDone) return null;
    const items: { project: string; hub: string; depts?: string[] }[] = [...(activeMeeting?.items || []), ...(activeDone?.items || [])];
    const codes = new Set<string>([...(activeMeeting?.depts || [])]);
    for (const i of items) { (i.depts || []).forEach((c) => codes.add(c)); sanadHubDepts(i.hub).forEach((c) => codes.add(c)); }
    return {
      key: activeKey!, title: activeMeeting?.title || activeDone!.title, date: activeMeeting?.date || activeDone?.date || null,
      eventId: activeMeeting?.event?.id || '', items, codes: [...codes],
    };
  }, [activeMeeting, activeDone, activeKey]);
  const targets = useMemo(() => {
    const t = new Map<string, number>();
    for (const it of active?.items || []) if (it.project) t.set(it.project, (t.get(it.project) || 0) + 1);
    return t;
  }, [active]);
  /** Tasks headed for a project in a department that isn't open: counted on the department square. */
  const hubTargets = useMemo(() => {
    const t = new Map<string, number>();
    for (const [key, n] of targets) {
      const p = projects.find((x) => x.key === key);
      if (!p || deptProjects.some((x) => x.key === p.key)) continue;
      for (const q of squares) if (q.projects.some((x) => x.key === p.key) || (!('t1' in p) && q.hubs.includes(p.hub))) t.set(q.key, (t.get(q.key) || 0) + n);
    }
    return t;
  }, [targets, projects, squares, deptProjects]);
  const unsorted = activeMeeting ? activeMeeting.items.filter((i) => !i.project || !projects.some((p) => p.key === i.project)).length : 0;
  const boardRef = useRef<HTMLDivElement | null>(null);
  const projRefs = useRef(new Map<string, HTMLElement>());
  const hubRefs = useRef(new Map<string, HTMLElement>());
  const meetRefs = useRef(new Map<string, HTMLElement>());
  const [wires, setWires] = useState<{ d: string; color: string; width: number }[]>([]);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const bump = () => setTick((t) => t + 1);
    window.addEventListener('resize', bump);
    return () => window.removeEventListener('resize', bump);
  }, []);
  useLayoutEffect(() => {
    const board = boardRef.current;
    const from = active ? meetRefs.current.get(active.key) : null;
    if (!board || !from || !active) { setWires([]); return; }
    const b = board.getBoundingClientRect();
    const f = from.getBoundingClientRect();
    const x1 = f.left + f.width / 2 - b.left;
    const y1 = f.top - b.top;
    const ends = new Map<HTMLElement, { n: number; color: string }>();
    for (const [key, n] of targets) {
      const p = projects.find((x) => x.key === key);
      if (!p) continue;
      const el = projRefs.current.get(key) || hubRefs.current.get(squares.find((q) => q.projects.some((x) => x.key === p.key))?.key || squares.find((q) => q.hubs.includes(p.hub))?.key || '');
      if (!el) continue;
      const cur = ends.get(el);
      ends.set(el, { n: (cur?.n || 0) + n, color: hubColor(hubCode(p.hub)) });
    }
    // Its departments (ticked on the meeting, or the hubs of its tasks).
    for (const code of active.codes) {
      const el = hubRefs.current.get(code);
      const t1 = tier1Info(code);
      if (el && t1 && !ends.has(el)) ends.set(el, { n: 1, color: t1.color });
    }
    const out: { d: string; color: string; width: number }[] = [];
    for (const [el, { n, color }] of ends) {
      const r = el.getBoundingClientRect();
      const x2 = r.left + r.width / 2 - b.left;
      const y2 = r.bottom - b.top;
      const dy = Math.max(30, (y1 - y2) / 2);
      out.push({ d: `M${x1},${y1} C${x1},${y1 - dy} ${x2},${y2 + dy} ${x2},${y2}`, color, width: Math.min(6, 1.5 + n * 0.75) });
    }
    // Down to its meeting on the calendar below (by event id, else same title on the same day).
    let ev: HTMLElement | null = null;
    if (active.eventId) ev = board.querySelector<HTMLElement>(`[data-ev-id="${CSS.escape(active.eventId)}"]`);
    if (!ev && active.date) {
      const t = normT(active.title);
      const same = [...board.querySelectorAll<HTMLElement>(`[data-ev-day="${active.date}"]`)];
      ev = same.find((e) => normT(e.dataset.evTitle || '') === t)
        || same.find((e) => { const x = normT(e.dataset.evTitle || ''); return x.length >= 6 && t.length >= 6 && (x.includes(t) || t.includes(x)); }) || null;
    }
    if (ev) {
      ev.classList.add('pt-dm-linked');
      const r = ev.getBoundingClientRect();
      // A meeting scrolled out of the hour grid: aim at the grid's visible edge.
      const sc = ev.closest('.pt-dm-scroll')?.getBoundingClientRect();
      const top = sc ? Math.min(Math.max(r.top, sc.top), sc.bottom - 4) : r.top;
      const x2 = r.left + r.width / 2 - b.left;
      const y2 = top - b.top;
      const y0 = f.bottom - b.top;
      const dy = Math.max(30, (y2 - y0) / 2);
      out.push({ d: `M${x1},${y0} C${x1},${y0 + dy} ${x2},${y2 - dy} ${x2},${y2}`, color: '#7b4fd6', width: 2 });
    }
    setWires(out);
    return () => { ev?.classList.remove('pt-dm-linked'); };
  }, [active, targets, projects, squares, tick, open, dept]);

  const post = async (payload: Record<string, unknown>): Promise<{ done?: number }> => {
    const res = await fetch('/api/sanad/decide', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const body = (await res.json().catch(() => ({}))) as { error?: string; message?: string; done?: number };
    if (!res.ok) throw new Error(body.message || body.error || 'Could not save to Sanad.');
    return body;
  };

  const decide = async (ids: string[], action: 'approve' | 'drop', project?: SanadProject) => {
    if (!ids.length || busy) return;
    if (!canEdit) { setMsg({ text: 'Your access level is read-only.', bad: true }); return; }
    setBusy(true);
    setMsg(null);
    setUndo(null);
    setUndoSent(null);
    try {
      const body = await post({ ids, action, project: project?.key });
      setGone((g) => new Set([...g, ...ids]));
      const n = body.done ?? ids.length;
      setMsg({ text: action === 'approve' ? (project!.dept ? `${n} task${n === 1 ? '' : 's'} added to ${project!.dept} as department task${n === 1 ? '' : 's'} (no project).` : `${n} task${n === 1 ? '' : 's'} sent to ${project!.name} (${hubCode(project!.hub)}).`) : `${n} task${n === 1 ? '' : 's'} moved to the bin.` });
      if (action === 'drop') setUndo(ids);
      void mutate();
    } catch (e) {
      setMsg({ text: e instanceof Error ? e.message : 'Could not save to Sanad.', bad: true });
      void mutate(); // drop anything someone else already handled
    } finally {
      setBusy(false);
    }
  };

  /** Repeat notes (Dec 9, 2026): fold a note into the current task it matches, after a click. */
  const [keepNew, setKeepNew] = useState<Set<string>>(() => new Set());
  const merge = async (it: SanadPendingItem) => {
    if (!it.match || busy) return;
    if (!canEdit) { setMsg({ text: 'Your access level is read-only.', bad: true }); return; }
    setBusy(true);
    setMsg(null);
    setUndo(null);
    setUndoSent(null);
    try {
      await post({ ids: [it.id], action: 'merge', target: it.match.id });
      setGone((g) => new Set([...g, it.id]));
      setMsg({ text: `Updated “${it.match.task}”${it.match.projectName ? ` (${it.match.projectName})` : ''} with this note. Its project and Agenda card stay the same.` });
      void mutate();
    } catch (e) {
      setMsg({ text: e instanceof Error ? e.message : 'Could not update the task.', bad: true });
      void mutate();
    } finally {
      setBusy(false);
    }
  };

  /** Tasks already sent: move to another project, or bin (removes the rows; Undo puts them back). */
  const moveSent = async (ids: string[], project: SanadProject | null) => {
    if (!ids.length || busy) return;
    if (!canEdit) { setMsg({ text: 'Your access level is read-only.', bad: true }); return; }
    const rows = (data?.sent || []).filter((x) => ids.includes(x.id));
    if (project && rows.every((r) => r.project === project.key)) return;
    if (!project && !window.confirm(`Take ${ids.length === 1 ? 'this task' : `these ${ids.length} tasks`} off Sanad’s task list? You can undo right after.`)) return;
    setBusy(true);
    setMsg(null);
    setUndo(null);
    setUndoSent(null);
    try {
      const res = await fetch('/api/sanad/decide', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(project ? { ids, action: 'move', project: project.key } : { ids, action: 'unsend' }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string; done?: number; removed?: { prefix: string; values: unknown[] }[] };
      if (!res.ok) throw new Error(body.error || 'Could not change Sanad’s sheet.');
      const n = body.done ?? ids.length;
      setMsg({ text: project ? `${n} task${n === 1 ? '' : 's'} moved to ${project.name} (${hubCode(project.hub)}).` : `${n} task${n === 1 ? '' : 's'} taken off Sanad’s list.` });
      if (!project && body.removed?.length) setUndoSent(body.removed);
    } catch (e) {
      setMsg({ text: e instanceof Error ? e.message : 'Could not change Sanad’s sheet.', bad: true });
    } finally {
      setBusy(false);
      void mutate();
    }
  };

  const restoreSent = async () => {
    if (!undoSent || busy) return;
    setBusy(true);
    try {
      await post({ action: 'resend', rows: undoSent });
      setMsg({ text: 'Brought back.' });
      setUndoSent(null);
      await mutate();
    } catch (e) {
      setMsg({ text: e instanceof Error ? e.message : 'Could not undo.', bad: true });
    } finally {
      setBusy(false);
    }
  };

  const restore = async () => {
    if (!undo || busy) return;
    setBusy(true);
    try {
      await post({ ids: undo, action: 'restore' });
      setGone((g) => { const n = new Set(g); undo.forEach((i) => n.delete(i)); return n; });
      setMsg({ text: 'Brought back.' });
      setUndo(null);
      await mutate();
    } catch (e) {
      setMsg({ text: e instanceof Error ? e.message : 'Could not undo.', bad: true });
    } finally {
      setBusy(false);
    }
  };

  const saveEdit = async () => {
    if (!editing || busy) return;
    if (!editing.task.trim()) { setMsg({ text: 'The task can’t be empty.', bad: true }); return; }
    setBusy(true);
    setMsg(null);
    try {
      await post({ ids: [editing.id], action: 'edit', task: editing.task, owner: editing.owner, due: editing.due || null });
      await mutate((d) => d && {
        ...d,
        meetings: d.meetings.map((m) => ({ ...m, items: m.items.map((i) => (i.id === editing.id ? { ...i, task: editing.task.trim(), owner: editing.owner, due: editing.due || null } : i)) })),
      }, { revalidate: false });
      setEditing(null);
    } catch (e) {
      setMsg({ text: e instanceof Error ? e.message : 'Could not save the change.', bad: true });
      void mutate();
    } finally {
      setBusy(false);
    }
  };

  const dragged = (e: DragEvent): { sent: boolean; ids: string[] } => {
    const sent = e.dataTransfer.types.includes(SENT_TYPE);
    let ids: string[] = [];
    try { ids = JSON.parse(e.dataTransfer.getData(sent ? SENT_TYPE : DRAG_TYPE) || '[]'); } catch { ids = []; }
    return { sent, ids };
  };
  const canDrop = (e: DragEvent) => e.dataTransfer.types.includes(DRAG_TYPE) || e.dataTransfer.types.includes(SENT_TYPE);
  const binDrop = {
    onDragOver: (e: DragEvent) => { if (canDrop(e)) { e.preventDefault(); setOver('bin'); } },
    onDragLeave: () => setOver((o) => (o === 'bin' ? null : o)),
    onDrop: (e: DragEvent) => {
      e.preventDefault();
      setOver(null);
      const d = dragged(e);
      burst(binRef.current, 'var(--color-bad)');
      setBinGulp(true);
      window.setTimeout(() => setBinGulp(false), 700);
      void (d.sent ? moveSent(d.ids, null) : decide(d.ids, 'drop'));
    },
  };
  const peopleFor = (hub: string, current: string) => {
    const list = (data?.people || []).filter((p) => p.hub === hub).map((p) => p.name);
    const all = list.length ? list : [...new Set((data?.people || []).map((p) => p.name))];
    return current && !all.some((n) => n.toLowerCase() === current.toLowerCase()) ? [current, ...all] : all;
  };

  /** Start a drag: the payload, a custom drag picture, and (a tick later, so the picture isn't faded) the lifted look and the bin. */
  const beginDrag = (type: string, ids: string[], label: string) => (e: DragEvent) => {
    e.stopPropagation();
    e.dataTransfer.setData(type, JSON.stringify(ids));
    e.dataTransfer.effectAllowed = 'move';
    setGhost(e, ids.length, label);
    window.setTimeout(() => setDrag(new Set(ids)), 0);
  };
  const dragStart = (ids: string[], label: string) => beginDrag(DRAG_TYPE, ids, label);
  const dragSent = (ids: string[], label: string) => beginDrag(SENT_TYPE, ids, label);
  const lifted = (ids: string[]) => (drag && ids.length > 0 && ids.every((i) => drag.has(i)) ? ' pt-sn-lifted' : '');

  const dropOn = (p: SanadProject) => ({
    onDragOver: (e: DragEvent) => { if (canDrop(e)) { e.preventDefault(); setOver(p.key); } },
    onDragLeave: () => setOver((o) => (o === p.key ? null : o)),
    onDrop: (e: DragEvent) => {
      e.preventDefault();
      setOver(null);
      const d = dragged(e);
      burst(projRefs.current.get(p.key) || null, hubColor(hubCode(p.hub)));
      setLanded(p.key);
      window.setTimeout(() => setLanded((x) => (x === p.key ? null : x)), 600);
      void (d.sent ? moveSent(d.ids, p) : decide(d.ids, 'approve', p));
    },
  });
  /** A department square under a drag: rest on it to open its projects. */
  const dropOnHub = (hub: string) => ({
    onDragOver: (e: DragEvent) => {
      if (!canDrop(e)) return;
      e.preventDefault();
      setOver(`hub:${hub}`);
      if (dept !== hub && spring.current?.hub !== hub) {
        clearSpring();
        spring.current = { hub, t: window.setTimeout(() => { setSel(null); setDept(hub); spring.current = null; }, 450) };
      }
    },
    onDragLeave: () => { setOver((o) => (o === `hub:${hub}` ? null : o)); if (spring.current?.hub === hub) clearSpring(); },
    onDrop: (e: DragEvent) => {
      e.preventDefault(); clearSpring(); setOver(null); setSel(null); setDept(hub);
      // A whole meeting dropped on a Tier 1 department: tick it on the Meetings calendar too.
      const d = dragged(e);
      const t1 = tier1Info(hub);
      if (d.sent || !t1 || t1.code !== hub) return;
      const m = meetings.find((x) => x.items.length === d.ids.length && x.items.every((i) => d.ids.includes(i.id)));
      if (m) void tagMeeting(m, t1.code);
    },
  });

  /** Tick a department on a meeting's calendar event (the Meetings page ticks), keeping the ones it has. */
  const tagMeeting = async (m: SanadMeeting, code: string) => {
    if ((m.depts || []).includes(code)) { setMsg({ text: `${m.title} is already under ${code}.` }); return; }
    await setMeetingDepts(m, [...(m.ticked || []), code]);
  };
  /** Save a meeting's department ticks (the Meetings page ticks, whole series): several allowed, untick too. */
  const setMeetingDepts = async (m: SanadMeeting, want: string[]) => {
    if (!canEdit) { setMsg({ text: 'Your access level is read-only.', bad: true }); return; }
    if (!m.event) { setMsg({ text: `${m.title} isn’t on your calendar, so its departments can’t be ticked here.`, bad: true }); return; }
    const depts = TIER1_DEPTS.map((x) => x.code).filter((c) => want.includes(c));
    const before = tagged.get(m.key);
    setTagged((t) => new Map(t).set(m.key, depts));
    try {
      const res = await fetch('/api/meeting-depts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: m.event.id, ical: m.event.ical, title: m.event.title || m.title, start: m.event.start, depts }),
      });
      const body = (await res.json().catch(() => ({}))) as { message?: string; error?: string };
      if (!res.ok) throw new Error(body.message || body.error || 'The tick wasn’t saved.');
      setMsg({ text: depts.length ? `${m.title} is now under ${depts.join(' + ')}, here and on the Meetings calendar.` : `${m.title} has no department ticked now.` });
      void mutate();
    } catch (err) {
      setTagged((t) => { const n = new Map(t); if (before) n.set(m.key, before); else n.delete(m.key); return n; });
      setMsg({ text: err instanceof Error ? err.message : 'The tick wasn’t saved.', bad: true });
    }
  };

  /** Tiny Tier 1 boxes on a meeting (as on the Meetings page): tick several to route it to each; filled = ticked. */
  const deptTicks = (m: SanadMeeting, big = false) => (
    <span className={'pt-dm-ticks pt-sn-ticks' + (big ? ' pt-dm-ticks-big' : '')} onClick={(e) => e.stopPropagation()} onMouseDown={(e) => e.stopPropagation()}>
      {TIER1_DEPTS.map((d) => {
        const on = (m.ticked || []).includes(d.code);
        const via = !on && (m.depts || []).includes(d.code);
        return (
          <button key={d.code} type="button" draggable={false} disabled={busy || !canEdit || !m.event} aria-pressed={on}
            className={'pt-dm-tick' + (on ? ' pt-dm-tick-on' : via ? ' pt-dm-tick-guess' : '')}
            style={cssVars({ '--hub': d.color })}
            title={!m.event ? 'Not on your calendar, so it can’t be ticked here' : `${d.name}${on ? ' · ticked · click to untick' : via ? ' · from Sanad’s Dept · click to tick' : ' · click to tick'}`}
            onClick={() => void setMeetingDepts(m, on ? (m.ticked || []).filter((c) => c !== d.code) : [...(m.ticked || []), d.code])}>{d.code}</button>
        );
      })}
    </span>
  );

  const pick = (ids: string[], sent = false, label = 'Send to…') => (
    <select
      className="pt-sn-pick"
      value=""
      disabled={busy}
      aria-label={sent ? 'Move to project' : 'Send to project'}
      onChange={(e) => { const p = projects.find((x) => x.key === e.target.value); if (p) void (sent ? moveSent(ids, p) : decide(ids, 'approve', p)); }}
    >
      <option value="">{label}</option>
      {squares.filter((q) => q.projects.length || tier1Info(q.code)?.code === q.code).map((q) => (
        <optgroup key={q.key} label={`${q.code} · ${q.name}`}>
          {tier1Info(q.code)?.code === q.code && <option value={`dept:${q.code}`}>{q.code}: no project (department task)</option>}
          {q.projects.map((p) => <option key={p.key} value={p.key}>{p.name}</option>)}
        </optgroup>
      ))}
    </select>
  );

  /** One waiting task (compact): drag it, edit it (✎) or bin it (×). */
  const pendingRow = (it: SanadPendingItem) =>
    editing && editing.id === it.id ? (
      <div key={it.id} className="pt-sn-task pt-sn-edit">
        <textarea className="dash-input pt-sn-edit-task" rows={2} value={editing.task} aria-label="Task"
          onChange={(e) => setEditing({ ...editing, task: e.target.value })} />
        <select className="dash-input pt-sn-edit-sm" value={editing.owner} aria-label="Owner" onChange={(e) => setEditing({ ...editing, owner: e.target.value })}>
          <option value="">No owner</option>
          {peopleFor(it.hub, it.owner).map((n) => <option key={n} value={n}>{n}</option>)}
        </select>
        <input type="date" className="dash-input pt-sn-edit-sm" value={editing.due} aria-label="Due date" onChange={(e) => setEditing({ ...editing, due: e.target.value })} />
        <button type="button" className="pt-sn-chip" disabled={busy} onClick={() => void saveEdit()}>Save</button>
        <button type="button" className="pt-sn-chip" disabled={busy} onClick={() => setEditing(null)}>Cancel</button>
      </div>
    ) : (
      <div key={it.id} className={'pt-sn-task' + lifted([it.id])} draggable={!busy} onDragStart={dragStart([it.id], it.task)} title={it.task}>
        <span className="pt-task-dot" style={{ background: SANAD_DOT }} />
        <span className="pt-sn-task-text">{it.task}</span>
        <span className="pt-sn-task-meta">{it.owner || 'No owner'}{it.due ? ` · ${fmtShort(it.due)}` : ''}</span>
        <button type="button" className="pt-sn-x" disabled={busy} title="Edit task, owner and due date" aria-label={`Edit ${it.task}`}
          onClick={() => setEditing({ id: it.id, task: it.task, owner: it.owner, due: it.due || '' })}>✎</button>
        <button type="button" className="pt-sn-x" disabled={busy} title="Move to the bin" aria-label={`Drop ${it.task}`} onClick={() => void decide([it.id], 'drop')}>×</button>
      </div>
    );
  /** A waiting task, plus an "Update existing task?" line when it repeats a current task. */
  const pendingLine = (it: SanadPendingItem) =>
    !it.match || keepNew.has(it.id) || (editing && editing.id === it.id) ? pendingRow(it) : (
      <div key={it.id} className="pt-sn-repeat">
        {pendingRow(it)}
        <div className="pt-sn-repeat-hint">
          <span className="pt-sn-repeat-text" title={it.match.task}>
            Same as current task: <b>{it.match.task}</b>{it.match.projectName ? ` · ${it.match.projectName}` : ''}{it.match.owner ? ` · ${it.match.owner}` : ''}
          </span>
          <button type="button" className="pt-sn-chip pt-sn-repeat-go" disabled={busy}
            title="Keep the current task (its project and Agenda card); take this note's owner and due date and add the note to its history"
            onClick={() => void merge(it)}>Update it</button>
          <button type="button" className="pt-sn-chip" disabled={busy} title="Treat it as a new task" onClick={() => setKeepNew((k) => new Set([...k, it.id]))}>New task</button>
        </div>
      </div>
    );

  const selProject = projects.find((p) => p.key === sel) || null;
  const myNames = useMemo(() => new Set((data?.myNames || []).map((n) => n.trim().toLowerCase())), [data]);
  const isMine = (owner: string) => myNames.has(owner.trim().toLowerCase());
  /** The task points at one of the picked department's project squares. */
  const known = (key: string) => !!key && deptProjects.some((p) => p.key === key);
  /** Where a task sits against the picked department / project (ignoring "mine"). */
  const inPlace = (x: { hub: string; project: string; depts?: string[] }) =>
    !!dept && inSquare(x) && (sel === NONE ? !known(x.project) : sel ? x.project === sel : true);
  /** Current tasks: with nothing picked, only your own; inside a department, everyone's (or yours with "My tasks only"). */
  const taskInScope = (x: { hub: string; project: string; owner: string; depts?: string[] }) =>
    dept ? inPlace(x) && (!mineOnly || isMine(x.owner)) : isMine(x.owner);
  const deptCode = square ? square.code : '';
  /** The picked Tier 1 department's "no project" target (a department task). */
  const deptTask = square ? DEPT_TASKS.find((d) => d.dept === square.code) || null : null;
  const scopeLabel = !dept
    ? 'Your tasks, every department'
    : sel === NONE ? `${deptCode} · no project` : selProject ? `${selProject.name} · ${deptCode}` : `${deptCode} · all projects`;
  /** Current tasks (open rows on Sanad's Tasks tabs) in scope, one card per person, soonest due first. */
  const people = useMemo(() => {
    const by = new Map<string, SanadSentItem[]>();
    for (const x of data?.sent || []) {
      if (!taskInScope(x)) continue;
      const k = x.owner || 'No owner';
      if (!by.has(k)) by.set(k, []);
      by.get(k)!.push(x);
    }
    const due = (x: SanadSentItem) => x.due || '9999-99-99';
    // Group each card by project: department-only tasks (no project) first, then
    // projects in the project row's order; soonest due first inside each group.
    const rank = (x: SanadSentItem) => {
      const i = projects.findIndex((p) => p.key === x.project);
      return i < 0 ? -1 : i;
    };
    const byProject = (a: SanadSentItem, b: SanadSentItem) =>
      rank(a) - rank(b) || (rank(a) < 0 ? hubCode(a.hub).localeCompare(hubCode(b.hub)) : 0) || due(a).localeCompare(due(b)) || a.task.localeCompare(b.task);
    const soonest = (items: SanadSentItem[]) => items.reduce((m, x) => (due(x) < m ? due(x) : m), '9999-99-99');
    return [...by.entries()]
      .map(([name, items]) => ({ name, items: items.sort(byProject), soonest: soonest(items) }))
      .sort((a, b) => Number(isMine(b.name)) - Number(isMine(a.name)) || a.soonest.localeCompare(b.soonest) || a.name.localeCompare(b.name));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, dept, sel, mineOnly, myNames, projects]);
  const currentCount = people.reduce((n, p) => n + p.items.length, 0);
  // Waiting (Dec 9, 2026): a routed meeting leaves the main list. With no department picked
  // (or the "—" square), only notes not routed to any department show; a department shows
  // only the notes routed to it (a meeting routed to several shows under each).
  // Dec 10 (Aldeeri): every transcript shows; waiting ones are highlighted, mapped ones faded.
  const shownMeetings = lockMatch
    ? meetings.filter((m) => lockMatch.test(m.title) || m.items.some((i) => lockMatch.item(i)))
    : dept
      ? meetings.filter((m) => m.items.some((i) => inPlace(i) && (!mineOnly || isMine(i.owner))))
      : meetings;
  const pendingKeys = new Set(meetings.map((m) => `done:${normT(m.title)}|${m.date || ''}`));
  const shownDone = doneMeetings.filter((d) => !pendingKeys.has(d.key) && (lockMatch ? lockMatch.test(d.title) || d.items.some((i) => lockMatch.item(i)) : dept ? d.items.some((i) => inPlace(i) && (!mineOnly || isMine(i.owner))) : true));
  const openDone = doneMeetings.find((d) => d.key === open) || null;
  // Waiting as a week calendar (Dec 10, 2026, Aldeeri): Mon–Sun columns, one card per meeting on
  // its day; arrows move a week back or forward, so old notes can be left behind.
  const todayLocal = localIso(new Date());
  const thisMonday = mondayOf(todayLocal);
  const monday = weekOf || thisMonday;
  const weekDays = Array.from({ length: 7 }, (_, i) => addDays(monday, i));
  const weekEnd = weekDays[6];
  const weekMeetings = shownMeetings.filter((m) => !!m.date && m.date >= monday && m.date <= weekEnd);
  const weekDone = shownDone.filter((d) => d.date >= monday && d.date <= weekEnd);
  const allDates = [...shownMeetings.map((m) => m.date), ...shownDone.map((d) => d.date)];
  const older = allDates.filter((d) => !!d && d < monday).length;
  const newer = allDates.filter((d) => !!d && d > weekEnd).length;
  // Project mode: the calendar's "<project> meetings" are the ones naming it, plus the meetings its transcripts came from (same title, same day).
  const tSig = lockMatch ? [...shownMeetings.map((m) => `${normT(m.title)}|${m.date || ''}`), ...shownDone.map((d) => `${normT(d.title)}|${d.date}`)].sort().join('\n') : '';
  const calMatch = useMemo(() => {
    if (!lockMatch) return undefined;
    const keys = new Set(tSig.split('\n'));
    return { label: lockMatch.label, test: (title: string, day: string) => lockMatch.test(title) || keys.has(`${normT(title)}|${day}`) };
  }, [lockMatch, tSig]);
  const weekDate = useMemo(() => { const [y, mo, d] = monday.split('-').map(Number); return new Date(y, mo - 1, d); }, [monday]);
  const calCode = (lock && tier1Of(projectDept(lock))) || (square && tier1Info(square.code)?.code) || (tier1Info(primaryDept(dashDept)) || TIER1_DEPTS[0]).code;
  const calColor = (tier1Info(calCode) || TIER1_DEPTS[0]).color;
  const undated = shownMeetings.filter((m) => !m.date);
  const weekLabel = `${fmtShort(monday)} – ${fmtShort(weekEnd)}, ${weekEnd.slice(0, 4)}`;
  const weeksBack = Math.round((Date.parse(thisMonday) - Date.parse(monday)) / (7 * 864e5));
  const weekRel = weeksBack === 0 ? 'This week' : weeksBack === 1 ? 'Last week' : weeksBack === -1 ? 'Next week' : weeksBack > 0 ? `${weeksBack} weeks ago` : `In ${-weeksBack} weeks`;
  // ← / → move a week (not while typing, or while a transcript popup is open).
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (open || e.altKey || e.ctrlKey || e.metaKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
      if (e.key === 'ArrowLeft') setWeekOf(addDays(monday, -7));
      else if (e.key === 'ArrowRight') setWeekOf(addDays(monday, 7));
    };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, [monday, open]);
  const noProjectCount = dept
    ? (data?.sent || []).filter((x) => inSquare(x) && !known(x.project)).length + meetings.flatMap((m) => m.items).filter((i) => inSquare(i) && !known(i.project)).length
    : 0;
  const projName = (key: string, fallback: string) => {
    const p = projects.find((x) => x.key === key);
    return p ? shortCode(p.name).code : fallback ? fallback : '';
  };
  const todayIso = new Date().toISOString().slice(0, 10);

  const why = data?.calendarReason || '';
  // Check SERVICE_DISABLED first: Google also sends PERMISSION_DENIED with it.
  const calFix = /SERVICE_DISABLED|accessNotConfigured/i.test(why)
    ? 'The Google Calendar API is turned off in the dashboard’s Google Cloud project, so an admin has to turn it on there. Signing in again won’t help.'
    : /SCOPE_INSUFFICIENT|insufficientPermissions|PERMISSION_DENIED/i.test(why)
      ? 'Google didn’t give the dashboard calendar permission at sign-in. Sign out, sign in again, and on Google’s permission screen tick the box to see your calendars.'
      : /401|UNAUTHENTICATED/i.test(why)
        ? 'Your Google sign-in has expired. Sign out and sign in again.'
        : 'Sign out and sign in again to allow it.';
  const calNote =
    data?.calendar === 'unavailable'
      ? `The dashboard can’t see your Google Calendar yet, so it can’t tell which meetings you were in. ${calFix}${why ? ` (Google says: ${why})` : ''}`
      : data?.calendar === 'preview'
        ? 'A preview can’t see the other person’s calendar, so no meeting notes show here.'
        : null;

  const hint = lockMatch
    ? 'Hover a transcript to see its meeting on the calendar, or click it to open.'
    : dept
    ? `${square?.name || deptCode} (${deptCode}): pick a project, or drag a meeting onto one.`
    : 'Hover a transcript to see where it goes, click it to open, or drop it on a department or project to map it.';

  return (
    <section className={(lock ? 'pt-sn pt-sn-inproj' : 'pt-card pt-sn') + (drag ? ' pt-sn-dragging' : '')}>
      {msg && (
        <div className={'pt-sn-toast' + (msg.bad ? ' pt-sn-toast-bad' : '')} role="status">
          <span>{msg.text}</span>
          {undo && !msg.bad && <button type="button" className="pt-sn-link" disabled={busy} onClick={() => void restore()}>Undo</button>}
          {undoSent && !msg.bad && <button type="button" className="pt-sn-link" disabled={busy} onClick={() => void restoreSent()}>Undo</button>}
          <button type="button" className="pt-sn-x" aria-label="Close" onClick={() => setMsg(null)}>×</button>
        </div>
      )}
      {error && <p className="pt-empty">{error instanceof Error ? error.message : 'Could not load the meeting notes.'}</p>}
      {isLoading && <p className="pt-empty">Loading meeting notes…</p>}

      {/* The bin: top right of the page, only while something is in the air. */}
      <div
        ref={binRef}
        className={'pt-sn-bin' + (drag || binGulp ? ' pt-sn-bin-show' : '') + (over === 'bin' ? ' pt-sn-over-bin' : '') + (binGulp ? ' pt-sn-bin-gulp' : '')}
        title="Bin: drop here to drop it (you can undo)"
        aria-hidden={!drag}
        {...binDrop}
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <g className="pt-sn-bin-lid"><path d="M3 6h18M8 6V4h8v2" /></g>
          <path d="M6 6l1 14h10l1-14M10 10v7M14 10v7" />
        </svg>
        <span>Bin</span>
      </div>
      {bursts.map((b) => (
        <span key={b.id} className="pt-sn-burst" style={cssVars({ left: `${b.x}px`, top: `${b.y}px`, '--c': b.color })} aria-hidden="true">
          {Array.from({ length: 10 }, (_, i) => <i key={i} style={cssVars({ '--a': `${i * 36}deg`, '--d': `${26 + (i % 3) * 8}px` })} />)}
        </span>
      ))}

      {data && (
        <>
          <div className="pt-sn-board" ref={boardRef}>
            <svg className="pt-sn-wires" aria-hidden="true">
              {wires.map((w, i) => (
                <path key={i} d={w.d} stroke={w.color} strokeWidth={w.width} fill="none" strokeLinecap="round" />
              ))}
            </svg>

            {!lock && <div className={'pt-sn-row1' + (dept ? ' pt-sn-has-pick' : '')} role="tablist" aria-label="Departments">
              {squares.map((q, i) => {
                const n = hubTargets.get(q.key) || 0;
                const empty = q.hubs.length === 0 && q.projects.length === 0 && q.key !== NO_DEPT;
                return (
                  <button
                    key={q.key}
                    ref={(el) => { if (el) hubRefs.current.set(q.key, el); else hubRefs.current.delete(q.key); }}
                    type="button"
                    role="tab"
                    style={cssVars({ '--hub': q.color, '--i': String(i) })}
                    className={'pt-sn-hub-tag' + (q.code.length > 3 ? ' pt-sn-hub-tag-long' : '') + (dept === q.key ? ' pt-sn-hub-tag-on' : '') + (empty ? ' pt-sn-hub-tag-empty' : '') + (q.key.startsWith('hub:') || q.key === NO_DEPT ? ' pt-sn-hub-tag-extra' : '') + (n ? ' pt-sn-hit' : '') + (over === `hub:${q.key}` ? ' pt-sn-over' : '')}
                    title={empty ? `${q.name}: no Sanad hub yet` : q.name}
                    aria-selected={dept === q.key}
                    onClick={() => pickDept(q.key)}
                    onMouseEnter={() => setStatus(empty ? `${q.name} (${q.code}): no Sanad hub yet` : `${q.name} (${q.code})`)}
                    onMouseLeave={() => setStatus(null)}
                    {...dropOnHub(q.key)}
                  >
                    {q.code}
                    {n > 0 && <span className="pt-sn-badge">{n}</span>}
                  </button>
                );
              })}
            </div>}
            {dept && !lock && (
              <div key={dept} className={'pt-sn-row2' + (popping ? ' pt-sn-row2-in' : '') + (sel ? ' pt-sn-has-pick' : '')} style={cssVars({ '--hub': square?.color || 'var(--dept-none)' })} role="tablist" aria-label={`${deptCode} projects`}>
                {deptProjects.map((p, i) => {
                  const sc = shortCode(p.name);
                  const n = targets.get(p.key) || 0;
                  return (
                    <div
                      key={p.key}
                      ref={(el) => { if (el) projRefs.current.set(p.key, el); else projRefs.current.delete(p.key); }}
                      className={'pt-sn-proj' + (over === p.key ? ' pt-sn-over' : '') + (n ? ' pt-sn-hit' : '') + (sel === p.key ? ' pt-sn-sel' : '') + (landed === p.key ? ' pt-sn-land' : '')}
                      style={cssVars({ '--i': String(i) })}
                      role="tab"
                      tabIndex={0}
                      aria-selected={sel === p.key}
                      onClick={() => pickProject(p.key)}
                      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pickProject(p.key); } }}
                      title={`${p.name} · ${deptCode}`}
                      onMouseEnter={() => setStatus(`${p.name} · ${deptCode}`)}
                      onMouseLeave={() => setStatus(null)}
                      {...dropOn(p)}
                    >
                      <span className="pt-sn-proj-code">{sc.code}</span>
                      {sc.sub && <span className="pt-sn-proj-sub">{sc.sub}</span>}
                      {n > 0 && <span className="pt-sn-badge">{n}</span>}
                    </div>
                  );
                })}
                <div
                  ref={(el) => { if (deptTask) { if (el) projRefs.current.set(deptTask.key, el); else projRefs.current.delete(deptTask.key); } }}
                  className={'pt-sn-proj pt-sn-proj-none' + (sel === NONE ? ' pt-sn-sel' : '') + (deptTask && over === deptTask.key ? ' pt-sn-over' : '') + (deptTask && landed === deptTask.key ? ' pt-sn-land' : '')}
                  style={cssVars({ '--i': String(deptProjects.length) })}
                  role="tab"
                  tabIndex={0}
                  aria-selected={sel === NONE}
                  onClick={() => pickProject(NONE)}
                  onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pickProject(NONE); } }}
                  title={`${deptCode}: tasks with no project. Drop a meeting or task here to make it a ${deptCode} department task.`}
                  onMouseEnter={() => setStatus(`${deptCode}: tasks with no project (drop here for a department task)`)}
                  onMouseLeave={() => setStatus(null)}
                  {...(deptTask ? dropOn(deptTask) : {})}
                >
                  <span className="pt-sn-proj-code">—</span>
                  <span className="pt-sn-proj-sub">No project</span>
                  {noProjectCount > 0 && <span className="pt-sn-badge pt-sn-badge-quiet">{noProjectCount}</span>}
                </div>
              </div>
            )}
            <div className="pt-sn-status" aria-live="polite">
              {status || (activeMeeting
                ? `${activeMeeting.title}: ${activeMeeting.items.length} task${activeMeeting.items.length === 1 ? '' : 's'} waiting${unsorted ? `, ${unsorted} with no project yet` : ''}${activeDone ? `, ${activeDone.items.length} mapped` : ''}`
                : activeDone ? `${activeDone.title}: mapped, ${activeDone.items.length} task${activeDone.items.length === 1 ? '' : 's'}` : hint)}
            </div>

            <div className="pt-sn-inbox">
              {/* One week bar drives the Transcripts row and the calendar below (Dec 10, Aldeeri). ← / → keys work too. */}
              <div className="pt-sn-weekbar">
                <button type="button" className="pt-sn-weekarrow" aria-label="Previous week" title="Previous week (←)" onClick={() => setWeekOf(addDays(monday, -7))}>‹</button>
                <div className="pt-sn-weekmid">
                  <span className="pt-sn-weekrel">{weekRel}</span>
                  <span className="pt-sn-weekrange">{weekLabel}</span>
                </div>
                <button type="button" className="pt-sn-weekarrow" aria-label="Next week" title="Next week (→)" onClick={() => setWeekOf(addDays(monday, 7))}>›</button>
                <button type="button" className="pt-print-btn pt-sn-weektoday" disabled={monday === thisMonday} onClick={() => setWeekOf(null)}>This week</button>
                <span className="pt-sn-meta pt-sn-weekmore">{older ? `${older} older transcript${older === 1 ? '' : 's'}` : ''}{older && newer ? ' · ' : ''}{newer ? `${newer} newer` : ''}</span>
              </div>
              <div className="pt-sn-inbox-head">
                Transcripts {shownMeetings.length > 0 && <span className="pt-sn-count" title="Waiting">{shownMeetings.length} waiting</span>}
                {shownDone.length > 0 && <span className="pt-sn-meta" style={{ textTransform: 'none', letterSpacing: 0 }}>{shownDone.length} mapped</span>}
                {dept && <span className="pt-sn-meta" style={{ textTransform: 'none', letterSpacing: 0 }}>{scopeLabel}{mineOnly ? ' · mine' : ''}</span>}
                <span className="pt-sn-spacer" />
                {dept && (
                  <button type="button" className={'pt-sn-chip' + (mineOnly ? ' pt-sn-chip-go' : '')} aria-pressed={mineOnly} onClick={() => setMineOnly((v) => !v)}>
                    {mineOnly ? '✓ ' : ''}My items only
                  </button>
                )}
              </div>
              {calNote && <p className="pt-empty">{calNote}</p>}
              {!calNote && shownMeetings.length + shownDone.length === 0 && <p className="pt-empty">No meeting transcripts here.</p>}
              <div className="pt-sn-week pt-sn-tweek">
                {weekDays.map((day) => (
                  <div key={day} className={'pt-sn-day' + (day === todayLocal ? ' pt-sn-day-today' : '')}>
                    <div className="pt-sn-day-head">{dayHead(day)}</div>
                    <div className="pt-sn-day-cards">
                {weekMeetings.filter((m) => m.date === day).map((m) => (
                  <div
                    key={m.key}
                    ref={(el) => { if (el) meetRefs.current.set(m.key, el); else meetRefs.current.delete(m.key); }}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setOpen((o) => (o === m.key ? null : m.key)); } }}
                    draggable={!busy}
                    onDragStart={(e) => { setHover(m.key); dragStart(m.items.map((i) => i.id), m.title)(e); }}
                    onMouseEnter={() => { if (!drag) setHover(m.key); }}
                    onMouseLeave={() => { if (!drag) setHover((h) => (h === m.key ? null : h)); }}
                    className={'pt-sn-meet' + (open === m.key ? ' pt-sn-meet-on' : '') + lifted(m.items.map((i) => i.id))}
                    aria-expanded={open === m.key}
                    onClick={() => setOpen((o) => (o === m.key ? null : m.key))}
                    title={`${m.title}: click to open, drag onto a project to send all ${m.items.length} tasks`}
                  >
                    <span className="pt-sn-meet-date">{fmtShort(m.date)}</span>
                    <span className="pt-sn-meet-title">{m.title}</span>
                    <span className="pt-sn-badge pt-sn-badge-meet">{m.items.length}</span>
                    {deptTicks(m)}
                  </div>
                ))}
                {weekDone.filter((d) => d.date === day).map((d) => (
                  <div
                    key={d.key}
                    ref={(el) => { if (el) meetRefs.current.set(d.key, el); else meetRefs.current.delete(d.key); }}
                    role="button"
                    tabIndex={0}
                    className={'pt-sn-meet pt-sn-meet-done' + (open === d.key ? ' pt-sn-meet-on' : '')}
                    onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setOpen((o) => (o === d.key ? null : d.key)); } }}
                    onMouseEnter={() => { if (!drag) setHover(d.key); }}
                    onMouseLeave={() => { if (!drag) setHover((h) => (h === d.key ? null : h)); }}
                    onClick={() => setOpen((o) => (o === d.key ? null : d.key))}
                    aria-expanded={open === d.key}
                    title={`${d.title}: mapped (${d.items.length} task${d.items.length === 1 ? '' : 's'}). Click to see where they went.`}
                  >
                    <span className="pt-sn-meet-title">{d.title}</span>
                    <span className="pt-sn-badge pt-sn-badge-meet pt-sn-badge-done">✓ {d.items.length}</span>
                  </div>
                ))}
                    </div>
                  </div>
                ))}
              </div>
              {undated.length > 0 && (
                <div className="pt-sn-undated">
                  <span className="pt-sn-meta">No date</span>
                  {undated.map((m) => (
                    <button key={m.key} type="button" className={'pt-sn-chip' + (open === m.key ? ' pt-sn-chip-go' : '')} onClick={() => setOpen((o) => (o === m.key ? null : m.key))}>
                      {m.title} · {m.items.length}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="pt-dm pt-sn-cal" style={cssVars({ '--hub': calColor })}>
              <MeetingsWeek code={calCode} allProjects={zohoRows.status === 'ok' ? zohoRows.data : []} previewing={!!preview}
                week={weekDate} onWeek={(d) => setWeekOf(localIso(d))} embedded match={calMatch} />
            </div>
          </div>

          {(openMeeting || openDone) && (
            <div className={'pt-sn-pop-back' + (drag ? ' pt-sn-pop-drag' : '')} onClick={() => setOpen(null)}>
            <div className="pt-sn-pop" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
          {openDone && !openMeeting && (
            <div className="pt-sn-open pt-sn-open-done">
              <div className="pt-sn-open-head">
                <strong>{openDone.title}</strong>
                <span className="pt-sn-meta">{fmtDay(openDone.date)} · mapped</span>
                <span className="pt-sn-spacer" />
                <button type="button" className="pt-sn-x" aria-label="Close" onClick={() => setOpen(null)}>×</button>
              </div>
              {openDone.items.map((x) => (
                <div key={x.id} className="pt-sn-task pt-sn-task-done">
                  <span className="pt-task-dot" style={{ background: SANAD_DOT }} />
                  <span className="pt-sn-task-text">{x.task}</span>
                  <span className="pt-sn-task-meta">{projName(x.project, x.projectName) || hubCode(x.hub)}{x.owner ? ` · ${x.owner}` : ''}{x.due ? ` · ${fmtShort(x.due)}` : ''}</span>
                </div>
              ))}
            </div>
          )}

          {openMeeting && (
            <div className="pt-sn-open">
              <div className="pt-sn-open-head">
                <strong>{openMeeting.title}</strong>
                <span className="pt-sn-meta">{fmtDay(openMeeting.date)}</span>
                {openMeeting.link && <a className="pt-sn-meta" href={openMeeting.link} target="_blank" rel="noreferrer">Open notes</a>}
                {deptTicks(openMeeting, true)}
                <span className="pt-sn-spacer" />
                {pick(openMeeting.items.map((i) => i.id), false, 'Send all to…')}
                <button type="button" className="pt-sn-chip" disabled={busy} onClick={() => void decide(openMeeting.items.map((i) => i.id), 'drop')}>Bin all</button>
                <button type="button" className="pt-sn-x" aria-label="Close" onClick={() => setOpen(null)}>×</button>
              </div>
              {groupsOf(openMeeting, projects).map((g) => (
                <div key={g.key || 'none'} className={'pt-sn-group' + lifted(g.items.map((i) => i.id))} draggable={!busy} onDragStart={dragStart(g.items.map((i) => i.id), g.label)}>
                  <div className="pt-sn-group-head">
                    <span className="pt-sn-grip" aria-hidden="true">⠿</span>
                    <strong>{g.label}</strong>
                    <span className="pt-sn-meta">{g.items.length}</span>
                    <span className="pt-sn-spacer" />
                    {g.key && (
                      <button type="button" className="pt-sn-chip pt-sn-chip-go" disabled={busy}
                        onClick={() => { const p = projects.find((x) => x.key === g.key); if (p) void decide(g.items.map((i) => i.id), 'approve', p); }}>
                        Send to {shortCode(g.label).code}
                      </button>
                    )}
                    {pick(g.items.map((i) => i.id))}
                  </div>
                  {g.items.map(pendingLine)}
                </div>
              ))}
            </div>
          )}
            </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}
