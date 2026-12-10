'use client';

import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { useMeetingDepts, useMyMeetings } from '@/lib/hooks';
import { bldgOf, deptFamilyProjects, portfolioMatches, primaryDept, rowInDept } from '@/lib/rules';
import type { Dept, MyMeetingEvent, ProjectRow } from '@/lib/types';
import { useDashboard } from '../DashboardContext';
import AgendaBoard, { squareLabel } from './AgendaBoard';
import { TIER1_DEPTS, tier1Info } from '@/lib/departments';

// The Tier 3 Agenda page (Dec 9, 2026, Aldeeri; was "Meetings"): a department
// dashboard for the department picked in Tier 1. Its project squares; pick one
// to see its topic board (Sanad card + topic cards, each opens full width).
// The calendar (MeetingsWeek below) moved to the Meetings page (was Sanad).
const cssVars = (v: Record<string, string>) => v as CSSProperties;


const localDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
/** Monday of the week holding d (local time). */
/** Start of the week. Dec 10, 2026 (Aldeeri): weeks start on Sunday. */
const mondayOf = (d: Date) => addDays(d, -d.getDay());
const MO = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const fmtTime = (d: Date) => d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }).replace(/\s?([AP])M/i, (_, a: string) => a.toLowerCase() + 'm');

export default function DeptMeetingsView() {
  const { dept, section, projects, hidden, portfolio } = useDashboard();
  const d: Dept = primaryDept(dept);
  const t1 = tier1Info(d) || TIER1_DEPTS[0];
  const info = { code: t1.code, color: t1.color, name: t1.name };

  const deptProjects = useMemo(
    () => (projects.status === 'ok' ? deptFamilyProjects(projects.data, d, hidden, 'visible').filter((p) => portfolioMatches(p, portfolio)) : []),
    [projects.status, projects.data, d, hidden, portfolio],
  );
  const [picked, setPicked] = useState<string | null>(null);
  useEffect(() => { setPicked(null); }, [d]);
  const project = deptProjects.find((p) => p.id === picked) || null;

  return (
    <section className="pt-card pt-dm" style={cssVars({ '--hub': info.color })}>
      <div className="pt-dm-head">
        <span className="pt-sn-hub-tag pt-sn-hub-tag-on pt-dm-dept" title={`${info.name} · pick another department in the top row on the left`}>{info.code}</span>
        <div className="pt-dm-title">
          <span className="pt-dm-name">{info.name}</span>
          <span className="pt-sn-meta">{section === 'home' ? 'Pick a department in the top row on the left' : 'Department agenda'}</span>
        </div>
      </div>

        <>
          <div className="pt-sn-row2 pt-sn-has-pick pt-dm-projects" role="tablist" aria-label="Projects">
            {projects.status !== 'ok' && <span className="pt-sn-meta">Loading projects…</span>}
            {projects.status === 'ok' && deptProjects.length === 0 && <span className="pt-sn-meta">No {info.code} projects for you.</span>}
            {deptProjects.map((p) => {
              const sc = squareLabel(p.name);
              return (
                <button key={p.id} type="button" role="tab" aria-selected={p.id === picked} title={p.name}
                  className={'pt-sn-proj' + (p.id === picked ? ' pt-sn-sel' : '')} onClick={() => setPicked(p.id === picked ? null : p.id)}>
                  <span className="pt-sn-proj-code">{sc.code}</span>
                  {sc.sub && <span className="pt-sn-proj-sub">{sc.sub}</span>}
                </button>
              );
            })}
          </div>
          {project ? <AgendaBoard key={project.id} project={project} /> : deptProjects.length > 0 && <p className="pt-dm-pick">Pick a project above to see its agenda.</p>}
        </>
    </section>
  );
}

/** The Tier 1 departments a meeting can be tagged with (Dec 9, 2026: Tier 1 codes only, in Tier 1 order). */
export const TAG_DEPTS: { code: string; color: string; name: string }[] = [
  { code: 'HD', color: 'var(--dept-hd)', name: 'Development' },
  { code: 'BS', color: 'var(--dept-bs)', name: 'Brick Studios (design)' },
  { code: 'UC', color: 'var(--dept-uc)', name: 'UrbanCore (construction)' },
  { code: 'SK', color: '#800020', name: 'Skye (property management)' },
  { code: 'VN', color: '#5b7083', name: 'Ventures' },
  { code: 'OP', color: 'var(--dept-op)', name: 'Operations' },
];

