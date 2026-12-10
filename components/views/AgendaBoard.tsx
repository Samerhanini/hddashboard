'use client';

import { TIER1_DEPTS, tier1Info, tier1Of } from '@/lib/departments';
import { forumOn, agendaMapFor, topicOfList } from '@/lib/agendaSettings';
import { useEffect, useMemo, useState, type CSSProperties, type DragEvent } from 'react';
import { isTemplateTask, sameStaff, sanadKey } from '@/lib/agendaTopics';

const NO_LIST = 'No task list';
const listName = (tl: string | undefined) => (tl || '').trim() || NO_LIST;
import { SANAD_DOT, ZOHO_DOT, isoWeek, primaryDept, projectDept, rowInDept, sanadInProject } from '@/lib/rules';
import { useAgendaMarks, useAgendaSettings, useProjectPeople, useProjectTasks, useSanadTasks, useTaskNotes, useZohoTaskWrites } from '@/lib/hooks';
import type { AgendaMarkRow, Dept, ProjectRow, SanadTaskRow, TaskRow } from '@/lib/types';
import { useDashboard } from '../DashboardContext';
import SanadView from './SanadView';
import AgendaForum from './AgendaForum';

// The Agenda (Dec 8, 2026, Aldeeri's design): the Sanad page's interface with a
// fixed board of topic cards. Department squares, then the department's project
// squares; below, the project's standing topics (lib/agendaTopics.ts) as cards in
// the same order on every project, shown even when empty. Zoho tasks land on a
// topic by task list. Since Dec 9 (Aldeeri) each card is simply one of the project's own
// Zoho task lists (no topic grouping for now); Sanad items wait in their own purple card until someone
// drags them onto a topic (saved in the Agenda Topics tab). In each card the key
// tasks (overdue, Zoho priority High, or starred) lead in bold; the rest are grey,
// three shown, then "+ n more"; tasks due after the two-week window fold under Later.
// Dec 9, 2026 (Aldeeri): no department or project rows here any more (inside a project
// they repeat the sidebar; the Tier 3 Meetings page has its own). Click a card's title
// bar to open it across the full width: key tasks show with name, date, person and
// status; the other tasks fold under one line until opened.

const DRAG_TYPE = 'application/x-agenda-sanad';
const cssVars = (v: Record<string, string>) => v as CSSProperties;

/** The project's effective department (sheet override, DEPT_OVERRIDES, else name prefix): rowDept alone is null for ordinary projects. */
const deptOfProject = projectDept;
/** Tasks due within this many days count as "this week"; later ones fold under Later. */
const HORIZON_DAYS = 14;

/** Short label for a 48px project square from a Zoho name: "HD744BRO-Main" -> 744 / BRO; "HDRUSTMALL-Main" -> RUS / MALL. */
export function squareLabel(name: string): { code: string; sub: string } {
  const seg = String(name || '').replace(/^[A-Z]{2}/i, '').replace(/^[-\s]+/, '').split('-')[0];
  const m = seg.match(/^(\d+)(.*)$/);
  if (m) return { code: m[1].slice(0, 4), sub: m[2].slice(0, 8) };
  return { code: seg.slice(0, 3).toUpperCase(), sub: seg.slice(3, 11) };
}

