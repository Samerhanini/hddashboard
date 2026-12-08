'use client';

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import useSWR from 'swr';
import { SANAD_DOT, sanadHubCode } from '@/lib/rules';
import type { SanadMeeting, SanadPending, SanadPendingItem, SanadProject, SanadSentItem } from '@/lib/types';
import { useDashboard } from '../DashboardContext';

// Sanad view (Tier 3, Dec 8, 2026): meeting next steps are approved here
// instead of in Sanad's Chat card. Project squares on top (from each Sanad
// hub's Projects tab); below, one square per meeting waiting in Sanad's Inbox
// tabs, only meetings on your own calendar. Click a meeting to open it; drag
// the whole meeting, one project group inside it, or a single task onto a
// project square to send those tasks to Sanad (the hub's Tasks tab), or onto
// the Bin to drop them (with Undo). A pencil on each task edits its
// description, owner and due date in the Inbox row before approval. Each
// group also has a "Send to…" picker for touch screens.

const DRAG_TYPE = 'application/x-sanad-items';
/** Tasks already sent to a project (rows on a hub's Tasks tab). */
const SENT_TYPE = 'application/x-sanad-sent';

async function fetchPending(url: string): Promise<SanadPending> {
  const res = await fetch(url);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((body as { error?: string }).error || 'Could not load the Sanad view.');
  return body as SanadPending;
}

const fmtDay = (iso: string | null) => {
  if (!iso) return '';
  const [y, m, d] = iso.split('-').map(Number);
  return new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(y, m - 1, d)));
};

const fmtShort = (iso: string | null) => {
  if (!iso) return '';
  const [y, m, d] = iso.split('-').map(Number);
  return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(y, m - 1, d))).toUpperCase();
};

/** Hub code in the dashboard's Settings naming (Sanad's PM hub shows as SK, JT as HD+BS). */
const hubCode = (hub: string) => sanadHubCode(hub);
const HUB_COLORS: Record<string, string> = {
  HD: 'var(--dept-hd)', 'HD+BS': '#5b5fb0', BS: 'var(--dept-bs)', UC: 'var(--dept-uc)',
  AI: '#7b4fd6', MK: '#a44a8f', AC: '#0f766e', SK: 'var(--dept-bs)',
};
const hubColor = (code: string) => HUB_COLORS[code] || 'var(--dept-none)';