/** A project's Tier 1 code. */
function tier1Of(p: ProjectRow): string | null {
  if (rowInDept(p, 'OP')) return 'OP';
  if (rowInDept(p, 'HD') || rowInDept(p, 'HDO')) return 'HD';
  if (rowInDept(p, 'BS') || rowInDept(p, 'BSO')) return 'BS';
  if (rowInDept(p, 'UC')) return 'UC';
  if (rowInDept(p, 'HC')) return 'VN';
  if (/^SK/i.test(p.name)) return 'SK';
  return null;
}

/**
 * Suggested departments when nobody has ticked any: a title that starts with a
 * Tier 1 code, and the departments of the projects whose building it names.
 */
function guessDepts(title: string, projects: ProjectRow[]): { depts: string[]; project: ProjectRow | null } {
  const t = ` ${title.toLowerCase()} `;
  const out = new Set<string>();
  const lead = title.trim().match(/^(HD|BS|UC|SK|VN|OP)(?![a-z])/i);
  if (lead) out.add(lead[1].toUpperCase());
  let project: ProjectRow | null = null;
  for (const p of projects) {
    const b = bldgOf(p.name).toLowerCase().replace(/[^a-z0-9 ]/g, '');
    if (b === 'none' || b.length < 3) continue;
    if (!new RegExp(`(^|[^a-z0-9])${b}([^a-z0-9]|$)`).test(t)) continue;
    const c = tier1Of(p);
    if (c) out.add(c);
    if (!project) project = p;
  }
  return { depts: TAG_DEPTS.map((d) => d.code).filter((c) => out.has(c)), project };
}

/** Where a meeting's department ticks are saved: the series id for a repeating meeting, else the event id. */
const tagKey = (e: { id: string; series?: string }) => e.series || e.id;

/** week / onWeek: the Meetings page drives the week from its Transcripts row (one arrow for both);
 *  embedded hides this calendar's own arrows then. */
/** `match` (a project's Agenda → Meetings tab): starts on the meetings whose title names that project,
 *  with "My calendar" to see the rest; its label replaces the department code on the button. */
