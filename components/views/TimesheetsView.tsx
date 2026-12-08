'use client';

import { Fragment, useMemo, useState } from 'react';
import useSWR from 'swr';
import * as d3 from 'd3';
import { COLORS } from '@/lib/rules';
import { columnOf, periodFor, todayYmd, type Period, type PeriodKind } from '@/lib/period';
import type { TimesheetAnswer, TimesheetEntry } from '@/lib/types';
import PeriodPicker from '../PeriodPicker';

// Timesheets (Tier 3, Dec 8, 2026): logged Zoho hours for a week or a month,
// by person or by project, each row opening to the next level down
// (person → project → task, or project → person → task). Who sees whose
// hours is decided on the server (lib/server/timesheets.ts).

const fmt1 = d3.format(',.1f');
const fmtMoney = d3.format('$,.0f');

const getJson = async <T,>(url: string): Promise<T> => {
  const res = await fetch(url);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((body as { error?: string }).error || 'Could not load.');
  return body as T;
};

type By = 'person' | 'project';
interface Node {
  id: string;
  label: string;
  cols: number[];
  total: number;
  nonBillable: number;
  value: number;
  hasValue: boolean;
  children: Node[];
}

const LEVELS: Record<By, ((e: TimesheetEntry) => [string, string])[]> = {
  person: [(e) => [e.person, e.person], (e) => [e.project_id, e.project], (e) => [e.task_id, e.task || 'Task']],
  project: [(e) => [e.project_id, e.project], (e) => [e.person, e.person], (e) => [e.task_id, e.task || 'Task']],
};

function build(entries: TimesheetEntry[], p: Period, levels: ((e: TimesheetEntry) => [string, string])[], prefix = ''): Node[] {
  if (!levels.length) return [];
  const [keyOf, ...rest] = levels;
  const groups = new Map<string, { label: string; items: TimesheetEntry[] }>();
  entries.forEach((e) => {
    const [k, label] = keyOf(e);
    const g = groups.get(k) || { label, items: [] };
    g.items.push(e);
    groups.set(k, g);
  });
  return [...groups.entries()]
    .map(([k, g]) => {
      const cols = p.columns.map(() => 0);
      let total = 0, nonBillable = 0, value = 0, hasValue = false;
      g.items.forEach((e) => {
        const i = columnOf(p, e.date);
        if (i >= 0) cols[i] += e.hours;
        total += e.hours;
        if (!e.billable) nonBillable += e.hours;
        if (e.value != null) { value += e.value; hasValue = true; }
      });
      const id = prefix + '/' + k;
      return { id, label: g.label, cols, total, nonBillable, value, hasValue, children: build(g.items, p, rest, id) };
    })
    .sort((a, b) => b.total - a.total || a.label.localeCompare(b.label));
}

const SCOPE_TEXT: Record<TimesheetAnswer['scope'], string> = {
  all: 'Every project. Value is hours × each person’s billable rate on that project.',
  projects: 'The projects in your departments and your listed projects.',
  own: 'Your own logged hours.',
};

