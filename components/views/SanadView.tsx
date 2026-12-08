'use client';

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import useSWR from 'swr';
import { SANAD_DOT, sanadHubCode } from '@/lib/rules';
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
        <optgroup key={hub} label={`${hubCode(hub)} · ${hub}`}>
          {list.map((p) => <option key={p.key} value={p.key}>{p.name}</option>)}
        </optgroup>
      ))}
    </select>
  );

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
        Drag a meeting onto a project to send its tasks to Sanad, or onto the bin to drop them. Click a meeting to split it by project or fix a task first (✎). Only meetings you were in show here.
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
          <div className="pt-sn-board" ref={boardRef}>
            <svg className="pt-sn-wires" aria-hidden="true">
              {wires.map((w, i) => (
                <path key={i} d={w.d} stroke={w.color} strokeWidth={w.width} fill="none" strokeLinecap="round" />
              ))}
            </svg>
            <div className="pt-sn-status" aria-live="polite">
              {status || (activeMeeting
                ? `${activeMeeting.title}: ${activeMeeting.items.length} task${activeMeeting.items.length === 1 ? '' : 's'}${unsorted ? `, ${unsorted} with no project yet` : ''}`
                : 'Point at a meeting to see where its tasks go.')}
            </div>
            {hubs.length === 0 && <p className="pt-empty">No projects found on Sanad’s Projects tabs.</p>}
            <div className="pt-sn-hubs">
              {hubs.map(([hub, list]) => {
                const code = hubCode(hub);
                return (
                  <div key={hub} className="pt-sn-hub" style={{ ['--hub' as string]: hubColor(code) }}>
                    <div className={'pt-sn-hub-tag' + (code.length > 3 ? ' pt-sn-hub-tag-long' : '')} title={hub}>{code}</div>
                    {list.map((p) => {
                      const sc = shortCode(p.name);
                      const n = targets.get(p.key) || 0;
                      return (
                        <div
                          key={p.key}
                          ref={(el) => { if (el) projRefs.current.set(p.key, el); else projRefs.current.delete(p.key); }}
                          className={'pt-sn-proj' + (over === p.key ? ' pt-sn-over' : '') + (activeMeeting ? (n ? ' pt-sn-hit' : ' pt-sn-dim') : '')}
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

            <div className="pt-sn-inbox">
              <div className="pt-sn-inbox-head">
                Waiting {meetings.length > 0 && <span className="pt-sn-count">{meetings.length}</span>}
              </div>
              {calNote && <p className="pt-empty">{calNote}</p>}
              {!calNote && meetings.length === 0 && <p className="pt-empty">No meeting notes waiting for you.</p>}
              <div className="pt-sn-row">
                <div className={'pt-sn-bin' + (over === 'bin' ? ' pt-sn-over-bin' : '')} title="Bin: drop a meeting, group or task here to drop it (you can undo)" {...binDrop}>
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14M10 10v7M14 10v7" /></svg>
                </div>
                {meetings.map((m) => (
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