/** Short label for a 48px project square: the building number (744 / Broad) or initials (RM / Rust). */
function shortCode(name: string): { code: string; sub: string } {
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

export default function SanadView() {
  const { canEdit } = useDashboard();
  const { data, error, isLoading, mutate } = useSWR<SanadPending>('/api/sanad/pending', fetchPending, { revalidateOnFocus: false });
  const [open, setOpen] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const [gone, setGone] = useState<Set<string>>(() => new Set());
  const [undo, setUndo] = useState<string[] | null>(null);
  const [undoSent, setUndoSent] = useState<{ prefix: string; values: unknown[] }[] | null>(null);
  /** Filter: the clicked project square, or the clicked department (hub) tag for its no-project tasks. */
  const [sel, setSel] = useState<string | null>(null);
  const [selHub, setSelHub] = useState<string | null>(null);
  const [mineOnly, setMineOnly] = useState(false);
  const pickProject = (key: string) => { setSelHub(null); setSel((x) => (x === key ? null : key)); };
  const pickHub = (hub: string) => { setSel(null); setSelHub((x) => (x === hub ? null : hub)); };
  const [editing, setEditing] = useState<{ id: string; task: string; owner: string; due: string } | null>(null);

  const projects = useMemo(() => data?.projects || [], [data]);
  const hubs = useMemo(() => {
    const m = new Map<string, SanadProject[]>();
    for (const p of projects) {
      if (!m.has(p.hub)) m.set(p.hub, []);
      m.get(p.hub)!.push(p);
    }
    return [...m.entries()];
  }, [projects]);
  const meetings = useMemo(
    () => (data?.meetings || []).map((m) => ({ ...m, items: m.items.filter((i) => !gone.has(i.id)) })).filter((m) => m.items.length > 0),
    [data, gone],
  );
  const openMeeting = meetings.find((m) => m.key === open) || null;

  // The "network": while a meeting is hovered, dragged or open, wires run from
  // it to the project squares its tasks are headed for (Sanad's project guess),
  // each square shows how many, and the other squares fade back.
  const [hover, setHover] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const activeMeeting = meetings.find((m) => m.key === (hover || open)) || null;
  const targets = useMemo(() => {
    const t = new Map<string, number>();
    for (const it of activeMeeting?.items || []) if (it.project) t.set(it.project, (t.get(it.project) || 0) + 1);
    return t;
  }, [activeMeeting]);
  const unsorted = activeMeeting ? activeMeeting.items.filter((i) => !i.project || !projects.some((p) => p.key === i.project)).length : 0;
  const boardRef = useRef<HTMLDivElement | null>(null);
  const projRefs = useRef(new Map<string, HTMLElement>());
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
    const from = activeMeeting ? meetRefs.current.get(activeMeeting.key) : null;
    if (!board || !from || !targets.size) { setWires([]); return; }
    const b = board.getBoundingClientRect();
    const f = from.getBoundingClientRect();
    const x1 = f.left + f.width / 2 - b.left;
    const y1 = f.top - b.top;
    const out: { d: string; color: string; width: number }[] = [];
    for (const [key, n] of targets) {
      const el = projRefs.current.get(key);
      const p = projects.find((x) => x.key === key);
      if (!el || !p) continue;
      const r = el.getBoundingClientRect();
      const x2 = r.left + r.width / 2 - b.left;
      const y2 = r.bottom - b.top;
      const dy = Math.max(30, (y1 - y2) / 2);
      out.push({ d: `M${x1},${y1} C${x1},${y1 - dy} ${x2},${y2 + dy} ${x2},${y2}`, color: hubColor(hubCode(p.hub)), width: Math.min(6, 1.5 + n * 0.75) });
    }
    setWires(out);
  }, [activeMeeting, targets, projects, tick, open]);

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
      setMsg({ text: action === 'approve' ? `${n} task${n === 1 ? '' : 's'} sent to ${project!.name} (${hubCode(project!.hub)}).` : `${n} task${n === 1 ? '' : 's'} moved to the bin.` });
      if (action === 'drop') setUndo(ids);
      void mutate();
    } catch (e) {
      setMsg({ text: e instanceof Error ? e.message : 'Could not save to Sanad.', bad: true });
      void mutate(); // drop anything someone else already handled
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
      void (d.sent ? moveSent(d.ids, null) : decide(d.ids, 'drop'));
    },
  };
  const peopleFor = (hub: string, current: string) => {
    const list = (data?.people || []).filter((p) => p.hub === hub).map((p) => p.name);
    const all = list.length ? list : [...new Set((data?.people || []).map((p) => p.name))];
    return current && !all.some((n) => n.toLowerCase() === current.toLowerCase()) ? [current, ...all] : all;
  };

  const dragStart = (ids: string[]) => (e: DragEvent) => {
    e.stopPropagation();
    e.dataTransfer.setData(DRAG_TYPE, JSON.stringify(ids));
    e.dataTransfer.effectAllowed = 'move';
  };
  const dropOn = (p: SanadProject) => ({
    onDragOver: (e: DragEvent) => { if (canDrop(e)) { e.preventDefault(); setOver(p.key); } },
    onDragLeave: () => setOver((o) => (o === p.key ? null : o)),
    onDrop: (e: DragEvent) => {
      e.preventDefault();
      setOver(null);
      const d = dragged(e);
      void (d.sent ? moveSent(d.ids, p) : decide(d.ids, 'approve', p));
    },
  });
  const dragSent = (ids: string[]) => (e: DragEvent) => {
    e.stopPropagation();
    e.dataTransfer.setData(SENT_TYPE, JSON.stringify(ids));
    e.dataTransfer.effectAllowed = 'move';
  };

  const pick = (ids: string[], sent = false, label = 'Send to…') => (
    <select
      className="pt-sn-pick"
      value=""
      disabled={busy}
      aria-label={sent ? 'Move to project' : 'Send to project'}
      onChange={(e) => { const p = projects.find((x) => x.key === e.target.value); if (p) void (sent ? moveSent(ids, p) : decide(ids, 'approve', p)); }}
    >
      <option value="">{label}</option>
      {hubs.map(([hub, list]) => (
        <optgroup key={hub} label={`${hubCode(hub)} · ${hub}`}>
          {list.map((p) => <option key={p.key} value={p.key}>{p.name}</option>)}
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
      <div key={it.id} className="pt-sn-task" draggable={!busy} onDragStart={dragStart([it.id])} title={it.task}>
        <span className="pt-task-dot" style={{ background: SANAD_DOT }} />
        <span className="pt-sn-task-text">{it.task}</span>
        <span className="pt-sn-task-meta">{it.owner || 'No owner'}{it.due ? ` · ${fmtShort(it.due)}` : ''}</span>
        <button type="button" className="pt-sn-x" disabled={busy} title="Edit task, owner and due date" aria-label={`Edit ${it.task}`}
          onClick={() => setEditing({ id: it.id, task: it.task, owner: it.owner, due: it.due || '' })}>✎</button>
        <button type="button" className="pt-sn-x" disabled={busy} title="Move to the bin" aria-label={`Drop ${it.task}`} onClick={() => void decide([it.id], 'drop')}>×</button>
      </div>
    );

  const selProject = projects.find((p) => p.key === sel) || null;
  const myNames = useMemo(() => new Set((data?.myNames || []).map((n) => n.trim().toLowerCase())), [data]);
  const isMine = (owner: string) => myNames.has(owner.trim().toLowerCase());
  const inScope = (x: { hub: string; project: string; owner: string }) =>
    (selProject ? x.project === selProject.key : selHub ? x.hub === selHub && !x.project : true) && (!mineOnly || isMine(x.owner));
  const scopeLabel = selProject ? `${selProject.name} · ${hubCode(selProject.hub)}` : selHub ? `${hubCode(selHub)} · no project` : 'All projects';
  /** Current tasks (open rows on Sanad's Tasks tabs) in scope, one card per person, soonest due first. */
  const people = useMemo(() => {
    const by = new Map<string, SanadSentItem[]>();
    for (const x of data?.sent || []) {
      if (!inScope(x)) continue;
      const k = x.owner || 'No owner';
      if (!by.has(k)) by.set(k, []);
      by.get(k)!.push(x);
    }
    const due = (x: SanadSentItem) => x.due || '9999-99-99';
    return [...by.entries()]
      .map(([name, items]) => ({ name, items: items.sort((a, b) => due(a).localeCompare(due(b)) || a.task.localeCompare(b.task)) }))
      .sort((a, b) => Number(isMine(b.name)) - Number(isMine(a.name)) || due(a.items[0]).localeCompare(due(b.items[0])) || a.name.localeCompare(b.name));
  }, [data, sel, selHub, mineOnly, myNames]);
  const currentCount = people.reduce((n, p) => n + p.items.length, 0);
  const shownMeetings = meetings.filter((m) => m.items.some((i) => inScope(i)));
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

  return (
    <section className="pt-card pt-sn">
      <div className="pt-overview-head">
        <h2 className="pt-h2">Sanad</h2>
      </div>
      <p className="pt-sub">
        Drag a meeting onto a project to send its tasks to Sanad, or onto the bin to drop them. Click a meeting to split it by project or fix a task first (✎); click a project (or a department tag, for its tasks with no project) to filter Current tasks and Waiting. Only meetings you were in show here.
      </p>
      {msg && (
        <p className={'pt-sn-msg' + (msg.bad ? ' pt-bad' : '')} role="status">
          {msg.text}
          {undo && !msg.bad && <> <button type="button" className="pt-sn-link" disabled={busy} onClick={() => void restore()}>Undo</button></>}
          {undoSent && !msg.bad && <> <button type="button" className="pt-sn-link" disabled={busy} onClick={() => void restoreSent()}>Undo</button></>}
        </p>
      )}
      {error && <p className="pt-empty">{error instanceof Error ? error.message : 'Could not load the Sanad view.'}</p>}
      {isLoading && <p className="pt-empty">Loading meeting notes…</p>}

      {data && (
        <>
          <div className="pt-sn-board" ref={boardRef}>
            <svg className="pt-sn-wires" aria-hidden="true">
              {wires.map((w, i) => (
                <path key={i} d={w.d} stroke={w.color} strokeWidth={w.width} fill="none" strokeLinecap="round" />
              ))}
            </svg>
            <div className="pt-sn-status" aria-live="polite">
              {status || (activeMeeting
                ? `${activeMeeting.title}: ${activeMeeting.items.length} task${activeMeeting.items.length === 1 ? '' : 's'}${unsorted ? `, ${unsorted} with no project yet` : ''}`
                : 'Point at a meeting to see where its tasks go. Click a project, or a department for its tasks with no project.')}
            </div>
            {hubs.length === 0 && <p className="pt-empty">No projects found on Sanad’s Projects tabs.</p>}
            <div className="pt-sn-hubs">
              {hubs.map(([hub, list]) => {
                const code = hubCode(hub);
                return (
                  <div key={hub} className="pt-sn-hub" style={{ ['--hub' as string]: hubColor(code) }}>
                    <button
                      type="button"
                      className={'pt-sn-hub-tag' + (code.length > 3 ? ' pt-sn-hub-tag-long' : '') + (selHub === hub ? ' pt-sn-hub-tag-on' : '')}
                      title={`${hub}: click to see its tasks with no project`}
                      aria-pressed={selHub === hub}
                      onClick={() => pickHub(hub)}
                      onMouseEnter={() => setStatus(`${hub} (${code}): click to see its tasks with no project`)}
                      onMouseLeave={() => setStatus(null)}
                    >
                      {code}
                    </button>
                    {list.map((p) => {
                      const sc = shortCode(p.name);
                      const n = targets.get(p.key) || 0;
                      return (
                        <div
                          key={p.key}
                          ref={(el) => { if (el) projRefs.current.set(p.key, el); else projRefs.current.delete(p.key); }}
                          className={'pt-sn-proj' + (over === p.key ? ' pt-sn-over' : '') + (n ? ' pt-sn-hit' : '') + (sel === p.key ? ' pt-sn-sel' : '')}
                          role="button"
                          tabIndex={0}
                          aria-pressed={sel === p.key}
                          onClick={() => pickProject(p.key)}
                          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pickProject(p.key); } }}
                          title={`${p.name} · ${hubCode(p.hub)} ${p.hub}`}
                          onMouseEnter={() => setStatus(`${p.name} · ${hubCode(p.hub)}`)}
                          onMouseLeave={() => setStatus(null)}
                          {...dropOn(p)}
                        >
                          <span className="pt-sn-proj-code">{sc.code}</span>
                          {sc.sub && <span className="pt-sn-proj-sub">{sc.sub}</span>}
                          {n > 0 && <span className="pt-sn-badge">{n}</span>}
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </div>

            <div className="pt-sn-current">
              <div className="pt-sn-inbox-head">
                Current tasks <span className="pt-sn-count">{currentCount}</span>
                <span className="pt-sn-meta" style={{ textTransform: 'none', letterSpacing: 0 }}>{scopeLabel}</span>
                <span className="pt-sn-spacer" />
                <button type="button" className={'pt-sn-chip' + (mineOnly ? ' pt-sn-chip-go' : '')} aria-pressed={mineOnly} onClick={() => setMineOnly((v) => !v)}>
                  {mineOnly ? '✓ ' : ''}My tasks only
                </button>
                {(selProject || selHub) && <button type="button" className="pt-sn-chip" onClick={() => { setSel(null); setSelHub(null); }}>Show all</button>}
              </div>
              {currentCount === 0 && <p className="pt-sn-none">{mineOnly ? 'No open tasks of yours here.' : 'No open tasks here.'}</p>}
              <div className="pt-sn-people">
                {people.map((pp) => (
                  <div key={pp.name} className={'pt-sn-person' + (isMine(pp.name) ? ' pt-sn-person-me' : '')}>
                    <div className="pt-sn-person-head" draggable={!busy} onDragStart={dragSent(pp.items.map((i) => i.id))} title="Drag to move all of this person’s tasks here">
                      <strong>{pp.name}</strong>
                      <span className="pt-sn-n">{pp.items.length}</span>
                    </div>
                    <div className="pt-sn-person-list">
                      {pp.items.map((it) => (
                        <div key={it.id} className="pt-sn-ptask" draggable={!busy} onDragStart={dragSent([it.id])} title={`${it.task}\n${it.source}${it.projectName ? ` · ${it.projectName}` : ''} · ${it.status}`}>
                          {!selProject && <span className="pt-sn-ptag" style={{ ['--hub' as string]: hubColor(hubCode(it.hub)) }}>{projName(it.project, it.projectName) || hubCode(it.hub)}</span>}
                          <span className="pt-sn-task-text">{it.task}</span>
                          <span className={'pt-sn-pdue' + (it.due && it.due < todayIso ? ' pt-sn-late' : '')}>{it.due ? fmtShort(it.due) : '—'}</span>
                          <button type="button" className="pt-sn-x" disabled={busy} title="Take off Sanad’s list" aria-label={`Remove ${it.task}`} onClick={() => void moveSent([it.id], null)}>×</button>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="pt-sn-inbox">
              <div className="pt-sn-inbox-head">
                Waiting {shownMeetings.length > 0 && <span className="pt-sn-count">{shownMeetings.length}</span>}
                {(selProject || selHub || mineOnly) && <span className="pt-sn-meta" style={{ textTransform: 'none', letterSpacing: 0 }}>{scopeLabel}{mineOnly ? ' · mine' : ''}</span>}
              </div>
              {calNote && <p className="pt-empty">{calNote}</p>}
              {!calNote && meetings.length === 0 && <p className="pt-empty">No meeting notes waiting for you.</p>}
              <div className="pt-sn-row">
                <div className={'pt-sn-bin' + (over === 'bin' ? ' pt-sn-over-bin' : '')} title="Bin: drop a meeting, group or task here to drop it (you can undo)" {...binDrop}>
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14M10 10v7M14 10v7" /></svg>
                </div>
                {shownMeetings.map((m) => (
                  <button
                    key={m.key}
                    ref={(el) => { if (el) meetRefs.current.set(m.key, el); else meetRefs.current.delete(m.key); }}
                    type="button"
                    draggable={!busy}
                    onDragStart={(e) => { setHover(m.key); dragStart(m.items.map((i) => i.id))(e); }}
                    onDragEnd={() => setHover(null)}
                    onMouseEnter={() => setHover(m.key)}
                    onMouseLeave={() => setHover((h) => (h === m.key ? null : h))}
                    className={'pt-sn-meet' + (open === m.key ? ' pt-sn-meet-on' : '')}
                    aria-expanded={open === m.key}
                    onClick={() => setOpen((o) => (o === m.key ? null : m.key))}
                    title={`${m.title}: click to open, drag onto a project to send all ${m.items.length} tasks`}
                  >
                    <span className="pt-sn-meet-date">{fmtShort(m.date)}</span>
                    <span className="pt-sn-meet-title">{m.title}</span>
                    <span className="pt-sn-badge pt-sn-badge-meet">{m.items.length}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>

          {openMeeting && (
            <div className="pt-sn-open">
              <div className="pt-sn-open-head">
                <strong>{openMeeting.title}</strong>
                <span className="pt-sn-meta">{fmtDay(openMeeting.date)}</span>
                {openMeeting.link && <a className="pt-sn-meta" href={openMeeting.link} target="_blank" rel="noreferrer">Open notes</a>}
                <span className="pt-sn-spacer" />
                {pick(openMeeting.items.map((i) => i.id), false, 'Send all to…')}
                <button type="button" className="pt-sn-chip" disabled={busy} onClick={() => void decide(openMeeting.items.map((i) => i.id), 'drop')}>Bin all</button>
              </div>
              {groupsOf(openMeeting, projects).map((g) => (
                <div key={g.key || 'none'} className="pt-sn-group" draggable={!busy} onDragStart={dragStart(g.items.map((i) => i.id))}>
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
                  {g.items.map(pendingRow)}
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </section>
  );
}