export function MeetingsWeek({ code, allProjects, previewing, week, onWeek, embedded = false, match }: { code: string; allProjects: ProjectRow[]; previewing: boolean; week?: Date; onWeek?: (d: Date) => void; embedded?: boolean; match?: { label: string; test: (title: string, day: string) => boolean } }) {
  const { canEdit } = useDashboard();
  const tags = useMeetingDepts();
  /** Ticks saved (or being saved) since the last load: event id -> departments. */
  const [localTags, setLocalTags] = useState<Map<string, string[]>>(new Map());
  const [tagErr, setTagErr] = useState('');
  const savedTags = useMemo(() => {
    const byId = new Map<string, string[]>();
    const byIcal = new Map<string, string[]>();
    if (tags.status === 'ok') for (const r of tags.data) { byId.set(r.id, r.depts); if (r.ical) byIcal.set(r.ical, r.depts); }
    return { byId, byIcal };
  }, [tags.status, tags.data]);
  const [ownMonday, setOwnMonday] = useState(() => mondayOf(new Date()));
  const monday = week || ownMonday;
  const setMonday = (f: (m: Date) => Date) => { const next = f(monday); if (onWeek) onWeek(next); else setOwnMonday(next); };
  const [deptOnly, setDeptOnly] = useState(!!match);
  const matchTest = match?.test;
  const [edit, setEdit] = useState<EditState | null>(null);
  // One day either side, so meetings near midnight in another time zone still land on the right local day.
  const s = useMyMeetings(localDay(addDays(monday, -1)), 9);
  const today = localDay(new Date());
  const now = Date.now();

  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(monday, i)), [monday]);
  const all = useMemo(() => {
    const first = localDay(days[0]);
    const last = localDay(days[6]);
    return (s.status === 'ok' ? s.data : [])
      .map((e) => {
        const start = e.allDay ? new Date(`${e.start}T00:00:00`) : new Date(e.start);
        const end = e.end ? (e.allDay ? new Date(`${e.end}T00:00:00`) : new Date(e.end)) : start;
        const g = guessDepts(e.summary, allProjects);
        // A repeating meeting is tagged once for the whole series (keyed by the series id).
        const key = tagKey(e);
        const saved = localTags.get(key) || savedTags.byId.get(key) || savedTags.byId.get(e.id) || (e.ical && !e.id.includes('_') ? savedTags.byIcal.get(e.ical) : undefined);
        const depts = saved || g.depts;
        return { e, start, end, day: localDay(start), project: g.project, depts, tagged: !!saved, hit: matchTest ? matchTest(e.summary, localDay(start)) : depts.includes(code) };
      })
      .filter((x) => !Number.isNaN(x.start.getTime()) && x.day >= first && x.day <= last)
      .sort((a, b) => Number(b.e.allDay) - Number(a.e.allDay) || a.start.getTime() - b.start.getTime());
  }, [s.status, s.data, days, code, allProjects, savedTags, localTags, matchTest]);

  const setTags = async (x: GridItem, depts: string[]) => {
    const key = tagKey(x.e);
    const before = localTags.get(key);
    setLocalTags((m) => new Map(m).set(key, depts));
    setTagErr('');
    try {
      const res = await fetch('/api/meeting-depts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: key, ical: x.e.ical, depts, title: x.e.summary.slice(0, 300), start: x.e.start }) });
      if (!res.ok) { const b = await res.json().catch(() => ({})); throw new Error((b as { message?: string; error?: string }).message || (b as { error?: string }).error || 'Couldn’t save the departments.'); }
    } catch (ex) {
      setLocalTags((m) => { const n = new Map(m); if (before) n.set(key, before); else n.delete(key); return n; });
      setTagErr(ex instanceof Error ? ex.message : 'Couldn’t save the departments.');
    }
  };
  const tagger = canEdit && !previewing ? setTags : null;
  const shown = deptOnly ? all.filter((x) => x.hit) : all;
  const otherN = all.length - all.filter((x) => x.hit).length;

  const lastDay = days[6];
  const range = `${MO[days[0].getMonth()]} ${days[0].getDate()} – ${lastDay.getMonth() !== days[0].getMonth() ? MO[lastDay.getMonth()] + ' ' : ''}${lastDay.getDate()}, ${lastDay.getFullYear()}`;
  const thisWeek = localDay(monday) === localDay(mondayOf(new Date()));

  return (
    <div className="pt-dm-week">
      <div className="pt-ag2-bar">
        {!embedded && <button type="button" className="pt-print-btn" aria-label="Previous week" onClick={() => setMonday((m) => addDays(m, -7))}>‹</button>}
        <span className="pt-ag2-h">{embedded ? 'Calendar' : range}</span>
        {!embedded && <button type="button" className="pt-print-btn" aria-label="Next week" onClick={() => setMonday((m) => addDays(m, 7))}>›</button>}
        {!embedded && !thisWeek && <button type="button" className="pt-print-btn" onClick={() => setMonday(() => mondayOf(new Date()))}>This week</button>}
        <span className="pt-ag2-cnt" style={{ background: 'var(--hub)' }}>{shown.length}</span>
        <span className="pt-sn-spacer" style={{ flex: 1 }} />
        <button type="button" className="pt-print-btn" aria-pressed={!deptOnly} onClick={() => setDeptOnly(false)}>My calendar</button>
        <button type="button" className="pt-print-btn" aria-pressed={deptOnly} onClick={() => setDeptOnly(true)}>{match ? match.label : code} meetings only</button>
      </div>
      {!embedded && <p className="pt-ag2-legend">
        Your Google Calendar as it is, declined meetings faded, in your time zone; the left columns show New Jersey and Amman time. Tick the small department boxes on a meeting (several allowed); dashed boxes are guesses from the title, and a yellow edge means no department yet.{deptOnly ? ` Showing meetings ticked ${code} (or guessed ${code}).` : ''}
        {deptOnly && otherN > 0 && <> <button type="button" className="pt-dm-link" onClick={() => setDeptOnly(false)}>{otherN} other meeting{otherN === 1 ? '' : 's'} this week</button></>}
        {previewing && ' Preview shows your own calendar, not the previewed person’s.'}
      </p>}
      {s.status === 'error' && <div className="pt-empty">Couldn’t load your calendar. {s.message || ''}</div>}
      {s.status === 'ok' && s.source === 'unavailable' && (
        <div className="pt-empty">The dashboard can’t read your calendar yet. Sign out and sign back in once to allow it.</div>
      )}
      {s.status === 'ok' && s.source === 'live' && !s.available && (
        <p className="pt-dm-signin">To add, change or answer meetings here, sign out and sign back in once (the dashboard now asks to edit your calendar).</p>
      )}
      {tagErr && <p className="pt-note-err" role="alert">{tagErr}</p>}
      <WeekGrid days={days} items={shown} loading={s.status === 'loading' || s.status === 'idle'} today={today} now={now} onTag={tagger} hourPx={embedded ? 28 : HOUR_PX}
        onOpen={(x) => setEdit({ item: x })}
        onCreate={(day, minutes) => setEdit({ item: null, day, minutes })} />
      {edit && (
        <EventEditor key={edit.item ? edit.item.e.id : 'new'} edit={edit} canWrite={!!s.available} previewing={previewing} onTag={tagger}
          onClose={() => setEdit(null)} onSaved={() => { setEdit(null); s.refresh(); }} />
      )}
    </div>
  );
}

