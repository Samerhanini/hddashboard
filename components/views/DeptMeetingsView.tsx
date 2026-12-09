'use client';

import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { useMyMeetings } from '@/lib/hooks';
import { bldgOf, deptFamilyProjects, portfolioMatches, primaryDept } from '@/lib/rules';
import type { Dept, MyMeetingEvent, ProjectRow } from '@/lib/types';
import { useDashboard } from '../DashboardContext';
import AgendaBoard, { squareLabel } from './AgendaBoard';

// The Tier 3 Meetings page (Dec 9, 2026, Aldeeri): a department dashboard. The
// department is the one picked in Tier 1. Two tabs at the top:
//  - Agenda: the department's project squares; pick one to see its topic board
//    (Sanad card + topic cards, each opens full width).
//  - Meetings: the meetings on your own Google Calendar, a week at a time, as
//    cards in day columns; the department's meetings by default.

type Tab = 'agenda' | 'meetings';
const TAB_KEY = 'pt-dept-meetings-tab';
const cssVars = (v: Record<string, string>) => v as CSSProperties;

const DEPT_INFO: Record<string, { code: string; color: string; name: string }> = {
  HD: { code: 'HD', color: 'var(--dept-hd)', name: 'Development' },
  BS: { code: 'BS', color: 'var(--dept-bs)', name: 'Brick Studios (design)' },
  UC: { code: 'UC', color: 'var(--dept-uc)', name: 'UrbanCore (construction)' },
  HC: { code: 'VN', color: '#5b7083', name: 'Ventures' },
  OP: { code: 'OP', color: 'var(--dept-op)', name: 'Operations' },
};

const localDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
/** Monday of the week holding d (local time). */
const mondayOf = (d: Date) => addDays(d, -((d.getDay() + 6) % 7));
const MO = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DOW = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const fmtTime = (d: Date) => d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }).replace(/\s?([AP])M/i, (_, a: string) => a.toLowerCase() + 'm');

export default function DeptMeetingsView() {
  const { dept, section, projects, hidden, portfolio, preview } = useDashboard();
  const d: Dept = primaryDept(dept);
  const info = DEPT_INFO[d] || DEPT_INFO.HD;
  const [tab, setTab] = useState<Tab>('agenda');
  useEffect(() => { try { if (localStorage.getItem(TAB_KEY) === 'meetings') setTab('meetings'); } catch { /* storage off */ } }, []);
  const pickTab = (t: Tab) => { setTab(t); try { localStorage.setItem(TAB_KEY, t); } catch { /* storage off */ } };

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
          <span className="pt-sn-meta">{section === 'home' ? 'Pick a department in the top row on the left' : 'Department dashboard'}</span>
        </div>
        <div className="pt-dm-tabs" role="tablist" aria-label="Meetings page">
          <button type="button" role="tab" aria-selected={tab === 'agenda'} className={'pt-dm-tab' + (tab === 'agenda' ? ' pt-dm-tab-on' : '')} onClick={() => pickTab('agenda')}>Agenda</button>
          <button type="button" role="tab" aria-selected={tab === 'meetings'} className={'pt-dm-tab' + (tab === 'meetings' ? ' pt-dm-tab-on' : '')} onClick={() => pickTab('meetings')}>Meetings</button>
        </div>
      </div>

      {tab === 'agenda' ? (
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
      ) : (
        <MeetingsWeek code={info.code} deptProjects={deptProjects} previewing={!!preview} />
      )}
    </section>
  );
}

/** A meeting's project in this department: the title starts with the department code, or names one of its buildings. */
function matchProject(title: string, code: string, deptProjects: ProjectRow[]): { hit: boolean; project: ProjectRow | null } {
  const t = ` ${title.toLowerCase()} `;
  for (const p of deptProjects) {
    const b = bldgOf(p.name).toLowerCase();
    if (b === 'none' || b.length < 3) continue;
    const re = new RegExp(`(^|[^a-z0-9])${b.replace(/[^a-z0-9 ]/g, '')}([^a-z0-9]|$)`);
    if (re.test(t)) return { hit: true, project: p };
  }
  return { hit: new RegExp(`^\\s*${code}(?![a-z])`, 'i').test(title), project: null };
}

