'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { timeFormat, utcFormat, utcParse } from 'd3';
import template from '@/lib/agenda-template.json';
import { COLORS, SANAD_DOT, ZOHO_DOT, bldgOf, isoWeek, rowInDept, sanadInProject, weekKey } from '@/lib/rules';
import { useAgendaNotes, useMeetings, useProjectPhases, useProjectTasks, useSanadTasks, useTaskNotes } from '@/lib/hooks';
import type { AgendaNoteRow, MeetingRow, PhaseRow, ProjectRow, SanadTaskRow, TaskRow } from '@/lib/types';
import { useDashboard } from '../DashboardContext';
import AgendaBoard from './AgendaBoard';

interface Section { id: string; title: string; items: string[] }
const SECTIONS = (template as { sections: Section[] }).sections;

/** Phase-driven agenda for every HD project — HD - Active and HD - Opportunities (Samer, Nov 29, 2026).
    Gated on rowInDept, the same effective-department test the department tabs use
    (sheet override, else DEPT_OVERRIDES, else name prefix) — NOT project.dept, which is
    only the sheet override and is empty for ordinary HD projects. Any other department
    keeps the sheet-based template view. */
const fmtDay = timeFormat('%b-%d-%y');
const fmtUtc = utcFormat('%b-%d-%y');
const parseUtc = utcParse('%Y-%m-%d');

/** The Agenda: the topic board (AgendaBoard, Dec 8, 2026) by default; "By phase" switches to the
    earlier per-phase list (HD/HDO) or the sheet template (other departments), remembered per browser. */
export default function AgendaView() {
  const { project, projectId } = useDashboard();
  const [byPhase, setByPhase] = useState(false);
  useEffect(() => { try { setByPhase(localStorage.getItem('pt-agenda-by-phase') === '1'); } catch { /* storage off */ } }, []);
  const set = (v: boolean) => { setByPhase(v); try { localStorage.setItem('pt-agenda-by-phase', v ? '1' : '0'); } catch { /* storage off */ } };
  if (!byPhase && projectId && project) return <AgendaBoard onByPhase={() => set(true)} hasPhaseView />;
  const back = projectId && project ? <div className="pt-ag2-back"><button type="button" className="pt-print-btn" onClick={() => set(false)}>Back to topics</button></div> : null;
  if (projectId && project && (rowInDept(project, 'HD') || rowInDept(project, 'HDO'))) {
    return <>{back}<PhaseAgenda projectId={projectId} projectName={project?.name ?? null} /></>;
  }
  return <>{back}<TemplateAgenda /></>;
}

// Case-insensitive, curly quotes normalised (agCell in the original).
const norm = (x: string) => String(x || '').replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim().toLowerCase();

/** The three note columns for one agenda item. "Last week" falls back to last week's "This week". */
function cellsFor(rows: AgendaNoteRow[], project: string, sec: string, item: string) {
  const s = norm(sec), it = norm(item);
  const find = (wk: string) => rows.find((r) => r.project === project && r.week === wk && norm(r.item) === it && (!r.section || norm(r.section) === s));
  const now = new Date();
  const cur = find(weekKey(now));
  let last = cur && cur.last_week ? cur.last_week : '';
  if (!last) { const prev = find(weekKey(now, 1)); last = prev ? prev.this_week : ''; }
  const title = cur && cur.source ? 'From ' + cur.source : undefined;
  return { last, this: cur ? cur.this_week : '', up: cur ? cur.upcoming : '', title };
}

/** Sanad (Google Chat task bot) tasks for this project, read-only from its Master Sheet:
    same building as the Zoho project (bldgOf), from a hub of the project's department. */
function useSanadForProject(project: ProjectRow | null) {
  const s = useSanadTasks(!!project);
  const list = useMemo(() => {
    if (!project || s.status !== 'ok') return [] as SanadTaskRow[];
    return s.data.filter((t) => sanadInProject(t, project));
  }, [project, s.status, s.data]);
  return { status: s.status, message: s.message, list };
}

/** "Meeting: HD-609 x 744 Project Meeting, 2026-12-03" -> "Meeting Dec-03-26"; "Chat: added by Samer" -> "Chat · Samer". */
function sanadFrom(source: string): string {
  const m = source.match(/^Meeting:.*?(\d{4}-\d{2}-\d{2})\s*$/);
  if (m) { const d = parseUtc(m[1]); return 'Meeting ' + (d ? fmtUtc(d) : m[1]); }
  const c = source.match(/^Chat: added by (.+)$/);
  if (c) return 'Chat · ' + c[1];
  return source || '—';
}