/** Google Calendar style week (Dec 9, 2026, Aldeeri): all 24 hours as rows, meetings
 *  placed at their times in this browser's time zone, with New Jersey and Amman hour
 *  columns on the left. Overlapping meetings share the day column side by side. */
const HOUR_PX = 60;
const ZONES = [
  { label: 'NJ', tz: 'America/New_York', title: 'US Eastern (New Jersey)' },
  { label: 'Amman', tz: 'Asia/Amman', title: 'Amman (Jordan)' },
];
const hourIn = (d: Date, tz: string) => {
  const t = d.toLocaleTimeString('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit' });
  return t.replace(':00', '').replace(/\s?([AP])M/, (_, a: string) => a.toLowerCase() + 'm');
};
type GridItem = { e: MyMeetingEvent; start: Date; end: Date; day: string; project: ProjectRow | null; hit: boolean;
  /** Departments ticked on the sheet, or suggested from the title when nobody has ticked any. */
  depts: string[]; tagged: boolean };
type Tagger = ((x: GridItem, depts: string[]) => void) | null;

/** Tiny Tier 1 department boxes at the bottom of a meeting: tick as many as apply. Filled = ticked, outlined = suggested from the title. */
function DeptTicks({ x, onTag, big = false }: { x: GridItem; onTag: Tagger; big?: boolean }) {
  return (
    <span className={'pt-dm-ticks' + (big ? ' pt-dm-ticks-big' : '')} onClick={(ev) => ev.stopPropagation()}>
      {TAG_DEPTS.map((d) => {
        const on = x.depts.includes(d.code);
        return (
          <button key={d.code} type="button" disabled={!onTag} aria-pressed={on && x.tagged}
            className={'pt-dm-tick' + (on ? (x.tagged ? ' pt-dm-tick-on' : ' pt-dm-tick-guess') : '')}
            style={{ '--hub': d.color } as CSSProperties}
            title={`${d.name}${on ? (x.tagged ? ' · ticked' : ' · suggested from the title') : ''}${onTag ? ' · click to ' + (on && x.tagged ? 'untick' : 'tick') : ''}`}
            onClick={() => {
              if (!onTag) return;
              // Ticking keeps any suggested boxes too; clicking a suggested box confirms it.
              const next = on && x.tagged ? x.depts.filter((c) => c !== d.code) : on ? x.depts : [...x.depts, d.code];
              onTag(x, TAG_DEPTS.map((t) => t.code).filter((c) => next.includes(c)));
            }}>{d.code}</button>
        );
      })}
    </span>
  );
}