function MeetingsWeek({ code, deptProjects, previewing }: { code: string; deptProjects: ProjectRow[]; previewing: boolean }) {
  const [monday, setMonday] = useState(() => mondayOf(new Date()));
  const [deptOnly, setDeptOnly] = useState(true);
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
        const m = matchProject(e.summary, code, deptProjects);
        return { e, start, end, day: localDay(start), ...m };
      })
      .filter((x) => !Number.isNaN(x.start.getTime()) && x.day >= first && x.day <= last)
      .sort((a, b) => Number(b.e.allDay) - Number(a.e.allDay) || a.start.getTime() - b.start.getTime());
  }, [s.status, s.data, days, code, deptProjects]);
  const shown = deptOnly ? all.filter((x) => x.hit) : all;
  const otherN = all.length - all.filter((x) => x.hit).length;

  const lastDay = days[6];
  const range = `${MO[days[0].getMonth()]} ${days[0].getDate()} – ${lastDay.getMonth() !== days[0].getMonth() ? MO[lastDay.getMonth()] + ' ' : ''}${lastDay.getDate()}, ${lastDay.getFullYear()}`;
  const thisWeek = localDay(monday) === localDay(mondayOf(new Date()));

  return (
    <div className="pt-dm-week">
      <div className="pt-ag2-bar">
        <button type="button" className="pt-print-btn" aria-label="Previous week" onClick={() => setMonday((m) => addDays(m, -7))}>‹</button>
        <span className="pt-ag2-h">{range}</span>
        <button type="button" className="pt-print-btn" aria-label="Next week" onClick={() => setMonday((m) => addDays(m, 7))}>›</button>
        {!thisWeek && <button type="button" className="pt-print-btn" onClick={() => setMonday(mondayOf(new Date()))}>This week</button>}
        <span className="pt-ag2-cnt" style={{ background: 'var(--hub)' }}>{shown.length}</span>
        <span className="pt-sn-spacer" style={{ flex: 1 }} />
        <button type="button" className="pt-print-btn" aria-pressed={deptOnly} onClick={() => setDeptOnly(true)}>{code} meetings</button>
        <button type="button" className="pt-print-btn" aria-pressed={!deptOnly} onClick={() => setDeptOnly(false)}>All my meetings</button>
      </div>
      <p className="pt-ag2-legend">
        Meetings on your Google Calendar that you haven’t declined.{deptOnly ? ` ${code} meetings = the title starts with ${code} or names one of its projects.` : ''}
        {deptOnly && otherN > 0 && <> <button type="button" className="pt-dm-link" onClick={() => setDeptOnly(false)}>{otherN} other meeting{otherN === 1 ? '' : 's'} this week</button></>}
        {previewing && ' Preview shows your own calendar, not the previewed person’s.'}
      </p>
      {s.status === 'error' && <div className="pt-empty">Couldn’t load your calendar. {s.message || ''}</div>}
      {s.status === 'ok' && s.source === 'unavailable' && (
        <div className="pt-empty">The dashboard can’t read your calendar yet. Sign out and sign back in once to allow it.</div>
      )}
      <div className={'pt-dm-cal' + (s.status === 'loading' || s.status === 'idle' ? ' dash-skeleton' : '')}>
        {days.map((day, i) => {
          const key = localDay(day);
          const list = shown.filter((x) => x.day === key);
          return (
            <div key={key} className={'pt-dm-day' + (key === today ? ' pt-dm-today' : '') + (key < today ? ' pt-dm-past' : '') + (i >= 5 ? ' pt-dm-weekend' : '')}>
              <div className="pt-dm-day-h"><span>{DOW[i]}</span><b>{day.getDate()}</b></div>
              {list.length === 0 && s.status === 'ok' && <div className="pt-dm-none">—</div>}
              {list.map(({ e, start, end, project, hit }) => (
                <MeetingCard key={e.id} e={e} start={start} end={end} project={project} hit={hit} over={end.getTime() < now} />
              ))}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function MeetingCard({ e, start, end, project, hit, over }: { e: MyMeetingEvent; start: Date; end: Date; project: ProjectRow | null; hit: boolean; over: boolean }) {
  const sc = project ? squareLabel(project.name) : null;
  const answer = e.response === 'needsAction' ? 'Not answered' : e.response === 'tentative' ? 'Maybe' : '';
  return (
    <div className={'pt-dm-meet' + (hit ? ' pt-dm-hit' : '') + (over ? ' pt-dm-over' : '')} title={`${e.summary}${e.location ? '\n' + e.location : ''}${e.organizer ? '\nOrganizer: ' + e.organizer : ''}`}>
      <div className="pt-dm-time">{e.allDay ? 'All day' : `${fmtTime(start)} – ${fmtTime(end)}`}</div>
      {e.htmlLink
        ? <a className="pt-dm-mt" href={e.htmlLink} target="_blank" rel="noopener noreferrer">{e.summary}</a>
        : <span className="pt-dm-mt">{e.summary}</span>}
      <div className="pt-dm-meta">
        {sc && <span className="pt-dm-tag" title={project!.name}>{sc.code}</span>}
        <span>{e.attendees} {e.attendees === 1 ? 'person' : 'people'}</span>
        {e.organizer && <span>· {e.organizer}</span>}
        {answer && <span className="pt-dm-ans">{answer}</span>}
        {e.meetUrl && !over && <a className="pt-dm-join" href={e.meetUrl} target="_blank" rel="noopener noreferrer">Join</a>}
      </div>
    </div>
  );
}
