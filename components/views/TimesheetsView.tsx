'use client';

import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import useSWR from 'swr';
import * as d3 from 'd3';
import { columnOf, periodFor, todayYmd, type PeriodKind } from '@/lib/period';
import type { TimesheetAnswer, TimesheetEntry } from '@/lib/types';
import PeriodPicker from '../PeriodPicker';

// Timesheets (Tier 3, Dec 8, 2026), built like the Sanad page (Aldeeri's
// standing rule): a departments row first, a department's projects only once
// it is picked, tier-style squares with the pick strong and the rest faded,
// your own hours when nothing is picked (plus "My hours only"), a click on a
// project filters to it, and compact person cards. Who sees whose hours is
// decided on the server (lib/server/timesheets.ts).

const fmt1 = d3.format(',.1f');
const fmtHours = (h: number) => (h >= 100 ? d3.format(',.0f')(h) : fmt1(h).replace(/\.0$/, ''));
const fmtMoney = d3.format('$,.0f');
const cssVars = (v: Record<string, string>) => v as CSSProperties;

const getJson = async <T,>(url: string): Promise<T> => {
  const res = await fetch(url);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((body as { error?: string }).error || 'Could not load.');
  return body as T;
};

const DEPT_ORDER = ['HD', 'BS', 'UC', 'VN', 'OP', 'SK', 'Other'];
const DEPT_NAMES: Record<string, string> = {
  HD: 'Development', BS: 'Design', UC: 'Construction', VN: 'Ventures', OP: 'Operations', SK: 'Property management', Other: 'No department',
};
const DEPT_COLORS: Record<string, string> = {
  HD: 'var(--dept-hd)', BS: 'var(--dept-bs)', UC: 'var(--dept-uc)', VN: 'var(--dept-hd)', OP: 'var(--dept-op)', SK: '#800020', Other: 'var(--dept-none)',
};
const deptColor = (d: string) => DEPT_COLORS[d] || 'var(--dept-none)';

/** 48px square label for a Zoho project: "HD744BRO-Main" → 744 / Bro; "OP-J26-Weekly Meeting" → WM / Weekly. */
function shortCode(name: string): { code: string; sub: string } {
  const j26 = name.match(/-J26-(.+)$/i);
  const text = j26 ? j26[1] : name.replace(/^[A-Za-z]{2}O?(?=\d)/, '').replace(/^[A-Za-z]{2}[-\s]+/, '');
  const seg = text.split('-')[0].trim();
  const m = seg.match(/^(\d+)([A-Za-z]*)/);
  if (m) return { code: m[1].slice(0, 4), sub: m[2] ? m[2].charAt(0).toUpperCase() + m[2].slice(1).toLowerCase() : '' };
  const words = text.replace(/[^A-Za-z0-9 ]/g, ' ').split(/\s+/).filter(Boolean);
  if (!words.length) return { code: '?', sub: '' };
  const code = words.length > 1 ? words.map((w) => w[0]).join('').slice(0, 3) : words[0].slice(0, 3);
  return { code: code.toUpperCase(), sub: words[0] };
}

type Line = { key: string; project_id: string; project: string; dept: string; task: string; hours: number; nonBillable: number };
type Person = { name: string; mine: boolean; hours: number; value: number; hasValue: boolean; cols: number[]; lines: Line[] };