/** Lay out one day's timed meetings: overlapping ones split the column into lanes. */
function layoutDay(list: GridItem[], dayStart: Date) {
  const dayMs = dayStart.getTime();
  const rows = list
    .map((x) => {
      const top = Math.max(0, (x.start.getTime() - dayMs) / 60000);
      const bottom = Math.min(24 * 60, Math.max(top + 20, (x.end.getTime() - dayMs) / 60000));
      return { x, top, bottom, lane: 0, lanes: 1 };
    })
    .sort((a, b) => a.top - b.top || b.bottom - a.bottom);
  let group: typeof rows = [];
  let groupEnd = -1;
  const close = () => { const n = Math.max(...group.map((r) => r.lane)) + 1; group.forEach((r) => { r.lanes = n; }); group = []; };
  for (const r of rows) {
    if (group.length && r.top >= groupEnd) close();
    const used = new Set(group.filter((g) => g.bottom > r.top).map((g) => g.lane));
    let lane = 0;
    while (used.has(lane)) lane++;
    r.lane = lane;
    group.push(r);
    groupEnd = Math.max(groupEnd, r.bottom);
  }
  if (group.length) close();
  return rows;
}

function WeekGrid({ days, items, loading, today, now, onOpen, onCreate, onTag, hourPx = HOUR_PX }: { days: Date[]; items: GridItem[]; loading: boolean; today: string; now: number; onOpen: (x: GridItem) => void; onCreate: (day: Date, minutes: number) => void; onTag: Tagger; hourPx?: number }) {
  const HOUR_PX = hourPx;
  const compact = hourPx < 45;
  const scroller = useRef<HTMLDivElement>(null);
  const first = days[0];
  // Open scrolled to 7 am (or the first meeting, if earlier); every hour stays reachable by scrolling.
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const earliest = items.filter((x) => !x.e.allDay).reduce((m, x) => Math.min(m, x.start.getHours()), 7);
    el.scrollTop = Math.max(0, earliest - 0.5) * HOUR_PX;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [localDay(first), loading]);
  const hours = Array.from({ length: 24 }, (_, h) => new Date(first.getFullYear(), first.getMonth(), first.getDate(), h));
  const allDay = items.filter((x) => x.e.allDay);
  const nowDate = new Date(now);
  const nowTop = (nowDate.getHours() * 60 + nowDate.getMinutes()) / 60 * HOUR_PX;
  const cols = `repeat(${ZONES.length}, 54px) repeat(7, minmax(0, 1fr))`;
  return (
    <div className={'pt-dm-grid' + (loading ? ' dash-skeleton' : '')}>
      <div className="pt-dm-ghead" style={{ gridTemplateColumns: cols }}>
        {ZONES.map((z) => <div key={z.tz} className="pt-dm-zone" title={z.title}>{z.label}</div>)}
        {days.map((d, i) => {
          const key = localDay(d);
          return (
            <div key={key} className={'pt-dm-gday' + (key === today ? ' pt-dm-today' : '')}>
              <span>{DOW[d.getDay()]}</span><b>{d.getDate()}</b>
            </div>
          );
        })}
      </div>
      {allDay.length > 0 && (
        <div className="pt-dm-allday" style={{ gridTemplateColumns: cols }}>
          <div className="pt-dm-zone" style={{ gridColumn: `span ${ZONES.length}` }}>All day</div>
          {days.map((d) => (
            <div key={localDay(d)} className="pt-dm-adcell">
              {allDay.filter((x) => x.day === localDay(d)).map((x) => <button type="button" key={x.e.id} data-ev-id={x.e.id} data-ev-day={x.day} data-ev-title={x.e.summary} className={'pt-dm-adev' + (x.hit ? ' pt-dm-hit' : '') + (x.e.response === 'declined' ? ' pt-dm-ev-declined' : '')} title={x.e.summary} onClick={() => onOpen(x)}>{x.e.summary}</button>)}
            </div>
          ))}
        </div>
      )}
      <div className="pt-dm-scroll" ref={scroller}>
        <div className="pt-dm-body" style={{ gridTemplateColumns: cols, height: 24 * HOUR_PX }}>
          {ZONES.map((z) => (
            <div key={z.tz} className="pt-dm-hours" title={z.title}>
              {hours.map((h, i) => <div key={i} className="pt-dm-hlabel" style={{ top: i * HOUR_PX }}>{i === 0 && z === ZONES[0] ? '' : hourIn(h, z.tz)}</div>)}
            </div>
          ))}
          {days.map((d) => {
            const key = localDay(d);
            const laid = layoutDay(items.filter((x) => !x.e.allDay && x.day === key), d);
            return (
              <div key={key} className={'pt-dm-col' + (key === today ? ' pt-dm-today' : '') + (key < today ? ' pt-dm-past' : '')}
                title="Click an empty slot to add a meeting"
                onClick={(ev) => {
                  if (ev.target !== ev.currentTarget && !(ev.target as HTMLElement).classList.contains('pt-dm-hline')) return;
                  const y = ev.clientY - ev.currentTarget.getBoundingClientRect().top;
                  onCreate(d, Math.max(0, Math.min(23 * 60 + 30, Math.floor(y / HOUR_PX * 2) * 30)));
                }}>
                {hours.map((_, i) => <div key={i} className="pt-dm-hline" style={{ top: i * HOUR_PX }} />)}
                {key === today && <div className="pt-dm-now" style={{ top: nowTop }} />}
                {laid.map(({ x, top, bottom, lane, lanes }) => (
                  <MeetingBlock key={x.e.id} x={x} onTag={onTag} compact={compact} over={x.end.getTime() < now} onOpen={() => onOpen(x)}
                    style={{ top: top / 60 * HOUR_PX, height: Math.max(18, (bottom - top) / 60 * HOUR_PX - 2), left: `calc(${(lane / lanes) * 100}% + 2px)`, width: `calc(${100 / lanes}% - 4px)` }} />
                ))}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function MeetingBlock({ x, onTag, over, style, onOpen, compact = false }: { x: GridItem; onTag: Tagger; over: boolean; style: CSSProperties; onOpen: () => void; compact?: boolean }) {
  const { e, start, end, project, hit } = x;
  const sc = project ? squareLabel(project.name) : null;
  const answer = e.response === 'needsAction' ? 'Not answered' : e.response === 'tentative' ? 'Maybe' : e.response === 'declined' ? 'Declined' : '';
  const mins = (end.getTime() - start.getTime()) / 60000;
  // Compact grid (Meetings page, Dec 10): about half the height, so ticks and details need longer meetings.
  const short = mins <= (compact ? 60 : 35);
  const ticks = mins >= (compact ? 120 : 45) && !e.allDay;
  const tip = [e.summary, `${fmtTime(start)} – ${fmtTime(end)} (yours) · NJ ${hourIn(start, ZONES[0].tz)}–${hourIn(end, ZONES[0].tz)} · Amman ${hourIn(start, ZONES[1].tz)}–${hourIn(end, ZONES[1].tz)}`,
    `${e.attendees} ${e.attendees === 1 ? 'person' : 'people'}${e.organizer ? ' · organizer ' + e.organizer : ''}${answer ? ' · ' + answer : ''}`, e.location].filter(Boolean).join('\n');
  return (
    <div className={'pt-dm-ev' + (hit ? ' pt-dm-hit' : '') + (over ? ' pt-dm-over' : '') + (short ? ' pt-dm-ev-short' : '') + (e.response === 'needsAction' || e.response === 'tentative' ? ' pt-dm-ev-tent' : '') + (e.response === 'declined' ? ' pt-dm-ev-declined' : '') + (e.kind ? ' pt-dm-ev-' + e.kind : '') + (x.depts.length ? '' : ' pt-dm-untagged') + (ticks ? ' pt-dm-ev-ticks' : '') + (mins < (compact ? 150 : 75) ? ' pt-dm-ev-1line' : '')} style={style} title={tip} role="button" tabIndex={0} data-ev-id={e.id} data-ev-day={x.day} data-ev-title={e.summary}
      onClick={(ev) => { if ((ev.target as HTMLElement).closest('a')) return; onOpen(); }}
      onKeyDown={(ev) => { if (ev.key === 'Enter') onOpen(); }}>
      <span className="pt-dm-mt">{e.summary}</span>
      <span className="pt-dm-time">{fmtTime(start)}{short ? '' : ` – ${fmtTime(end)}`}</span>
      {mins >= (compact ? 150 : 75) && (
        <span className="pt-dm-meta">
          {sc && <span className="pt-dm-tag" title={project!.name}>{sc.code}</span>}
          {e.attendees > 1 && <span>{e.attendees} people</span>}
          {answer && <span className="pt-dm-ans">{answer}</span>}
          {e.meetUrl && !over && e.response !== 'declined' && <a className="pt-dm-join" href={e.meetUrl} target="_blank" rel="noopener noreferrer" onClick={(ev) => ev.stopPropagation()}>Join</a>}
        </span>
      )}
      {ticks && <DeptTicks x={x} onTag={onTag} />}
    </div>
  );
}

type EditState = { item: GridItem | null; day?: Date; minutes?: number };
const hhmm = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

/** Two-way calendar (Dec 9, 2026): add a meeting, change your own, or answer one you're invited to. Saves straight to Google Calendar. */
function EventEditor({ edit, canWrite, previewing, onClose, onSaved, onTag }: { edit: EditState; canWrite: boolean; previewing: boolean; onClose: () => void; onSaved: () => void; onTag: Tagger }) {
  const [tagged, setTagged] = useState<GridItem | null>(edit.item);
  const x = edit.item;
  const e = x?.e;
  const isNew = !x;
  const day = edit.day || new Date();
  const start0 = x ? x.start : new Date(day.getFullYear(), day.getMonth(), day.getDate(), 0, edit.minutes || 0);
  const end0 = x ? x.end : new Date(start0.getTime() + 30 * 60000);
  const editable = canWrite && !previewing && (isNew || (!!e?.mine && !e.allDay));
  const [title, setTitle] = useState(e?.summary || '');
  const [date, setDate] = useState(localDay(start0));
  const [from, setFrom] = useState(hhmm(start0));
  const [to, setTo] = useState(hhmm(end0));
  const [guests, setGuests] = useState(e?.guests || '');
  const [notes, setNotes] = useState(e?.description || '');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => {
    const k = (ev: KeyboardEvent) => { if (ev.key === 'Escape') onClose(); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);

  const send = async (method: string, url: string, body?: unknown) => {
    setBusy(true); setErr('');
    try {
      const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
      const b = (await res.json().catch(() => ({}))) as { error?: string; message?: string };
      if (!res.ok) throw new Error(b.message || b.error || 'Couldn’t save to Google Calendar.');
      onSaved();
    } catch (ex) { setErr(ex instanceof Error ? ex.message : 'Couldn’t save to Google Calendar.'); }
    finally { setBusy(false); }
  };
  /** The picked date and times as instants; an end before the start runs past midnight. */
  const range = (): { a: Date; b: Date } | null => {
    const a = new Date(`${date}T${from}`);
    let b = new Date(`${date}T${to}`);
    if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return null;
    if (b <= a) b = new Date(b.getTime() + 864e5);
    return { a, b };
  };
  const r = editable ? range() : { a: start0, b: end0 };
  const zones = r ? ZONES.map((z) => `${z.label} ${hourIn(r.a, z.tz)}–${hourIn(r.b, z.tz)}`).join(' · ') : '';
  const save = () => {
    if (!title.trim()) { setErr('Give the meeting a title.'); return; }
    const t = range();
    if (!t) { setErr('Pick a date and times.'); return; }
    const body = { summary: title, start: t.a.toISOString(), end: t.b.toISOString(), guests, description: notes };
    if (isNew) void send('POST', '/api/calendar/meetings', body);
    else void send('PATCH', `/api/calendar/meetings/${encodeURIComponent(e!.id)}`, body);
  };
  const rsvp = (response: 'accepted' | 'tentative' | 'declined') => void send('PATCH', `/api/calendar/meetings/${encodeURIComponent(e!.id)}`, { response });
  const del = () => {
    if (window.confirm(`Delete “${e!.summary}” from your calendar${e!.attendees > 1 ? ' and tell the guests it’s cancelled' : ''}?`)) void send('DELETE', `/api/calendar/meetings/${encodeURIComponent(e!.id)}`);
  };

  return (
    <div className="pt-dm-modal-bg" onClick={onClose}>
      <div className="pt-dm-modal" role="dialog" aria-label={isNew ? 'New meeting' : 'Meeting'} onClick={(ev) => ev.stopPropagation()}>
        <div className="pt-dm-modal-h">
          <b>{isNew ? 'New meeting' : editable ? 'Edit meeting' : 'Meeting'}</b>
          <button type="button" className="pt-dm-x" aria-label="Close" onClick={onClose}>×</button>
        </div>
        {editable ? (
          <>
            <input className="pt-dm-in pt-dm-in-title" value={title} onChange={(ev) => setTitle(ev.target.value)} placeholder="Add title" autoFocus />
            <div className="pt-dm-row">
              <input className="pt-dm-in" type="date" value={date} onChange={(ev) => setDate(ev.target.value)} />
              <input className="pt-dm-in" type="time" step={900} value={from} onChange={(ev) => setFrom(ev.target.value)} />
              <span>–</span>
              <input className="pt-dm-in" type="time" step={900} value={to} onChange={(ev) => setTo(ev.target.value)} />
            </div>
            <div className="pt-dm-zones">{zones}</div>
            <input className="pt-dm-in" value={guests} onChange={(ev) => setGuests(ev.target.value)} placeholder="Guests: emails, comma-separated (they get Google’s invite)" />
            <textarea className="pt-dm-in" rows={3} value={notes} onChange={(ev) => setNotes(ev.target.value)} placeholder="Notes" />
          </>
        ) : (
          <>
            <div className="pt-dm-vt">{e?.summary}</div>
            <div className="pt-dm-zones">{e?.allDay ? 'All day' : `${fmtTime(start0)} – ${fmtTime(end0)} · ${zones}`}</div>
            {e && <div className="pt-sn-meta">{e.attendees > 1 ? `${e.attendees} people · ` : ''}{e.organizer ? `Organizer: ${e.organizer}` : ''}</div>}
            {e?.guests && <div className="pt-sn-meta pt-dm-guests">{e.guests}</div>}
            {e?.description && <div className="pt-dm-desc">{e.description}</div>}
          </>
        )}
        {tagged && (
          <div className="pt-dm-rsvp">
            <span>Departments</span>
            <DeptTicks big x={tagged} onTag={onTag ? (it, depts) => { setTagged({ ...it, depts, tagged: true }); onTag(it, depts); } : null} />
          </div>
        )}
        {e?.invited && (
          <div className="pt-dm-rsvp">
            <span>Going?</span>
            {(['accepted', 'tentative', 'declined'] as const).map((v) => (
              <button key={v} type="button" className="pt-print-btn" aria-pressed={e.response === v} disabled={busy || !canWrite || previewing} onClick={() => rsvp(v)}>
                {v === 'accepted' ? 'Yes' : v === 'tentative' ? 'Maybe' : 'No'}
              </button>
            ))}
          </div>
        )}
        {!canWrite && !previewing && <p className="pt-sn-meta">Sign out and sign back in once to change your calendar from here.</p>}
        {previewing && <p className="pt-sn-meta">Preview is view only.</p>}
        {err && <p className="pt-note-err" role="alert">{err}</p>}
        <div className="pt-dm-modal-f">
          {e?.htmlLink && <a className="pt-dm-link" href={e.htmlLink} target="_blank" rel="noopener noreferrer">Open in Google Calendar</a>}
          {e?.meetUrl && <a className="pt-dm-join" href={e.meetUrl} target="_blank" rel="noopener noreferrer">Join</a>}
          <span style={{ flex: 1 }} />
          {editable && !isNew && <button type="button" className="pt-print-btn pt-dm-del" disabled={busy} onClick={del}>Delete</button>}
          {editable && <button type="button" className="pt-print-btn pt-dm-save" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save'}</button>}
        </div>
      </div>
    </div>
  );
}