export default function TimesheetsView() {
  const [kind, setKind] = useState<PeriodKind>('week');
  const [anchor, setAnchor] = useState(todayYmd);
  const [by, setBy] = useState<By>('person');
  const [open, setOpen] = useState<Set<string>>(new Set());
  const period = useMemo(() => periodFor(kind, anchor), [kind, anchor]);
  const today = todayYmd();

  const { data, error, isLoading } = useSWR<TimesheetAnswer>(
    `/api/timesheets?from=${period.from}&to=${period.to}`, getJson,
    { revalidateOnFocus: false, keepPreviousData: true },
  );
  const fresh = data && data.from === period.from && data.to === period.to;
  const entries = useMemo(() => (data ? data.entries : []), [data]);
  const tree = useMemo(() => build(entries, period, LEVELS[by]), [entries, period, by]);
  const showValue = !!data?.showValue;

  const total = d3.sum(entries, (e) => e.hours);
  const nonBillable = d3.sum(entries.filter((e) => !e.billable), (e) => e.hours);
  const value = d3.sum(entries, (e) => e.value || 0);
  const people = new Set(entries.map((e) => e.person)).size;
  const projectCount = new Set(entries.map((e) => e.project_id)).size;
  const colTotals = period.columns.map((_, i) => d3.sum(tree, (n) => n.cols[i]));
  const max = d3.max(tree, (n) => n.total) || 0;

  const toggle = (id: string) => setOpen((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const changePeriod = (k: PeriodKind, a: string) => { setKind(k); setAnchor(a); };

  const renderRows = (nodes: Node[], depth: number): React.ReactNode =>
    nodes.map((n) => {
      const canOpen = n.children.length > 0;
      const isOpen = open.has(n.id);
      return (
        <Fragment key={n.id}>
          <tr className={'pt-ts-row pt-ts-depth-' + depth + (canOpen ? ' pt-ts-openable' : '')}
            onClick={canOpen ? () => toggle(n.id) : undefined}
            aria-expanded={canOpen ? isOpen : undefined}>
            <td className="pt-ts-name" style={{ paddingLeft: 8 + depth * 18 }}>
              {canOpen ? (
                <svg className={'pt-ts-chev' + (isOpen ? ' pt-ts-chev-open' : '')} viewBox="0 0 16 16" aria-hidden="true"><path d="M6 4l4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
              ) : <span className="pt-ts-chev" aria-hidden="true" />}
              {n.label}
            </td>
            {n.cols.map((h, i) => (
              <td key={i} className={'pt-num pt-ts-cell' + (period.columns[i].from <= today && today <= period.columns[i].to ? ' pt-ts-today' : '')}>
                {h ? fmt1(h) : <span className="pt-ts-zero">·</span>}
              </td>
            ))}
            <td className="pt-num pt-ts-total">
              {depth === 0 && <span className="pt-hbar" style={{ width: max ? (48 * n.total) / max : 0, background: COLORS[0] }} />}
              {fmt1(n.total)}
            </td>
            <td className="pt-num pt-ts-muted">{n.nonBillable ? fmt1(n.nonBillable) : '—'}</td>
            {showValue && <td className="pt-num">{n.hasValue ? fmtMoney(n.value) : '—'}</td>}
          </tr>
          {isOpen && renderRows(n.children, depth + 1)}
        </Fragment>
      );
    });

  let body: React.ReactNode;
  if (error && !data) body = <div className="pt-empty">{error instanceof Error ? error.message : 'Could not load timesheets.'}</div>;
  else if (!data) body = <div className="dash-skeleton" style={{ minHeight: 220 }} />;
  else if (!tree.length) body = <div className="pt-empty">{fresh ? `No hours were logged in Zoho for ${period.label}.` : 'Loading…'}</div>;
  else {
    body = (
      <div className="pt-table-wrap">
        <table className="pt-table pt-ts-table">
          <thead>
            <tr>
              <th>{by === 'person' ? 'Person → project → task' : 'Project → person → task'}</th>
              {period.columns.map((c) => (
                <th key={c.key} className={'pt-num' + (c.from <= today && today <= c.to ? ' pt-ts-today' : '')}>{c.label}</th>
              ))}
              <th className="pt-num">Total</th>
              <th className="pt-num" title="Hours logged as non-billable in Zoho">Non-billable</th>
              {showValue && <th className="pt-num" title="Hours × billable rate">Billable value</th>}
            </tr>
          </thead>
          <tbody>{renderRows(tree, 0)}</tbody>
          <tfoot>
            <tr>
              <td><strong>Total</strong></td>
              {colTotals.map((h, i) => <td key={i} className="pt-num"><strong>{h ? fmt1(h) : '·'}</strong></td>)}
              <td className="pt-num"><strong>{fmt1(total)}</strong></td>
              <td className="pt-num"><strong>{nonBillable ? fmt1(nonBillable) : '—'}</strong></td>
              {showValue && <td className="pt-num"><strong>{value ? fmtMoney(value) : '—'}</strong></td>}
            </tr>
          </tfoot>
        </table>
      </div>
    );
  }

  const loadingNew = !!data && !fresh && isLoading;

  return (
    <div className="pt-ts">
      <div className="pt-ts-head">
        <h2 className="pt-h2">Timesheets</h2>
        <PeriodPicker kind={kind} anchor={anchor} onChange={changePeriod} />
        <div className="pt-period-kinds" role="tablist" aria-label="Group by">
          {(['person', 'project'] as By[]).map((b) => (
            <button key={b} type="button" role="tab" aria-selected={by === b}
              className={'pt-period-kind' + (by === b ? ' pt-period-kind-on' : '')}
              onClick={() => { setBy(b); setOpen(new Set()); }}>{b === 'person' ? 'By person' : 'By project'}</button>
          ))}
        </div>
      </div>
      <p className="pt-sub">
        Hours logged in Zoho Projects, billable and non-billable. {data ? SCOPE_TEXT[data.scope] : ''}
        {data?.source === 'sample' ? ' Sample data: Zoho isn’t connected here.' : ''}
      </p>
      <div className="pt-welcome-stats pt-ts-stats">
        <div className="pt-card"><div className="pt-tile-value">{data ? fmt1(total) : '—'}</div><div className="pt-tile-label">hours logged</div></div>
        <div className="pt-card"><div className="pt-tile-value">{data ? fmt1(total - nonBillable) : '—'}</div><div className="pt-tile-label">billable hours</div></div>
        <div className="pt-card"><div className="pt-tile-value">{data ? people : '—'}</div><div className="pt-tile-label">{people === 1 ? 'person' : 'people'}</div></div>
        <div className="pt-card"><div className="pt-tile-value">{data ? projectCount : '—'}</div><div className="pt-tile-label">{projectCount === 1 ? 'project' : 'projects'}</div></div>
        {showValue && <div className="pt-card"><div className="pt-tile-value">{value ? fmtMoney(value) : '—'}</div><div className="pt-tile-label">billable value</div></div>}
      </div>
      <section className="pt-card" style={loadingNew ? { opacity: 0.55 } : undefined}>
        {body}
        {data && data.failed.length > 0 && (
          <div className="pt-empty">Couldn’t read time logs for {data.failed.join(', ')}, so their hours are missing.</div>
        )}
        {data && tree.length > 0 && <div className="pt-empty">Click a row to open it.</div>}
      </section>
    </div>
  );
}