export default function TimesheetsView() {
  const [kind, setKind] = useState<PeriodKind>('weeks');
  const [anchor, setAnchor] = useState(todayYmd);
  const [dept, setDept] = useState<string | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  const [mineOnly, setMineOnly] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const period = useMemo(() => periodFor(kind, anchor), [kind, anchor]);
  const today = todayYmd();

  // The project row pops in once when a department opens, as on the Sanad page.
  const [popping, setPopping] = useState(false);
  useEffect(() => {
    if (!dept) return;
    setPopping(true);
    const t = window.setTimeout(() => setPopping(false), 700);
    return () => window.clearTimeout(t);
  }, [dept]);

  const { data, error, isLoading } = useSWR<TimesheetAnswer>(
    `/api/timesheets?from=${period.from}&to=${period.to}`, getJson,
    { revalidateOnFocus: false, keepPreviousData: true },
  );
  const entries = useMemo(() => (data ? data.entries : []), [data]);
  const fresh = !!data && data.from === period.from && data.to === period.to;

  const deptHours = useMemo(() => {
    const m = new Map<string, number>();
    entries.forEach((e) => m.set(e.dept, (m.get(e.dept) || 0) + e.hours));
    return m;
  }, [entries]);
  const depts = DEPT_ORDER.filter((d) => deptHours.has(d) || ['HD', 'BS', 'UC'].includes(d));

  const projects = useMemo(() => {
    if (!dept) return [];
    const m = new Map<string, { id: string; name: string; hours: number }>();
    entries.filter((e) => e.dept === dept).forEach((e) => {
      const p = m.get(e.project_id) || { id: e.project_id, name: e.project, hours: 0 };
      p.hours += e.hours;
      m.set(e.project_id, p);
    });
    return [...m.values()].sort((a, b) => b.hours - a.hours);
  }, [entries, dept]);

  // What the cards show: nothing picked = your own hours; a department = its
  // hours (everyone's the server lets you see); a project = just that project.
  const shown: TimesheetEntry[] = useMemo(() => entries.filter((e) => {
    if (!dept) return e.mine;
    if (e.dept !== dept) return false;
    if (sel && e.project_id !== sel) return false;
    return mineOnly ? e.mine : true;
  }), [entries, dept, sel, mineOnly]);

  const people: Person[] = useMemo(() => {
    const m = new Map<string, Person>();
    const lines = new Map<string, Line>();
    shown.forEach((e) => {
      const p = m.get(e.person) || { name: e.person, mine: e.mine, hours: 0, value: 0, hasValue: false, cols: period.columns.map(() => 0), lines: [] };
      p.hours += e.hours;
      if (e.value != null) { p.value += e.value; p.hasValue = true; }
      const i = columnOf(period, e.date);
      if (i >= 0) p.cols[i] += e.hours;
      m.set(e.person, p);
      const k = e.person + '|' + e.project_id + '|' + e.task_id;
      let l = lines.get(k);
      if (!l) {
        l = { key: k, project_id: e.project_id, project: e.project, dept: e.dept, task: e.task || 'Task', hours: 0, nonBillable: 0 };
        lines.set(k, l);
        p.lines.push(l);
      }
      l.hours += e.hours;
      if (!e.billable) l.nonBillable += e.hours;
    });
    const out = [...m.values()];
    out.forEach((p) => p.lines.sort((a, b) => b.hours - a.hours));
    return out.sort((a, b) => (a.mine === b.mine ? b.hours - a.hours : a.mine ? -1 : 1));
  }, [shown, period]);

  const total = d3.sum(shown, (e) => e.hours);
  const nonBillable = d3.sum(shown.filter((e) => !e.billable), (e) => e.hours);
  const value = d3.sum(shown, (e) => e.value || 0);
  const showValue = !!data?.showValue;
  const selProject = sel ? projects.find((p) => p.id === sel) : null;

  const pickDept = (d: string) => { setSel(null); setDept((x) => (x === d ? null : d)); };
  const pickProject = (id: string) => setSel((x) => (x === id ? null : id));
  const scopeLabel = !dept ? 'your hours' : `${dept} · ${selProject ? selProject.name : 'all projects'}`;
  const hint = !dept
    ? data?.scope === 'own' ? 'Your own logged hours.' : 'Your own hours. Pick a department to see the team’s.'
    : `${DEPT_NAMES[dept] || dept} (${dept}): pick a project to see only its hours.`;

  return (
    <section className="pt-card pt-sn pt-ts-sn">
      {error && !data && <p className="pt-empty">{error instanceof Error ? error.message : 'Could not load timesheets.'}</p>}
      <div className="pt-ts-top">
        <div className={'pt-sn-row1' + (dept ? ' pt-sn-has-pick' : '')} role="tablist" aria-label="Departments">
          {depts.map((d) => {
            const h = deptHours.get(d) || 0;
            return (
              <button key={d} type="button" role="tab" aria-selected={dept === d}
                style={cssVars({ '--hub': deptColor(d) })}
                className={'pt-sn-hub-tag' + (d.length > 3 ? ' pt-sn-hub-tag-long' : '') + (dept === d ? ' pt-sn-hub-tag-on' : '')}
                title={`${DEPT_NAMES[d] || d}: ${fmt1(h)} hours`}
                onClick={() => pickDept(d)}
                onMouseEnter={() => setStatus(`${DEPT_NAMES[d] || d} (${d}): ${fmt1(h)} hours in ${period.label}`)}
                onMouseLeave={() => setStatus(null)}>
                {d === 'Other' ? '—' : d}
                {h > 0 && <span className="pt-sn-badge pt-ts-badge">{fmtHours(h)}</span>}
              </button>
            );
          })}
        </div>
        <PeriodPicker kind={kind} anchor={anchor} kinds={['weeks', 'months']} onChange={(k, a) => { setKind(k); setAnchor(a); }} />
      </div>
      {dept && (
        <div key={dept} className={'pt-sn-row2' + (popping ? ' pt-sn-row2-in' : '') + (sel ? ' pt-sn-has-pick' : '')} style={cssVars({ '--hub': deptColor(dept) })} role="tablist" aria-label={`${dept} projects`}>
          {projects.length === 0 && <span className="pt-sn-none">No hours logged in {dept} for {period.label}.</span>}
          {projects.map((p, i) => {
            const sc = shortCode(p.name);
            return (
              <div key={p.id} role="tab" tabIndex={0} aria-selected={sel === p.id}
                className={'pt-sn-proj' + (sel === p.id ? ' pt-sn-sel' : '')}
                style={cssVars({ '--i': String(i) })}
                title={`${p.name}: ${fmt1(p.hours)} hours`}
                onClick={() => pickProject(p.id)}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pickProject(p.id); } }}
                onMouseEnter={() => setStatus(`${p.name}: ${fmt1(p.hours)} hours`)}
                onMouseLeave={() => setStatus(null)}>
                <span className="pt-sn-proj-code">{sc.code}</span>
                {sc.sub && <span className="pt-sn-proj-sub">{sc.sub}</span>}
                <span className="pt-sn-badge pt-ts-badge">{fmtHours(p.hours)}</span>
              </div>
            );
          })}
        </div>
      )}
      <div className="pt-sn-status" aria-live="polite">{status || hint}</div>

      <div className="pt-sn-current">
        <div className="pt-sn-inbox-head">
          Hours <span className="pt-sn-count pt-ts-count">{fresh || !isLoading ? fmtHours(total) : '…'}</span>
          <span className="pt-sn-meta" style={{ textTransform: 'none', letterSpacing: 0 }}>
            {scopeLabel} · {period.label}
            {nonBillable > 0 ? ` · ${fmtHours(nonBillable)} non-billable` : ''}
            {showValue && value > 0 ? ` · ${fmtMoney(value)} billable value` : ''}
          </span>
          <span className="pt-sn-spacer" />
          {dept && data?.scope !== 'own' && (
            <button type="button" className={'pt-sn-chip' + (mineOnly ? ' pt-sn-chip-go' : '')} aria-pressed={mineOnly} onClick={() => setMineOnly((v) => !v)}>
              {mineOnly ? '✓ ' : ''}My hours only
            </button>
          )}
          {dept && <button type="button" className="pt-sn-chip" onClick={() => { setSel(null); setDept(null); }}>Back to mine</button>}
        </div>
        {!data && !error && <p className="pt-sn-none">Loading hours from Zoho…</p>}
        {data && fresh && people.length === 0 && (
          <p className="pt-sn-none">
            {!dept ? `You have no hours logged in Zoho for ${period.label}.${data.scope === 'own' ? '' : ' Pick a department to see the team’s.'}` : mineOnly ? 'None of your hours here.' : 'No hours logged here.'}
          </p>
        )}
        <div className={'pt-sn-people' + (data && !fresh ? ' pt-ts-stale' : '')}>
          {people.map((pp) => (
            <div key={pp.name} className={'pt-sn-person' + (pp.mine ? ' pt-sn-person-me' : '')}>
              <div className="pt-sn-person-head">
                <strong>{pp.name}</strong>
                <span className="pt-sn-n">{fmtHours(pp.hours)} h</span>
                <span className="pt-sn-spacer" />
                {showValue && pp.hasValue && <span className="pt-sn-meta">{fmtMoney(pp.value)}</span>}
              </div>
              <div className="pt-ts-days" style={cssVars({ '--n': String(period.columns.length) })}>
                {period.columns.map((c, i) => (
                  <span key={c.key} className={'pt-ts-day' + (pp.cols[i] ? ' pt-ts-day-on' : '') + (c.from <= today && today <= c.to ? ' pt-ts-day-today' : '')}
                    title={`${kind === 'weeks' ? 'Week of ' + c.label : c.label}: ${fmt1(pp.cols[i])} h`}>
                    <span className="pt-ts-day-l">{kind === 'weeks' ? c.from.slice(5).replace(/^0/, '').replace('-0', '/').replace('-', '/') : c.label}</span>
                    <span className="pt-ts-day-h">{pp.cols[i] ? (pp.cols[i] >= 10 ? String(Math.round(pp.cols[i])) : fmtHours(pp.cols[i])) : '·'}</span>
                  </span>
                ))}
              </div>
              <div className="pt-sn-person-list">
                {pp.lines.map((l) => (
                  <div key={l.key} className="pt-sn-ptask" title={`${l.task}\n${l.project}${l.nonBillable ? `\n${fmt1(l.nonBillable)} h non-billable` : ''}`}>
                    {!sel && <span className="pt-sn-ptag" style={cssVars({ '--hub': deptColor(l.dept) })}>{shortCode(l.project).code}</span>}
                    <span className="pt-sn-task-text">{l.task}</span>
                    <span className={'pt-sn-pdue' + (l.nonBillable >= l.hours ? ' pt-ts-nb' : '')}>{fmtHours(l.hours)} h</span>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
        {data && data.failed.length > 0 && (
          <p className="pt-sn-none">Couldn’t read time logs for {data.failed.join(', ')}, so their hours are missing.</p>
        )}
        {data?.source === 'sample' && <p className="pt-sn-none">Sample data: Zoho isn’t connected here.</p>}
      </div>
    </section>
  );
}