/** Copy-agenda lines for the action items (listed first). */
function sanadCopyLines(list: SanadTaskRow[]): string[] {
  if (!list.length) return [];
  const out = ['Action items:'];
  for (const t of list) {
    const d = t.due ? parseUtc(t.due) : null;
    out.push('  - ' + t.task + (d ? ' (due ' + fmtUtc(d) + ')' : ' (no date)') + (t.owner ? ' — ' + t.owner : '') + ' · ' + t.status);
  }
  out.push('');
  return out;
}

/** One-line key for the task dots. */
function DotKey() {
  const dot = (c: string) => <span className="pt-task-dot" style={{ background: c }} />;
  return (
    <p className="pt-dot-key">
      {dot(SANAD_DOT)}Chat &amp; meeting action items {dot(ZOHO_DOT)}Zoho tasks
    </p>
  );
}

/** The project's action items (Sanad: added in Chat or approved from meeting notes), read-only, shown first. */
function SanadSection({ status, list }: { status: string; list: SanadTaskRow[] }) {
  if (status === 'idle' || status === 'loading') return null;
  if (status === 'error') return <p className="pt-ph-note">Couldn’t load the Chat action items.</p>;
  if (!list.length) return null;
  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  return (
    <div className="pt-sanad">
      <h3 className="pt-ph-phase">
        Action items <span className="pt-ph-meta">{list.length} open</span>
      </h3>
      <div className="pt-table-wrap">
        <table className="pt-ph-table">
          <tbody>
            {list.map((t) => {
              const d = t.due ? parseUtc(t.due) : null;
              return (
                <tr key={t.id} title="Mark done in Chat with /mytasks">
                  <td className={'pt-nowrap' + (t.due && t.due < today ? ' pt-bad' : '')}>{d ? fmtUtc(d) : 'No date'}</td>
                  <td><span className="pt-task-dot" style={{ background: SANAD_DOT }} title={t.status} />{t.task}</td>
                  <td>{t.owner || 'Unassigned'}</td>
                  <td className="pt-task-note" title={t.source}>{sanadFrom(t.source)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** The sheet-based agenda (fixed template + Agenda tab rows) — every project except the phase-driven ones. */
function TemplateAgenda() {
  const { project, selectView, hasFeature } = useDashboard();
  const s = useAgendaNotes();
  const sanad = useSanadForProject(project);
  const tableRef = useRef<HTMLTableElement>(null);
  const [copyLabel, setCopyLabel] = useState('Copy agenda');
  const rows = s.status === 'ok' ? s.data : [];
  const loading = s.status === 'loading';

  // Copy a plain-text agenda to the clipboard, read from the table as shown.
  const copy = () => {
    const lines = [(project ? project.name + ' — ' : '') + 'Weekly project meeting agenda', '', ...sanadCopyLines(sanad.list)];
    tableRef.current?.querySelectorAll('.pt-ag-sec').forEach((sec) => {
      const band = sec.querySelector('.pt-ag-band th');
      lines.push(band ? (band.textContent || '').replace(/\s+/g, ' ').trim() : '');
      sec.querySelectorAll('tr:not(.pt-ag-band)').forEach((tr) => {
        const c = [...tr.children].map((td) => (td.textContent || '').trim());
        lines.push('   - ' + c[0] + (c.slice(1).some(Boolean) ? ' | Last week: ' + (c[1] || '—') + ' | This week: ' + (c[2] || '—') + ' | Upcoming: ' + (c[3] || '—') : ''));
      });
      lines.push('');
    });
    const done = () => { setCopyLabel('Copied'); setTimeout(() => setCopyLabel('Copy agenda'), 1500); };
    try { navigator.clipboard.writeText(lines.join('\n')).then(done, () => setCopyLabel('Copy failed')); } catch { setCopyLabel('Copy failed'); }
  };

  return (
    <section className="pt-card" id="project-agenda">
      <div className="pt-proj-head">
        <h2 className="pt-h2">Week {isoWeek(new Date())} Agenda{project ? <>: <b>{project.name}</b></> : null}</h2>
        <div style={{ display: 'flex', gap: 8, flex: 'none', marginLeft: 'auto' }}>
          <button type="button" className="pt-print-btn" onClick={copy}>{copyLabel}</button>
          {hasFeature('meetings') && <button type="button" className="pt-print-btn" onClick={() => selectView('meetings')}>Meetings</button>}
        </div>
      </div>
      {sanad.list.length > 0 && <DotKey />}
      <SanadSection status={sanad.status} list={sanad.list} />
      {s.status === 'error' && <div className="pt-empty">Failed to load the agenda notes.</div>}
      <div className="pt-table-wrap">
        <table className="pt-ag-table" id="agenda-outline" ref={tableRef}>
          <colgroup><col style={{ width: '34%' }} /><col style={{ width: '22%' }} /><col style={{ width: '22%' }} /><col style={{ width: '22%' }} /></colgroup>
          <thead><tr><th scope="col">Item</th><th scope="col">Last week</th><th scope="col">This week</th><th scope="col">Upcoming</th></tr></thead>
          {SECTIONS.map((sec, si) => (
            <tbody key={sec.id} className="pt-ag-sec" id={sec.id} style={{ ['--pt-ag-c' as string]: COLORS[0] }}>
              <tr className="pt-ag-band"><th colSpan={4} scope="colgroup"><span className="pt-ag-num">{si + 1}.</span> {sec.title}</th></tr>
              {sec.items.map((item) => {
                const c = project && s.status === 'ok' ? cellsFor(rows, project.name, sec.title, item) : null;
                const cls = 'pt-ag-cell' + (loading ? ' dash-skeleton' : '');
                return (
                  <tr key={item}>
                    <td className="pt-ag-item">{item}</td>
                    <td className={cls} title={c && c.last ? c.title : undefined}>{c ? c.last : ''}</td>
                    <td className={cls} title={c && c.this ? c.title : undefined}>{c ? c.this : ''}</td>
                    <td className={cls} title={c && c.up ? c.title : undefined}>{c ? c.up : ''}</td>
                  </tr>
                );
              })}
            </tbody>
          ))}
        </table>
      </div>
    </section>
  );
}

/** Phase label: Completed beats the dates; otherwise by start/end vs today. */
function phaseLabel(closed: boolean, s: Date | null, e: Date | null) {
  if (closed) return 'Completed';
  const now = Date.now();
  if (e && e.getTime() < now) return 'Ended';
  if (s && s.getTime() > now) return 'Future';
  return 'Current';
}

/** One meeting-note line matched to a task, with the meeting it came from. */
interface TaskNote { text: string; meeting: string; date: string | null; manual?: boolean }

/** "[Samer Hanini] ..." -> "[Samer] ..." (first name only in attributions). */
const firstNameOnly = (s: string) => s.replace(/\[([A-Za-z]+)\s+[A-Za-z][^\]]*\]/g, '[$1]');

/** Identity of a note line for dedup: one line belongs to one task only. */
const noteKey = (s: string) => s.trim().toLowerCase();

/** Words too generic to match a task on (domain stopwords). */
const NOTE_STOP = new Set(['general', 'management', 'staff', 'meetings', 'meeting', 'project', 'projects', 'application', 'review', 'update', 'updates', 'report', 'packet', 'task', 'tasks', 'status', 'weekly', 'call', 'discussion', 'item', 'items', 'work', 'phase', 'phases', 'prep', 'preparation', 'email', 'follow']);

/** Meaningful words in a name: 4+ letters, or a 3-letter all-caps acronym (CBA, MEP, GMP). */
function taskTokens(s: string): string[] {
  const out: string[] = [];
  for (const w of String(s || '').split(/[^A-Za-z0-9]+/)) {
    if (!w) continue;
    const low = w.toLowerCase();
    if (NOTE_STOP.has(low)) continue;
    if (w.length >= 4 || (w.length === 3 && w === w.toUpperCase())) out.push(low);
  }
  return [...new Set(out)];
}

/** The closest line from the latest meeting notes for one task, or null when nothing matches.
    Scores a line +2 per matched task-name word, +1 per matched task-list word; a line needs
    at least 2 points, so a single generic word is never enough. Newest meetings win ties.
    Lines already claimed by another task (used) are skipped — a note appears once. */
function matchNote(task: TaskRow, meetings: MeetingRow[], used: Set<string>): TaskNote | null {
  const nameTokens = taskTokens(task.task);
  const listTokens = taskTokens(task.tasklist);
  if (!nameTokens.length && !listTokens.length) return null;
  let best: { score: number; text: string; meeting: string; date: string | null } | null = null;
  const consider = (line: string, meeting: string, date: string | null) => {
    const text = line.trim();
    if (!text) return;
    // Dedup on the displayed (first-name) text, which is what gets stored.
    const display = firstNameOnly(text);
    if (used.has(noteKey(display))) return;
    const low = text.toLowerCase();
    let score = 0;
    for (const w of nameTokens) if (low.includes(w)) score += 2;
    for (const w of listTokens) if (low.includes(w)) score += 1;
    if (score >= 2 && (!best || score > best.score)) best = { score, text: display, meeting, date };
  };
  for (const m of meetings.slice(0, 5)) {
    for (const line of (m.next_steps || '').split('\n')) if (line.trim()) consider(line, m.meeting, m.date);
    for (const line of (m.topics || '').split('\n')) if (line.trim()) consider(line, m.meeting, m.date);
    if (m.summary) consider(m.summary, m.meeting, m.date);
  }
  return best;
}

/** Short meeting date for the Notes cell ("Nov 23"). */
const fmtShort = timeFormat('%b-%d-%y');

/** Group a phase's tasks under their Zoho task lists, first-appearance order. */
function groupByList(list: TaskRow[]) {
  const groups: { name: string; tasks: TaskRow[] }[] = [];
  const at = new Map<string, number>();
  list.forEach((t) => {
    const name = t.tasklist || 'General';
    let i = at.get(name);
    if (i === undefined) { groups.push({ name, tasks: [] }); i = groups.length - 1; at.set(name, i); }
    groups[i].tasks.push(t);
  });
  return groups;
}

type Phase = PhaseRow & { s: Date | null; e: Date | null };

/** Phase-driven agenda: one section per Zoho phase, tasks grouped under their task lists. */
function PhaseAgenda({ projectId, projectName }: { projectId: string; projectName: string | null }) {
  const { canEdit, selectView, hasFeature, project } = useDashboard();
  const sanad = useSanadForProject(project);
  const ph = useProjectPhases(projectId);
  const ts = useProjectTasks(projectId);
  const mtg = useMeetings(projectName ? bldgOf(projectName) : null);
  const tn = useTaskNotes();
  const [copyLabel, setCopyLabel] = useState('Copy agenda');
  const [editNote, setEditNote] = useState<{ id: string; text: string } | null>(null);
  const [noteSaving, setNoteSaving] = useState(false);
  const [noteErr, setNoteErr] = useState('');

  useEffect(() => { setEditNote(null); setNoteErr(''); }, [projectId]);

  const phases: Phase[] | null = useMemo(() => {
    if (ph.status !== 'ok') return null;
    return ph.data
      .filter((r) => !r.project_id || r.project_id === projectId)
      .map((r) => ({
        ...r,
        s: r.start_date ? parseUtc(String(r.start_date).slice(0, 10)) : null,
        e: r.end_date ? parseUtc(String(r.end_date).slice(0, 10)) : null,
      }))
      .sort((a, b) => (a.s ? +a.s : Infinity) - (b.s ? +b.s : Infinity) || (a.e ? +a.e : Infinity) - (b.e ? +b.e : Infinity));
  }, [ph.status, ph.data, projectId]);

  const tasks = useMemo(
    () => (ts.status === 'ok' ? ts.data.filter((t) => !t.project_id || t.project_id === projectId) : []),
    [ts.status, ts.data, projectId],
  );

  const byPhase = useMemo(() => {
    const m = new Map<string, TaskRow[]>();
    tasks.forEach((t) => {
      const k = t.milestone_id || '';
      const arr = m.get(k);
      if (arr) arr.push(t); else m.set(k, [t]);
    });
    return m;
  }, [tasks]);

  const phaseIds = new Set((phases || []).map((p) => p.id));
  const unphased = tasks.filter((t) => !t.milestone_id || !phaseIds.has(t.milestone_id));
  const overdue = tasks.filter((t) => t.due && new Date(t.due).getTime() < Date.now()).length;
  const donePhases = (phases || []).filter((p) => p.closed).length;
  const failed = ph.status === 'error' || ts.status === 'error';

  /** Notes per task: manual notes (Task Notes sheet tab) win; the rest auto-match
      the closest meeting-note line, each line used by one task only — the first
      task on the page that matches a line claims it. */
  const notes = useMemo(() => {
    const m = new Map<string, TaskNote>();
    if (tn.status === 'ok') {
      for (const r of tn.data) {
        if (r.project_id !== projectId || !r.note) continue;
        m.set(r.task_id, { text: r.note, meeting: '', date: null, manual: true });
      }
    }
    if (mtg.status !== 'ok') return m;
    const used = new Set<string>();
    const ordered: TaskRow[] = [];
    (phases || []).forEach((p) => { for (const t of byPhase.get(p.id) || []) ordered.push(t); });
    for (const t of unphased) ordered.push(t);
    for (const t of ordered) {
      if (m.has(t.id)) continue;
      const n = matchNote(t, mtg.data, used);
      if (n) { m.set(t.id, n); used.add(noteKey(n.text)); }
    }
    return m;
  }, [tn.status, tn.data, mtg.status, mtg.data, phases, byPhase, unphased, projectId]);

  /** Save the note being edited (empty text clears the manual note, falling back to the auto-match). */
  const saveNote = async (t: TaskRow) => {
    if (!editNote) return;
    const text = editNote.text.trim();
    setNoteSaving(true); setNoteErr('');
    try {
      const res = await fetch('/api/task-notes', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ project_id: projectId, task_id: t.id, task: t.task, note: text }) });
      if (!res.ok) { const b = await res.json().catch(() => ({})); throw new Error((b as { message?: string }).message || 'Couldn’t save the note.'); }
      const b = await res.json().catch(() => ({})) as { zoho?: string; zohoMessage?: string };
      tn.refresh();
      // The sheet save won; if the Zoho comment failed, leave the editor open so it can be retried.
      if (b.zoho === 'failed') { setNoteErr(b.zohoMessage || 'Note saved to the sheet, but the comment didn’t reach Zoho Projects. Try saving again.'); return; }
      setEditNote(null);
    } catch (e) { setNoteErr(e instanceof Error ? e.message : 'Couldn’t save the note.'); }
    finally { setNoteSaving(false); }
  };

  const copy = () => {
    const lines = [(projectName ? projectName + ' — ' : '') + 'Weekly project meeting agenda (Week ' + isoWeek(new Date()) + ')', '', ...sanadCopyLines(sanad.list)];
    (phases || []).forEach((p, i) => {
      const list = byPhase.get(p.id) || [];
      lines.push((i + 1) + '. ' + p.phase + ' — ' + phaseLabel(p.closed, p.s, p.e) + ' · ' + list.length + ' open task' + (list.length === 1 ? '' : 's'));
      groupByList(list).forEach((g) => {
        lines.push('   ' + g.name + ':');
        g.tasks.forEach((t) => {
          const n = notes.get(t.id);
          lines.push('     - ' + t.task + (t.due ? ' (due ' + fmtDay(new Date(t.due)) + ')' : ' (no date)') + (t.owners && t.owners !== 'Unassigned' ? ' — ' + t.owners : '') + ' · ' + t.status + (n ? ' — Note: ' + n.text : ''));
        });
      });
      lines.push('');
    });
    if (unphased.length) {
      lines.push('No phase assigned:');
      unphased.forEach((t) => {
        const n = notes.get(t.id);
        lines.push('  - ' + t.task + (t.due ? ' (due ' + fmtDay(new Date(t.due)) + ')' : ' (no date)') + (n ? ' — Note: ' + n.text : ''));
      });
      lines.push('');
    }
    const done = () => { setCopyLabel('Copied'); setTimeout(() => setCopyLabel('Copy agenda'), 1500); };
    try { navigator.clipboard.writeText(lines.join('\n')).then(done, () => setCopyLabel('Copy failed')); } catch { setCopyLabel('Copy failed'); }
  };

  const taskTable = (list: TaskRow[]) => (
    <div className="pt-table-wrap">
      <table className="pt-ph-table">
        <tbody>
          {list.map((t) => {
            const d = t.due ? new Date(t.due) : null;
            const n = notes.get(t.id);
            return (
              <tr key={t.id}>
                <td className={'pt-nowrap' + (d && d.getTime() < Date.now() ? ' pt-bad' : '')}>{d ? fmtDay(d) : 'No date'}</td>
                <td><span className="pt-task-dot" style={{ background: ZOHO_DOT }} title={t.status} />{t.task}</td>
                <td>{t.owners}</td>
                <td className="pt-task-note" title={n && !n.manual ? n.meeting : undefined}>
                  {editNote && editNote.id === t.id ? (
                    <span className="pt-note-edit">
                      <textarea value={editNote.text} onChange={(e) => setEditNote({ id: t.id, text: e.target.value })} rows={2} placeholder="Add a note for this task…" />
                      <span className="pt-note-edit-btns">
                        <button type="button" disabled={noteSaving} onClick={() => saveNote(t)}>{noteSaving ? 'Saving…' : 'Save'}</button>
                        <button type="button" onClick={() => { setEditNote(null); setNoteErr(''); }}>Cancel</button>
                      </span>
                      {noteErr ? <span className="pt-note-err">{noteErr}</span> : null}
                    </span>
                  ) : (
                    <>{n ? <>{n.text}{n.date ? <span className="pt-task-note-src"> · {fmtShort(new Date(n.date))}</span> : null}</> : '—'}
                    {canEdit && <button type="button" className="pt-note-add" title="Add or edit a note for this task" onClick={() => { setEditNote({ id: t.id, text: n ? n.text : '' }); setNoteErr(''); }}>+</button>}</>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );

  return (
    <section className="pt-card" id="project-agenda">
      <div className="pt-proj-head">
        <h2 className="pt-h2">Week {isoWeek(new Date())} Agenda{projectName ? <>: <b>{projectName}</b></> : null}</h2>
        <div style={{ display: 'flex', gap: 8, flex: 'none', marginLeft: 'auto' }}>
          <button type="button" className="pt-print-btn" onClick={copy}>{copyLabel}</button>
          {hasFeature('meetings') && <button type="button" className="pt-print-btn" onClick={() => selectView('meetings')}>Meetings</button>}
        </div>
      </div>
      <DotKey />
      <SanadSection status={sanad.status} list={sanad.list} />
      {failed && <div className="pt-empty">Failed to load the agenda.</div>}
      {!failed && !phases && <div className="pt-empty">Loading agenda…</div>}
      {phases && phases.length === 0 && <div className="pt-empty">This project has no phases in Zoho.</div>}
      {phases && phases.length > 0 && (
        <>
          <p className="pt-sub">
            One section per phase, in schedule (start-date) order, exactly as the phases and their tasks sit in Zoho Projects. {phases.length} phases · {tasks.length} open tasks · {donePhases} completed · {overdue} overdue
          </p>
          {ts.truncated && <p className="pt-sub">Showing the first 200 open tasks; this project has more.</p>}
          {phases.map((p, i) => {
            const list = byPhase.get(p.id) || [];
            return (
              <div key={p.id}>
                <h3 className="pt-ph-phase">
                  {i + 1} · {p.phase}{' '}
                  <span className="pt-ph-meta">
                    {p.s ? fmtUtc(p.s) : '—'} – {p.e ? fmtUtc(p.e) : '—'} · {phaseLabel(p.closed, p.s, p.e)} · {list.length} {list.length === 1 ? 'task' : 'tasks'}
                  </span>
                </h3>
                {p.closed && !list.length ? null : !list.length ? (
                  <p className="pt-ph-note">No open tasks in this phase.</p>
                ) : (
                  groupByList(list).map((g) => (
                    <div key={g.name}>
                      <h4 className="pt-ph-list">{g.name} · {g.tasks.length} {g.tasks.length === 1 ? 'task' : 'tasks'}</h4>
                      {taskTable(g.tasks)}
                    </div>
                  ))
                )}
              </div>
            );
          })}
          {unphased.length > 0 && (
            <div>
              <h3 className="pt-ph-phase">
                No phase assigned <span className="pt-ph-meta">{unphased.length} {unphased.length === 1 ? 'task' : 'tasks'}</span>
              </h3>
              <p className="pt-ph-note">These tasks lost their phase when Cost Tracking was removed from Zoho — assign a phase in the meeting.</p>
              {groupByList(unphased).map((g) => (
                <div key={g.name}>
                  <h4 className="pt-ph-list">{g.name} · {g.tasks.length} {g.tasks.length === 1 ? 'task' : 'tasks'}</h4>
                  {taskTable(g.tasks)}
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </section>
  );
}
