'use client';

import { useMemo, useState } from 'react';
import { useAfWorkOrders, usePropertyPortfolios } from '@/lib/hooks';
import { useDashboard } from '../DashboardContext';

// Work Orders — from the AppFolio Work Order report (all statuses except
// Canceled, all time). Open by default; completed work orders are capped at
// the 200 most recent so the table stays usable. Filtered by the selected
// portfolio and the sidebar-picked property, like the Overview table.

const OPEN = new Set(['New', 'Estimate Requested', 'Estimated', 'Assigned', 'Scheduled', 'Waiting', 'Work Done', 'Ready to Bill']);

function parseDate(d: string): number {
  const t = Date.parse(d);
  return Number.isNaN(t) ? 0 : t;
}

type Filter = 'open' | 'completed' | 'all';

export default function SkWorkOrdersView() {
  const { portfolio, selectedProperty } = useDashboard();
  const wo = useAfWorkOrders();
  const pp = usePropertyPortfolios();
  const [filter, setFilter] = useState<Filter>('open');

  const portfolioByProperty = useMemo(() => {
    const m = new Map<string, string>();
    for (const r of pp.data) m.set(r.property.toUpperCase(), r.portfolio);
    return m;
  }, [pp.data]);

  const rows = useMemo(() => {
    const inScope = wo.data.filter((r) => {
      if (selectedProperty && r.property !== selectedProperty) return false;
      if (portfolio && (portfolioByProperty.get(r.property.toUpperCase()) || '') !== portfolio) return false;
      return true;
    });
    const open = inScope.filter((r) => OPEN.has(r.status)).sort((a, b) => parseDate(a.created_at) - parseDate(b.created_at));
    const completed = inScope
      .filter((r) => !OPEN.has(r.status))
      .sort((a, b) => parseDate(b.completed_on) - parseDate(a.completed_on));
    return { open, completed, all: inScope };
  }, [wo.data, portfolio, portfolioByProperty, selectedProperty]);

  const shown = useMemo(() => {
    if (filter === 'open') return rows.open;
    if (filter === 'completed') return rows.completed.slice(0, 200);
    return rows.all;
  }, [filter, rows]);

  const urgentOpen = rows.open.filter((r) => r.priority === 'Urgent').length;

  const loading = wo.status === 'loading';
  const error = wo.status === 'error';

  return (
    <div>
      <h2 className="pt-h2">Work Orders</h2>
      <p className="pt-sub">
        {rows.open.length} open · {rows.completed.length} completed
        {urgentOpen > 0 ? ` · ${urgentOpen} urgent open` : ''}
        {wo.asOf ? ` · Snapshot as of ${wo.asOf}` : ''}
        {portfolio ? ` · ${portfolio}` : ''}
        {selectedProperty ? ` · ${selectedProperty}` : ''}
      </p>
      <div className="pt-cat-bar" role="tablist" aria-label="Work order filter">
        {([
          ['open', `Open (${rows.open.length})`],
          ['completed', `Completed (${rows.completed.length})`],
          ['all', `All (${rows.all.length})`],
        ] as [Filter, string][]).map(([f, label]) => (
          <button key={f} type="button" role="tab" aria-selected={filter === f}
            className={'pt-cat' + (filter === f ? ' pt-cat-on' : '')} onClick={() => setFilter(f)}>
            {label}
          </button>
        ))}
      </div>
      {loading && <p className="pt-empty">Loading work orders…</p>}
      {error && <p className="pt-empty">Couldn&rsquo;t load work orders from AppFolio.</p>}
      {!loading && !error && shown.length === 0 && <p className="pt-empty">No work orders in this selection.</p>}
      {!loading && !error && shown.length > 0 && (
        <>
          {filter === 'completed' && rows.completed.length > 200 && (
            <p className="pt-sub">Showing the 200 most recent completed work orders of {rows.completed.length}.</p>
          )}
          <div className="pt-table-wrap">
            <table className="pt-table">
              <thead>
                <tr>
                  <th>Property</th>
                  <th>Unit</th>
                  <th>Job</th>
                  <th>Priority</th>
                  <th>Status</th>
                  <th>Created</th>
                  <th>Scheduled</th>
                  <th>Completed</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((r, i) => (
                  <tr key={i}>
                    <td>{r.property}</td>
                    <td>{r.unit || '—'}</td>
                    <td>{r.job}</td>
                    <td className={r.priority === 'Urgent' ? 'pt-wo-urgent' : ''}>{r.priority}</td>
                    <td>{r.status}</td>
                    <td>{r.created_at || '—'}</td>
                    <td>{r.scheduled_start || '—'}</td>
                    <td>{r.completed_on || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
