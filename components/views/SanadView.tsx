'use client';

import { useMemo, useState, type DragEvent } from 'react';
import useSWR from 'swr';
import { SANAD_DOT } from '@/lib/rules';
import type { SanadMeeting, SanadPending, SanadPendingItem, SanadProject } from '@/lib/types';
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
    try {
      const body = await post({ ids, action, project: project?.key });
      setGone((g) => new Set([...g, ...ids]));
      const n = body.done ?? ids.length;
      setMsg({ text: action === 'approve' ? `${n} task${n === 1 ? '' : 's'} sent to ${project!.name} (${project!.hub}).` : `${n} task${n === 1 ? '' : 's'} moved to the bin.` });
      if (action === 'drop') setUndo(ids);
      void mutate();
    } catch (e) {
      setMsg({ text: e instanceof Error ? e.message : 'Could not save to Sanad.', bad: true });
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
    } finally {
      setBusy(false);
    }
  };

  const binDrop = {
    onDragOver: (e: DragEvent) => { if (e.dataTransfer.types.includes(DRAG_TYPE)) { e.preventDefault(); setOver('bin'); } },
    onDragLeave: () => setOver((o) => (o === 'bin' ? null : o)),
    onDrop: (e: DragEvent) => {
      e.preventDefault();
      setOver(null);
      let ids: string[] = [];
      try { ids = JSON.parse(e.dataTransfer.getData(DRAG_TYPE) || '[]'); } catch { ids = []; }
      void decide(ids, 'drop');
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
    onDragOver: (e: DragEvent) => { if (e.dataTransfer.types.includes(DRAG_TYPE)) { e.preventDefault(); setOver(p.key); } },
    onDragLeave: () => setOver((o) => (o === p.key ? null : o)),
    onDrop: (e: DragEvent) => {
      e.preventDefault();
      setOver(null);
      let ids: string[] = [];
      try { ids = JSON.parse(e.dataTransfer.getData(DRAG_TYPE) || '[]'); } catch { ids = []; }
      void decide(ids, 'approve', p);
    },
  });

  const pick = (ids: string[]) => (
    <select
      className="dash-input pt-sn-pick"
      value=""
      disabled={busy}
      aria-label="Send to project"
      onChange={(e) => { const p = projects.find((x) => x.key === e.target.value); if (p) void decide(ids, 'approve', p); }}
    >
      <option value="">Send to…</option>
      {hubs.map(([hub, list]) => (
        <optgroup key={hub} label={hub}>
          {list.map((p) => <option key={p.key} value={p.key}>{p.name}</option>)}
        </optgroup>
      ))}
    </select>
  );

  const why = data?.calendarReason || '';
  const calFix = /SCOPE_INSUFFICIENT|insufficientPermissions|PERMISSION_DENIED/i.test(why)
    ? 'Google didn’t give the dashboard calendar permission at sign-in. Sign out, sign in again, and on Google’s permission screen tick the box to see your calendars.'
    : /SERVICE_DISABLED|accessNotConfigured/i.test(why)
      ? 'The Google Calendar API is switched off for the dashboard’s Google Cloud project, so an admin has to turn it on.'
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
        Drag a meeting, one project group inside it, or a single task onto a project to send those tasks to Sanad, or onto the Bin to drop them. Open a meeting to fix a task’s wording, owner or due date first (✎). Only meetings on your calendar show here.
      </p>
      {msg && (
        <p className={'pt-sn-msg' + (msg.bad ? ' pt-bad' : '')} role="status">
          {msg.text}
          {undo && !msg.bad && <> <button type="button" className="pt-sn-link" disabled={busy} onClick={() => void restore()}>Undo</button></>}
        </p>
      )}
      {error && <p className="pt-empty">{error instanceof Error ? error.message : 'Could not load the Sanad view.'}</p>}
      {isLoading && <p className="pt-empty">Loading meeting notes…</p>}

      {data && (
        <>
          <h3 className="pt-sn-h">Projects</h3>
          {hubs.length === 0 && <p className="pt-empty">No projects found on Sanad’s Projects tabs.</p>}
          {hubs.map(([hub, list]) => (
            <div key={hub} className="pt-sn-hub">
              <div className="pt-sn-hub-name">{hub}</div>
              <div className="pt-sn-row">
                {list.map((p) => (
                  <div key={p.key} className={'pt-sn-proj' + (over === p.key ? ' pt-sn-over' : '')} title={`${p.name} (${p.hub}): drop tasks here`} {...dropOn(p)}>
                    {p.name}
                  </div>
                ))}
              </div>
            </div>
          ))}

          <h3 className="pt-sn-h">Meeting notes waiting {meetings.length > 0 && <span className="pt-sn-count">{meetings.length}</span>}</h3>
          {calNote && <p className="pt-empty">{calNote}</p>}
          {!calNote && meetings.length === 0 && <p className="pt-empty">No meeting notes waiting for you.</p>}
          <div className="pt-sn-row">
            <div className={'pt-sn-bin' + (over === 'bin' ? ' pt-sn-over-bin' : '')} title="Bin: drop a meeting, group or task here to drop it (you can undo)" {...binDrop}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14M10 10v7M14 10v7" /></svg>
              <span>Bin</span>
            </div>
            {meetings.map((m) => (
              <button
                key={m.key}
                type="button"
                draggable={!busy}
                onDragStart={dragStart(m.items.map((i) => i.id))}
                className={'pt-sn-meet' + (open === m.key ? ' pt-sn-meet-on' : '')}
                aria-expanded={open === m.key}
                onClick={() => setOpen((o) => (o === m.key ? null : m.key))}
                title={`${m.title}: click to open, drag onto a project to send all ${m.items.length} tasks`}
              >
                <span className="pt-sn-meet-title">{m.title}</span>
                <span className="pt-sn-meet-meta">{fmtDay(m.date)} · {m.items.length} task{m.items.length === 1 ? '' : 's'}</span>
              </button>
            ))}
          </div>

          {openMeeting && (
            <div className="pt-sn-open">
              <div className="pt-sn-open-head">
                <strong>{openMeeting.title}</strong>
                <span className="pt-sub" style={{ margin: 0 }}>{fmtDay(openMeeting.date)}</span>
                {openMeeting.link && <a href={openMeeting.link} target="_blank" rel="noreferrer">Open notes</a>}
                <span className="pt-sn-spacer" />
                {pick(openMeeting.items.map((i) => i.id))}
                <button type="button" className="pt-print-btn" disabled={busy} onClick={() => void decide(openMeeting.items.map((i) => i.id), 'drop')}>Bin all</button>
              </div>
              {groupsOf(openMeeting, projects).map((g) => (
                <div key={g.key || 'none'} className="pt-sn-group" draggable={!busy} onDragStart={dragStart(g.items.map((i) => i.id))}>
                  <div className="pt-sn-group-head">
                    <span className="pt-sn-grip" aria-hidden="true">⠿</span>
                    <strong>{g.label}</strong>
                    <span className="pt-sub" style={{ margin: 0 }}>{g.items.length} task{g.items.length === 1 ? '' : 's'}</span>
                    <span className="pt-sn-spacer" />
                    {g.key && (
                      <button type="button" className="pt-print-btn" disabled={busy}
                        onClick={() => { const p = projects.find((x) => x.key === g.key); if (p) void decide(g.items.map((i) => i.id), 'approve', p); }}>
                        Send to {g.label}
                      </button>
                    )}
                    {pick(g.items.map((i) => i.id))}
                  </div>
                  {g.items.map((it) => (
                    editing && editing.id === it.id ? (
                      <div key={it.id} className="pt-sn-task pt-sn-edit">
                        <textarea className="dash-input pt-sn-edit-task" rows={2} value={editing.task} aria-label="Task"
                          onChange={(e) => setEditing({ ...editing, task: e.target.value })} />
                        <select className="dash-input" value={editing.owner} aria-label="Owner" onChange={(e) => setEditing({ ...editing, owner: e.target.value })}>
                          <option value="">No owner</option>
                          {peopleFor(it.hub, it.owner).map((n) => <option key={n} value={n}>{n}</option>)}
                        </select>
                        <input type="date" className="dash-input" value={editing.due} aria-label="Due date" onChange={(e) => setEditing({ ...editing, due: e.target.value })} />
                        <button type="button" className="pt-print-btn" disabled={busy} onClick={() => void saveEdit()}>Save</button>
                        <button type="button" className="pt-print-btn" disabled={busy} onClick={() => setEditing(null)}>Cancel</button>
                      </div>
                    ) : (
                      <div key={it.id} className="pt-sn-task" draggable={!busy} onDragStart={dragStart([it.id])}>
                        <span className="pt-task-dot" style={{ background: SANAD_DOT }} />
                        <span className="pt-sn-task-text">{it.task}</span>
                        <span className="pt-sn-task-meta">{it.owner || 'No owner'}{it.due ? ` · due ${fmtDay(it.due)}` : ''}</span>
                        <button type="button" className="pt-sn-x" disabled={busy} title="Edit task, owner and due date" aria-label={`Edit ${it.task}`}
                          onClick={() => setEditing({ id: it.id, task: it.task, owner: it.owner, due: it.due || '' })}>✎</button>
                        <button type="button" className="pt-sn-x" disabled={busy} title="Move to the bin" aria-label={`Drop ${it.task}`} onClick={() => void decide([it.id], 'drop')}>×</button>
                      </div>
                    )
                  ))}
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </section>
  );
}