const MO = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
/** Local calendar day "YYYY-MM-DD" of a Zoho date ("2026-12-04T00:00:00-05:00" or "2026-12-04"). */
const dayOf = (v: string | null) => (v ? String(v).slice(0, 10) : '');
const localDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const fmtDue = (day: string, thisYear: string) => (day ? `${MO[+day.slice(5, 7) - 1]} ${+day.slice(8, 10)}${day.slice(0, 4) !== thisYear ? ` '${day.slice(2, 4)}` : ''}` : '—');
const firstName = (owners: string) => {
  const list = owners.split(',').map((s) => s.trim()).filter((s) => s && s !== 'Unassigned');
  if (!list.length) return '';
  return list[0].split(/\s+/)[0] + (list.length > 1 ? ` +${list.length - 1}` : '');
};

/** One row on the board: a Zoho task or a Sanad item, normalised. */
interface Item {
  kind: 'zoho' | 'sanad';
  /** Zoho task id, or sanadKey(hub, task). */
  key: string;
  text: string;
  owner: string;
  due: string;
  late: boolean;
  high: boolean;
  starred: boolean;
  mine: boolean;
  inProgress: boolean;
  /** Zoho or Sanad status, shown on a card opened full width. */
  status: string;
  /** Every owner's full name, shown on a card opened full width. */
  ownerFull: string;
  topic: string;
  tip: string;
  zoho?: TaskRow;
  /** Sanad items: the row id on Sanad's sheet ("HD-12", "MT|8") and the task as written there. */
  sanadId?: string;
  sanadTask?: string;
}
const isKey = (x: Item) => x.late || x.high || x.starred;

/**
 * `project` given (the Tier 3 Meetings page): show that project's board instead of the
 * one open in the sidebar, without the By phase and Meetings buttons.
 */
export default function AgendaBoard({ onByPhase, hasPhaseView = false, project: projectProp }: { onByPhase?: () => void; hasPhaseView?: boolean; project?: ProjectRow }) {
  const ctx = useDashboard();
  const { canEdit, myEmail, hasFeature, selectView } = ctx;
  const embedded = !!projectProp;
  const project = projectProp || ctx.project;
  const projectId = projectProp ? projectProp.id : ctx.projectId;
  const projDept = deptOfProject(project);

  const ts = useProjectTasks(projectId);
  const sn = useSanadTasks(!!projectId);
  const marks = useAgendaMarks(projectId);
  const tn = useTaskNotes(!!projectId);
  // Settings → Agenda (Dec 10, 2026, Mohammad): the department's own topics, each with the
  // Zoho task lists connected to it. null = no topics yet: one card per task list, as before.
  const agSet = useAgendaSettings(!!projectId);
  const projTier1 = tier1Of(projDept);
  const topicMap = useMemo(() => agendaMapFor(agSet.status === 'ok' ? agSet.data : [], projTier1), [agSet.status, agSet.data, projTier1]);
  /** Settings → Agenda "Weekly forum updates" (Dec 10, 2026, Mohammad): the project's Zoho forum update above the Sanad items. */
  const showForum = agSet.status === 'ok' && forumOn(agSet.data, projTier1);
  /** The card a Zoho task goes on: its task list, or (with topics) the topic its list is connected to ('' = not shown). */
  const cardOf = (tasklist: string | undefined) => (topicMap ? topicOfList(topicMap, listName(tasklist)) : listName(tasklist));

  /** Agenda | Meetings tabs inside a project's Agenda (Dec 10, 2026). */
  const [tab, setTab] = useState<'agenda' | 'meetings'>('agenda');
  const [mineOnly, setMineOnly] = useState(false);
  const [keyOnly, setKeyOnly] = useState(false);
  const [more, setMore] = useState<Set<string>>(new Set());
  /** The topic card opened across the full width (click its title bar). */
  const [wide, setWide] = useState<string | null>(null);
  const [later, setLater] = useState<Set<string>>(new Set());
  const [running, setRunning] = useState(false);
  const [cur, setCur] = useState(0);
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const [picked, setPicked] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [over, setOver] = useState<string | null>(null);
  const [landed, setLanded] = useState<string | null>(null);
  const [err, setErr] = useState('');
  const [copyLabel, setCopyLabel] = useState('Copy agenda');
  /** Changes saved (or being saved) since the last load: kind|key -> value ('' = taken off). */
  const [local, setLocal] = useState<Map<string, string>>(new Map());
  const [editNote, setEditNote] = useState<{ id: string; text: string } | null>(null);
  const [noteSaving, setNoteSaving] = useState(false);
  const [noteErr, setNoteErr] = useState('');
  // Sanad items completed or deleted here (Dec 10, 2026): hidden at once, with an Undo bar.
  const [gone, setGone] = useState<Set<string>>(new Set());
  const [undo, setUndo] = useState<{ label: string; items: { id: string; task: string; status: string }[]; zoho?: { task_id: string; task: string; status_id: string } } | null>(null);
  // Zoho tasks (Dec 10, 2026, Aldeeri's go-ahead): delete asks first; owner / due date edit in a small row.
  const [confirmDel, setConfirmDel] = useState<string | null>(null);
  const [zEdit, setZEdit] = useState<{ id: string; owner: string; due: string } | null>(null);
  const [zSaving, setZSaving] = useState(false);
  // Zoho buttons only when switched on (Dec 10, 2026, Aldeeri: "make it read only for now").
  const zw = useZohoTaskWrites(canEdit);
  const zohoEdit = canEdit && !!zw.data?.enabled;
  const [closing, setClosing] = useState(false);

  useEffect(() => {
    setKeyOnly(false);
    setTab('agenda');
    setRunning(false); setCur(0); setTicked(new Set()); setMore(new Set()); setWide(null); setLater(new Set()); setLocal(new Map()); setPicked(null); setEditNote(null); setErr('');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);

  // Cards = the project's own Zoho task lists (Aldeeri, Dec 9, 2026: "just show task lists
  // from Zoho per project, we can unify later"). Ordered by phase (Zoho's phase order),
  // then by first appearance; tasks with no task list go last. The Agenda Setup sheet
  // (lib/server/agendaSetup.ts) stays in the code but is not read for now.
  const topics = useMemo(() => {
    if (topicMap) return topicMap.topics.map((t) => ({ code: t, title: t }));
    const seen = new Map<string, { first: number }>();
    if (ts.status === 'ok') {
      let i = 0;
      for (const t of ts.data) {
        if (t.project_id && t.project_id !== projectId) continue;
        if (isTemplateTask(t.task)) continue;
        const name = listName(t.tasklist);
        if (!seen.has(name)) seen.set(name, { first: i++ });
      }
    }
    return [...seen.entries()]
      .sort((a, b) => {
        const rank = (n: string) => (n === NO_LIST ? 1 : 0);
        return rank(a[0]) - rank(b[0]) || a[1].first - b[1].first;
      })
      .map(([name]) => ({ code: name, title: name }));
  }, [ts.status, ts.data, projectId, topicMap]);
  const now = new Date();
  const today = localDay(now);
  const horizon = localDay(new Date(now.getTime() + HORIZON_DAYS * 864e5));
  const thisYear = today.slice(0, 4);

  const markOf = useMemo(() => {
    const m = new Map<string, string>();
    if (marks.status === 'ok') for (const r of marks.data as AgendaMarkRow[]) m.set(`${r.kind}|${r.key}`, r.value);
    for (const [k, v] of local) m.set(k, v);
    return m;
  }, [marks.status, marks.data, local]);

  const notes = useMemo(() => {
    const m = new Map<string, string>();
    if (tn.status === 'ok') for (const r of tn.data) if (r.project_id === projectId && r.note) m.set(r.task_id, r.note);
    return m;
  }, [tn.status, tn.data, projectId]);

  const { zoho, sanad } = useMemo(() => {
    const zoho: Item[] = [];
    const sanad: Item[] = [];
    if (ts.status === 'ok') {
      for (const t of ts.data) {
        if (t.project_id && t.project_id !== projectId) continue;
        if (isTemplateTask(t.task)) continue;
        if (gone.has(t.id)) continue;
        const due = dayOf(t.due);
        zoho.push({
          kind: 'zoho', key: t.id, text: t.task, owner: firstName(t.owners), due,
          status: t.status || '', ownerFull: t.owners && t.owners !== 'Unassigned' ? t.owners : '',
          late: !!due && due < today, high: (t.priority || '') === 'high', starred: markOf.get(`star|${t.id}`) === '1',
          mine: !!myEmail && (t.owner_emails || []).some((e) => sameStaff(e, myEmail)),
          inProgress: /progress/i.test(t.status), topic: cardOf(t.tasklist),
          tip: `${t.tasklist || 'No task list'} · ${t.status}${t.owners && t.owners !== 'Unassigned' ? ' · ' + t.owners : ' · No owner'}`, zoho: t,
        });
      }
    }
    if (sn.status === 'ok' && project) {
      for (const t of sn.data as SanadTaskRow[]) {
        if (!sanadInProject(t, project as ProjectRow)) continue;
        if (gone.has(t.id)) continue;
        const key = sanadKey(t.hub, t.task);
        const due = t.due || '';
        sanad.push({
          kind: 'sanad', key, text: t.task, owner: firstName(t.owner), due,
          status: t.status || '', ownerFull: t.owner || '',
          // Sanad items are starred by default (Dec 10, 2026, Aldeeri); '0' = someone unstarred it.
          late: !!due && due < today, high: false, starred: markOf.get(`star|${key}`) !== '0',
          mine: !!myEmail && sameStaff(t.owner_email || '', myEmail),
          inProgress: true, topic: markOf.get(`sanad|${key}`) || '',
          tip: `Sanad · ${t.status} · ${t.source}`,
          sanadId: t.id, sanadTask: t.task,
        });
      }
    }
    return { zoho, sanad };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ts.status, ts.data, sn.status, sn.data, project, projectId, markOf, today, myEmail, topicMap, gone]);

  const visible = (x: Item) => !mineOnly || x.mine;
  const codes = new Set(topics.map((t) => t.code));
  const waiting = sanad.filter((x) => !codes.has(x.topic) && visible(x));

  type Card = { code: string; title: string; key: Item[]; rest: Item[]; later: Item[] };
  const cards: Card[] = topics.map((tp) => {
    const sanadHere = sanad.filter((x) => x.topic === tp.code && visible(x));
    const z = zoho.filter((x) => x.topic === tp.code && visible(x));
    const thisWeek = z.filter((x) => !x.due || x.due <= horizon || x.inProgress);
    const all = [...sanadHere, ...thisWeek];
    const byDue = (a: Item, b: Item) => (a.due || '9').localeCompare(b.due || '9');
    return {
      code: tp.code, title: tp.title,
      key: all.filter(isKey).sort((a, b) => Number(b.late) - Number(a.late) || byDue(a, b)),
      rest: all.filter((x) => !isKey(x)).sort((a, b) => (a.kind === b.kind ? byDue(a, b) : a.kind === 'sanad' ? -1 : 1)),
      later: z.filter((x) => !all.includes(x)).sort(byDue),
    };
  });
  // Dec 10 (Aldeeri): "Starred only" shows just the starred tasks, and task lists with
  // nothing in them (this week or later) are left off the board.
  const shownCards: Card[] = cards
    .map((c) => (keyOnly ? { ...c, key: c.key.filter((x) => x.starred), rest: c.rest.filter((x) => x.starred), later: c.later.filter((x) => x.starred) } : c))
    .filter((c) => c.key.length + c.rest.length + c.later.length > 0);
  const thisWeekN = cards.reduce((s, c) => s + c.key.length + c.rest.length, 0);
  const starN = cards.reduce((s, c) => s + [...c.key, ...c.rest].filter((x) => x.starred).length, 0);

  /** Save one choice, optimistically; on failure put it back and say so. */
  const save = async (kind: 'sanad' | 'star', key: string, value: string, task: string) => {
    const k = `${kind}|${key}`;
    const before = markOf.get(k) || '';
    setLocal((m) => new Map(m).set(k, value));
    setErr('');
    try {
      const res = await fetch('/api/agenda-topics', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ project_id: projectId, kind, key, value, task: task.slice(0, 300) }) });
      if (!res.ok) { const b = await res.json().catch(() => ({})); throw new Error((b as { message?: string; error?: string }).message || (b as { error?: string }).error || 'Couldn’t save.'); }
    } catch (e) {
      setLocal((m) => new Map(m).set(k, before));
      setErr(e instanceof Error ? e.message : 'Couldn’t save.');
    }
  };
  const place = (key: string, topic: string) => {
    const it = sanad.find((x) => x.key === key);
    if (!it || it.topic === topic) { setPicked(null); return; }
    setPicked(null);
    setLanded(topic || 'sanad');
    setTimeout(() => setLanded(null), 600);
    void save('sanad', key, topic, it.text);
  };
  /** Complete or delete a Sanad item: only its Status on Sanad's sheet changes (never Zoho). */
  const closeSanad = async (x: Item, action: 'done' | 'delete') => {
    if (!canEdit || !x.sanadId || !x.sanadTask || closing) return;
    const id = x.sanadId;
    setGone((g) => new Set(g).add(id));
    setErr(''); setUndo(null); setClosing(true);
    try {
      const res = await fetch('/api/agenda/sanad-status', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, items: [{ id, task: x.sanadTask }] }) });
      const b = (await res.json().catch(() => ({}))) as { message?: string; old?: { id: string; task: string; status: string }[] };
      if (!res.ok) throw new Error(b.message || 'Couldn’t save.');
      setUndo({ label: `${action === 'done' ? 'Marked done' : 'Deleted'}: “${x.text.length > 60 ? x.text.slice(0, 57) + '…' : x.text}”`, items: b.old || [] });
      sn.refresh();
    } catch (e) {
      setGone((g) => { const n = new Set(g); n.delete(id); return n; });
      setErr(e instanceof Error ? e.message : 'Couldn’t save.');
      sn.refresh();
    } finally { setClosing(false); }
  };
  /** One allowed change to a Zoho task: complete, delete, owner or due date (Agenda → Zoho, Dec 10, 2026). */
  const zohoCall = async (x: Item, body: Record<string, string>): Promise<{ old_status_id?: string }> => {
    const res = await fetch('/api/agenda/zoho-task', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ project_id: projectId, task_id: x.key, task: x.text, ...body }) });
    const b = (await res.json().catch(() => ({}))) as { message?: string; old_status_id?: string };
    if (!res.ok) throw new Error(b.message || 'Zoho didn’t accept the change.');
    return b;
  };
  const closeZoho = async (x: Item, action: 'done' | 'delete') => {
    if (!canEdit || !x.zoho || closing) return;
    const id = x.key;
    setConfirmDel(null);
    setGone((g) => new Set(g).add(id));
    setErr(''); setUndo(null); setClosing(true);
    try {
      const b = await zohoCall(x, { action });
      const short = x.text.length > 60 ? x.text.slice(0, 57) + '…' : x.text;
      setUndo(action === 'done'
        ? { label: `Closed in Zoho: “${short}”`, items: [], zoho: b.old_status_id ? { task_id: id, task: x.text, status_id: b.old_status_id } : undefined }
        : { label: `Deleted from Zoho: “${short}”`, items: [] });
      ts.refresh();
    } catch (e) {
      setGone((g) => { const n = new Set(g); n.delete(id); return n; });
      setErr(e instanceof Error ? e.message : 'Couldn’t save.');
      ts.refresh();
    } finally { setClosing(false); }
  };
  const people = useProjectPeople(zohoEdit && zEdit ? projectId : null);
  const saveZohoEdit = async (x: Item) => {
    if (!zEdit) return;
    setZSaving(true); setErr('');
    try {
      const curDue = x.due || '';
      if (zEdit.owner) await zohoCall(x, { action: 'owner', owner: zEdit.owner });
      if (zEdit.due && zEdit.due !== curDue) await zohoCall(x, { action: 'due', due: zEdit.due });
      setZEdit(null);
      ts.refresh();
    } catch (e) { setErr(e instanceof Error ? e.message : 'Couldn’t save.'); ts.refresh(); }
    finally { setZSaving(false); }
  };
  const undoClose = async () => {
    if (!undo) return;
    const u = undo;
    setUndo(null); setErr(''); setClosing(true);
    if (u.zoho) {
      try {
        const res = await fetch('/api/agenda/zoho-task', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ project_id: projectId, task_id: u.zoho.task_id, task: u.zoho.task, action: 'reopen', status_id: u.zoho.status_id }) });
        const b = (await res.json().catch(() => ({}))) as { message?: string };
        if (!res.ok) throw new Error(b.message || 'Couldn’t undo.');
        const tid = u.zoho.task_id;
        setGone((g) => { const n = new Set(g); n.delete(tid); return n; });
        ts.refresh();
      } catch (e) {
        setUndo(u);
        setErr(e instanceof Error ? e.message : 'Couldn’t undo.');
      } finally { setClosing(false); }
      return;
    }
    try {
      const res = await fetch('/api/agenda/sanad-status', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'undo', items: u.items }) });
      const b = (await res.json().catch(() => ({}))) as { message?: string };
      if (!res.ok) throw new Error(b.message || 'Couldn’t undo.');
      setGone((g) => { const n = new Set(g); for (const it of u.items) n.delete(it.id); return n; });
      sn.refresh();
    } catch (e) {
      setUndo(u);
      setErr(e instanceof Error ? e.message : 'Couldn’t undo.');
    } finally { setClosing(false); }
  };
  const toggleStar = (x: Item) => { if (canEdit) void save('star', x.key, x.kind === 'sanad' ? (x.starred ? '0' : '') : (x.starred ? '' : '1'), x.text); };

  const saveNote = async (t: TaskRow) => {
    if (!editNote) return;
    setNoteSaving(true); setNoteErr('');
    try {
      const res = await fetch('/api/task-notes', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ project_id: projectId, task_id: t.id, task: t.task, note: editNote.text.trim() }) });
      if (!res.ok) { const b = await res.json().catch(() => ({})); throw new Error((b as { message?: string }).message || 'Couldn’t save the note.'); }
      tn.refresh();
      setEditNote(null);
    } catch (e) { setNoteErr(e instanceof Error ? e.message : 'Couldn’t save the note.'); }
    finally { setNoteSaving(false); }
  };

  // Drag a Sanad item onto a topic card (or back onto the purple card). On touch: tap the item, then tap a card.
  const dragStart = (e: DragEvent, key: string) => {
    if (!canEdit) { e.preventDefault(); return; }
    e.dataTransfer.setData(DRAG_TYPE, key);
    e.dataTransfer.effectAllowed = 'move';
    setTimeout(() => setDragging(true), 0);
  };
  const dragEnd = () => { setDragging(false); setOver(null); };
  const dropOn = (target: string) => ({
    onDragOver: (e: DragEvent) => { if (e.dataTransfer.types.includes(DRAG_TYPE)) { e.preventDefault(); setOver(target); } },
    onDragLeave: () => setOver((o) => (o === target ? null : o)),
    onDrop: (e: DragEvent) => { const k = e.dataTransfer.getData(DRAG_TYPE); dragEnd(); if (k) { e.preventDefault(); place(k, target === 'sanad' ? '' : target); } },
  });

  const copy = () => {
    const lines = [`${project ? project.name + ' — ' : ''}Weekly agenda (Week ${isoWeek(new Date())})`, ''];
    cards.forEach((c, i) => {
      lines.push(`${i + 1}. ${c.title}${c.key.length + c.rest.length ? '' : ' — nothing this week'}`);
      for (const x of [...c.key, ...c.rest]) lines.push(`   ${isKey(x) ? '* ' : '- '}${x.text}${x.due ? ` (due ${fmtDue(x.due, thisYear)})` : ''}${x.owner ? ' — ' + x.owner : ' — no owner'}${x.zoho && notes.get(x.key) ? ' — Note: ' + notes.get(x.key) : ''}`);
      lines.push('');
    });
    if (waiting.length) { lines.push('Sanad items not yet on a task list:'); for (const x of waiting) lines.push(`   - ${x.text}${x.owner ? ' — ' + x.owner : ''}`); }
    const done = () => { setCopyLabel('Copied'); setTimeout(() => setCopyLabel('Copy agenda'), 1500); };
    try { navigator.clipboard.writeText(lines.join('\n')).then(done, () => setCopyLabel('Copy failed')); } catch { setCopyLabel('Copy failed'); }
  };

  const row = (x: Item, full = false) => {
    const n = x.zoho ? notes.get(x.key) : undefined;
    const editing = editNote && x.zoho && editNote.id === x.key;
    return (
      <div key={x.kind + x.key}>
        <div
          className={'pt-ag2-it' + (isKey(x) ? ' pt-ag2-key' : ' pt-ag2-minor') + (x.kind === 'sanad' && canEdit ? ' pt-ag2-drag' : '') + (picked === x.key ? ' pt-ag2-picked' : '')}
          title={x.tip}
          draggable={x.kind === 'sanad' && canEdit}
          onDragStart={x.kind === 'sanad' ? (e) => dragStart(e, x.key) : undefined}
          onDragEnd={dragEnd}
          onClick={x.kind === 'sanad' && canEdit ? (e) => { e.stopPropagation(); setPicked(picked === x.key ? null : x.key); } : undefined}
        >
          <button type="button" className={'pt-ag2-star' + (x.starred ? ' pt-ag2-on' : '')} disabled={!canEdit} aria-label={x.starred ? 'Remove star' : 'Star for the meeting'} title={canEdit ? (x.starred ? 'Starred: remove star' : 'Star: talk about this first') : 'Starred'} onClick={(e) => { e.stopPropagation(); toggleStar(x); }}>★</button>
          <span className="pt-task-dot" style={{ background: x.kind === 'sanad' ? SANAD_DOT : ZOHO_DOT }} />
          {x.late && <span className="pt-ag2-flag">LATE</span>}
          {x.high && <span className="pt-ag2-flag pt-ag2-hi">HIGH</span>}
          <span className="pt-ag2-tx">{x.text}</span>
          {n && <span className="pt-ag2-note" title={n}>✎</span>}
          {full ? <span className="pt-ag2-due pt-ag2-due-w">{fmtDue(x.due, thisYear)}</span> : null}
          <span className={'pt-ag2-who' + (x.owner ? '' : ' pt-ag2-none')} title={x.ownerFull || undefined}>{(full ? x.ownerFull : x.owner) || 'No owner'}</span>
          {full ? <span className={'pt-ag2-status' + (x.late ? ' pt-ag2-late' : '')}>{x.status || '—'}</span>
            : <span className={'pt-ag2-due' + (x.late ? ' pt-ag2-late' : '')}>{fmtDue(x.due, thisYear)}</span>}
          {x.zoho && canEdit && <button type="button" className="pt-ag2-plus" title="Add or edit a note" aria-label="Note" onClick={(e) => { e.stopPropagation(); setEditNote({ id: x.key, text: n || '' }); setNoteErr(''); }}>+</button>}
          {x.kind === 'sanad' && canEdit && x.sanadId && (
            <span className="pt-ag2-acts">
              <button type="button" className="pt-ag2-act pt-ag2-done" disabled={closing} title="Mark done" aria-label="Mark done" onClick={(e) => { e.stopPropagation(); void closeSanad(x, 'done'); }} draggable={false}>✓</button>
              <button type="button" className="pt-ag2-act pt-ag2-del" disabled={closing} title="Delete" aria-label="Delete" onClick={(e) => { e.stopPropagation(); void closeSanad(x, 'delete'); }} draggable={false}>✕</button>
            </span>
          )}
          {x.zoho && zohoEdit && (
            <span className="pt-ag2-acts">
              <button type="button" className="pt-ag2-act" disabled={closing} title="Change owner or due date (in Zoho)" aria-label="Change owner or due date" onClick={(e) => { e.stopPropagation(); setConfirmDel(null); setZEdit(zEdit?.id === x.key ? null : { id: x.key, owner: '', due: x.due || '' }); }}>✎</button>
              <button type="button" className="pt-ag2-act pt-ag2-done" disabled={closing} title="Close in Zoho" aria-label="Close in Zoho" onClick={(e) => { e.stopPropagation(); void closeZoho(x, 'done'); }}>✓</button>
              <button type="button" className="pt-ag2-act pt-ag2-del" disabled={closing} title="Delete from Zoho" aria-label="Delete from Zoho" onClick={(e) => { e.stopPropagation(); setZEdit(null); setConfirmDel(confirmDel === x.key ? null : x.key); }}>✕</button>
            </span>
          )}
        </div>
        {confirmDel === x.key && x.zoho && (
          <div className="pt-ag2-confirm" role="alertdialog" aria-label="Delete this task from Zoho?">
            <span>Delete this task from Zoho? This can’t be undone.</span>
            <button type="button" className="pt-ag2-danger" disabled={closing} onClick={() => void closeZoho(x, 'delete')}>Delete</button>
            <button type="button" className="pt-sn-chip" onClick={() => setConfirmDel(null)}>Cancel</button>
          </div>
        )}
        {zEdit?.id === x.key && x.zoho && (
          <div className="pt-ag2-zedit">
            <label>Owner
              <select value={zEdit.owner} onChange={(e) => setZEdit({ ...zEdit, owner: e.target.value })} disabled={zSaving}>
                <option value="">{x.ownerFull ? `Keep ${x.ownerFull}` : 'Keep: no owner'}</option>
                {people.status === 'loading' && <option disabled>Loading people…</option>}
                {people.status === 'ok' && people.data.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </label>
            <label>Due
              <input type="date" value={zEdit.due} onChange={(e) => setZEdit({ ...zEdit, due: e.target.value })} disabled={zSaving} />
            </label>
            <button type="button" className="pt-sn-chip pt-sn-chip-go" disabled={zSaving || (!zEdit.owner && (!zEdit.due || zEdit.due === (x.due || '')))} onClick={() => void saveZohoEdit(x)}>{zSaving ? 'Saving…' : 'Save in Zoho'}</button>
            <button type="button" className="pt-sn-chip" onClick={() => setZEdit(null)}>Cancel</button>
            {people.status === 'error' && <span className="pt-note-err">Couldn’t load the project’s people.</span>}
          </div>
        )}
        {editing && x.zoho && (
          <span className="pt-note-edit pt-ag2-edit">
            <textarea value={editNote!.text} onChange={(e) => setEditNote({ id: x.key, text: e.target.value })} rows={2} placeholder="Add a note for this task…" />
            <span className="pt-note-edit-btns">
              <button type="button" disabled={noteSaving} onClick={() => saveNote(x.zoho!)}>{noteSaving ? 'Saving…' : 'Save'}</button>
              <button type="button" onClick={() => { setEditNote(null); setNoteErr(''); }}>Cancel</button>
            </span>
            {noteErr ? <span className="pt-note-err">{noteErr}</span> : null}
          </span>
        )}
      </div>
    );
  };

  const deptPick: Dept = projDept ? primaryDept(projDept) : 'HD';
  const deptColor = (tier1Info(deptPick) || TIER1_DEPTS[0]).color;
  const loading = ts.status === 'loading' || ts.status === 'idle';

  /** One task-list card; slot = the copy in the Run meeting slot. Dec 10 (Aldeeri): only starred
   *  tasks show; every other task folds under one quiet line that opens on click. */
  const renderCard = (c: Card, slot = false, i = -1) => {
          const isWide = slot || wide === c.code;
          const foldKey = (slot ? 'slot:' : '') + c.code;
          const open = more.has(foldKey);
          const all = [...c.key, ...c.rest];
          const starred = all.filter((x) => x.starred);
          const others = all.filter((x) => !x.starred);
          const lateN = others.filter((x) => x.late).length;
          const n = all.length;
          const r = (x: Item) => row(x, isWide);
          const now = running && !slot && i === cur;
          const done = running && !slot && ticked.has(c.code) && !now;
          const toggle = (e: { stopPropagation: () => void }) => { e.stopPropagation(); setMore((s) => { const t = new Set(s); if (t.has(foldKey)) t.delete(foldKey); else t.add(foldKey); return t; }); };
          return (
            <div key={(slot ? 'slot:' : '') + c.code}
              className={'pt-ag2-card' + (isWide ? ' pt-ag2-card-wide' : '') + (n ? '' : ' pt-ag2-empty') + (slot ? ' pt-ag2-cur pt-ag2-slotcard' : '') + (now ? ' pt-ag2-cur pt-ag2-now' : '') + (done ? ' pt-ag2-done' : '') + (ticked.has(c.code) ? ' pt-ag2-ticked' : '') + (over === c.code ? ' pt-ag2-over' : '') + (landed === c.code ? ' pt-ag2-land' : '') + (picked ? ' pt-ag2-target' : '')}
              style={cssVars({ '--hub': deptColor })}
              {...dropOn(c.code)}
              onClick={() => { if (picked) place(picked, c.code); else if (running && !slot && i >= 0 && i !== cur) { const c0 = shownCards[cur]; if (c0) setTicked((t) => new Set(t).add(c0.code)); setCur(i); } }}>
              <div className="pt-ag2-card-h" role="button" tabIndex={0} aria-expanded={isWide}
                title={running && !slot ? 'Click to discuss this task list now' : isWide ? 'Click to shrink back' : 'Click to open full width'}
                onClick={(e) => { if (picked || (running && !slot)) return; e.stopPropagation(); setWide((w) => (w === c.code ? null : c.code)); }}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setWide((w) => (w === c.code ? null : c.code)); } }}>
                {now && <span className="pt-ag2-nowtag">Now</span>}
                {done && <span className="pt-ag2-donetag" aria-label="Discussed">✓</span>}
                <span className="pt-ag2-title">{c.title}</span>
                <span className="pt-sn-meta">{starred.length ? <b className="pt-ag2-starn">★ {starred.length} · </b> : null}{n ? `${n} task${n === 1 ? '' : 's'}` : ''}</span>
                {!running && !slot && <span className="pt-ag2-wide-ico" aria-hidden="true">{isWide ? '⇤' : '⇔'}</span>}
              </div>
              {isWide && n > 0 && !loading && (starred.length > 0 || open) && (
                <div className="pt-ag2-colh" aria-hidden="true"><span>Task</span><span>Date</span><span>Person</span><span>Status</span></div>
              )}
              <div className="pt-ag2-rows">
                {loading ? <div className="pt-sn-none dash-skeleton">Loading…</div>
                  : n === 0 ? <div className="pt-sn-none">Nothing this week</div>
                  : <>
                    {starred.map(r)}
                    {/* Settings → Agenda "Tasks per card": that many unstarred tasks show before the fold (usual 0). */}
                    {!keyOnly && others.length > 0 && (
                      <button type="button" className="pt-ag2-more pt-ag2-fold" aria-expanded={open} onClick={toggle}>
                        {open ? '▾ Hide ' : '▸ '}{others.length} {starred.length ? 'other' : ''} task{others.length === 1 ? '' : 's'}{!open && lateN ? ` · ${lateN} late` : ''}
                      </button>
                    )}
                    {open && !keyOnly && others.map(r)}
                  </>}
              </div>
              {open && c.later.length > 0 && (
                <>
                  <button type="button" className="pt-ag2-later" aria-expanded={later.has(c.code)} onClick={(e) => { e.stopPropagation(); setLater((s) => { const t = new Set(s); if (t.has(c.code)) t.delete(c.code); else t.add(c.code); return t; }); }}>
                    {later.has(c.code) ? 'Hide later' : `Later · ${c.later.length} · next ${fmtDue(c.later[0].due, thisYear)}`}
                  </button>
                  {later.has(c.code) && <div className="pt-ag2-rows pt-ag2-laterrows">{c.later.map(r)}</div>}
                </>
              )}
            </div>
          );
  };

  const tabRow = (
    <div className="pt-tabs pt-ag2-tabs" role="tablist" aria-label="Agenda or meetings">
      <button type="button" role="tab" aria-selected={tab === 'agenda'} className={'pt-tab' + (tab === 'agenda' ? ' pt-tab-on' : '')} onClick={() => setTab('agenda')}>Agenda</button>
      <button type="button" role="tab" aria-selected={tab === 'meetings'} className={'pt-tab' + (tab === 'meetings' ? ' pt-tab-on' : '')} onClick={() => { setTab('meetings'); setRunning(false); }}>Meetings</button>
    </div>
  );
  if (tab === 'meetings' && project) {
    return (
      <section className="pt-card pt-ag2" id="project-agenda">
        {tabRow}
        <SanadView project={project as ProjectRow} />
      </section>
    );
  }

  return (
    <section className={'pt-card pt-ag2' + (running ? ' pt-ag2-running' : '') + (dragging ? ' pt-ag2-dragging' : '')} id="project-agenda">
      {tabRow}
      <div className={'pt-ag2-bar' + (embedded ? '' : ' pt-ag2-bar-top')}>
        <span className="pt-ag2-h">Week {isoWeek(now)} agenda</span>
        <span className="pt-ag2-cnt">{thisWeekN}</span>
        <span className="pt-sn-meta">{project ? project.name : ''}{starN ? ` · ★ ${starN} starred` : ''}</span>
        <span className="pt-sn-spacer" style={{ flex: 1 }} />
        <button type="button" className="pt-print-btn" aria-pressed={mineOnly} onClick={() => setMineOnly((v) => !v)} title="Show only your own tasks">My items only</button>
        <button type="button" className="pt-print-btn" aria-pressed={keyOnly} onClick={() => setKeyOnly((v) => !v)} title="Show only starred tasks">Starred only</button>
        {hasPhaseView && onByPhase && <button type="button" className="pt-print-btn" onClick={onByPhase}>By phase</button>}
        <button type="button" className="pt-print-btn" onClick={copy}>{copyLabel}</button>
        {!running && <button type="button" className="pt-print-btn pt-ag2-go" onClick={() => { setRunning(true); setCur(0); setTicked(new Set()); setMineOnly(false); }}>Run meeting</button>}
      </div>
      <p className="pt-ag2-legend">
        <span className="pt-ag2-starn">★</span> Star the tasks to talk about; everything else stays folded in its card. <span className="pt-task-dot" style={{ background: SANAD_DOT }} />Sanad <span className="pt-task-dot" style={{ background: ZOHO_DOT }} />Zoho
      </p>
      {running && (
        <div className="pt-ag2-runbar">
          <span><b>Task list {Math.min(cur, shownCards.length - 1) + 1} of {shownCards.length}</b>{shownCards[cur] ? `: ${shownCards[cur].title}` : ''}</span>
          <button type="button" className="pt-print-btn" onClick={() => setCur((c) => Math.max(0, c - 1))} disabled={cur === 0}>Previous</button>
          <button type="button" className="pt-print-btn pt-ag2-go" disabled={cur >= shownCards.length - 1} onClick={() => { const c0 = shownCards[cur]; if (c0) setTicked((s) => new Set(s).add(c0.code)); setCur((c) => Math.min(shownCards.length - 1, c + 1)); }}>Next task list</button>
          <button type="button" className="pt-print-btn" onClick={() => setRunning(false)}>End meeting</button>
        </div>
      )}
      {err && <p className="pt-note-err" role="alert">{err}</p>}
      {undo && (
        <div className="pt-ag2-undo" role="status">
          <span>{undo.label}</span>
          {(undo.items.length > 0 || !!undo.zoho) && <button type="button" className="pt-sn-chip" disabled={closing} onClick={() => void undoClose()}>Undo</button>}
          <button type="button" className="pt-ag2-act" aria-label="Close" onClick={() => setUndo(null)}>×</button>
        </div>
      )}
      {ts.status === 'error' && (
        <div className="pt-empty">
          Couldn’t load this project’s Zoho tasks{ts.message ? ` (${ts.message})` : ''}.{' '}
          <button type="button" className="pt-sn-chip" onClick={() => ts.refresh()}>Try again</button>
        </div>
      )}

      {showForum && projectId && <AgendaForum key={projectId} projectId={projectId} canEdit={canEdit} />}

      {(waiting.length > 0 || dragging || !!picked || sn.status === 'error') && <div className={'pt-ag2-sanad' + (over === 'sanad' ? ' pt-ag2-over' : '') + (landed === 'sanad' ? ' pt-ag2-land' : '')}
        {...dropOn('sanad')} onClick={() => { if (picked) place(picked, ''); }}>
        <div className="pt-ag2-sanad-h">
          <span>Sanad items</span><span className="pt-ag2-cnt pt-ag2-cnt-s">{waiting.length}</span>
          <span className="pt-sn-meta">
            {sn.status === 'error' ? 'Couldn’t load Sanad.' : sn.status !== 'ok' ? 'Loading…' : waiting.length ? (canEdit ? 'from meetings and Chat · drag each onto a task list (or tap it, then tap a card)' : 'from meetings and Chat, not yet on a task list') : sanad.length ? 'all on a task list · drag one back here to take it off' : 'no open Sanad items for this project'}
          </span>
        </div>
        {waiting.length > 0 && <div className="pt-ag2-sitems">{waiting.map((x) => row(x))}</div>}
      </div>}

      {running && (
        <div className="pt-ag2-slot" aria-live="polite">
          <div className="pt-ag2-slot-h">Now discussing</div>
          {shownCards[cur] ? renderCard(shownCards[cur], true) : <div className="pt-sn-none">No task lists with tasks.</div>}
        </div>
      )}
      <div className="pt-ag2-board">
        {shownCards.map((c, i) => renderCard(c, false, i))}
        {!loading && shownCards.length === 0 && <div className="pt-sn-none">{keyOnly ? 'No starred tasks in this project.' : 'No task lists with tasks in this project.'}</div>}
      </div>
      <p className="pt-sn-meta" style={{ marginTop: 10 }}>
        This week = overdue, due by {fmtDue(horizon, thisYear)}, in progress, or undated. Team template tasks (HD-01, HD-02) and closed tasks are hidden.
        {ts.truncated ? ' Showing the first 200 open tasks; this project has more.' : ''}
      </p>
    </section>
  );
}
