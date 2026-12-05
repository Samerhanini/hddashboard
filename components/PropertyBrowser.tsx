'use client';

import { useMemo } from 'react';
import { useAfLoans, useAfSpend, usePropertyPortfolios } from '@/lib/hooks';
import { useDashboard } from './DashboardContext';

/** Badge color per portfolio (same colors as the Tier 2 portfolio squares). */
const PORTFOLIO_COLORS: Record<string, string> = {
  HG: '#2f6fbd',
  HR: '#3d9970',
  '3D': '#d9822b',
};

/** The properties list in T4 (Dec 5, 2026): when SK is clicked, the sidebar shows the
 *  properties as tiles, like the project tiles on the Projects page. The list follows
 *  the selected portfolio (All / HG / HR / 3D). Clicking a tile filters the Properties
 *  page to that property; clicking it again clears the filter. */
export default function PropertyBrowser() {
  const { portfolio, selectedProperty, selectProperty } = useDashboard();
  const s = useAfSpend();
  const l = useAfLoans();
  const pp = usePropertyPortfolios();

  const loansByKey = useMemo(() => {
    const m = new Map<string, number>();
    for (const row of l.data) {
      const k = `${row.bldg_num}|${String(row.street_abbr).toUpperCase()}`;
      m.set(k, (m.get(k) || 0) + 1);
    }
    return m;
  }, [l.data]);

  const portfolioByProperty = useMemo(() => {
    const m = new Map<string, string>();
    for (const r of pp.data) m.set(r.property.toUpperCase(), r.portfolio);
    return m;
  }, [pp.data]);

  let body: React.ReactNode = null;
  if (s.status === 'error' || l.status === 'error') body = <div className="pt-empty">Failed to load</div>;
  else if (s.status === 'ok' && l.status === 'ok') {
    const list = s.data
      .map((p) => {
        const k = `${p.bldg_num}|${String(p.street_abbr).toUpperCase()}`;
        return { ...p, loans: loansByKey.get(k) || 0, portfolio: portfolioByProperty.get(p.property.toUpperCase()) || '' };
      })
      .filter((p) => !portfolio || p.portfolio === portfolio)
      .sort((a, b) => a.property.localeCompare(b.property));
    if (!list.length) {
      body = <div className="pt-empty">No properties to show{portfolio ? ` in ${portfolio}` : ''}.</div>;
    } else {
      body = list.map((p) => {
        const on = p.property === selectedProperty;
        const badge = p.portfolio || '—';
        const color = PORTFOLIO_COLORS[p.portfolio] || 'var(--dept-none)';
        return (
          <div className="pt-icon-wrap" key={p.property_id}>
            <button type="button" className={'pt-icon' + (on ? ' pt-icon-on' : '')} aria-pressed={on}
              title={p.property + (p.portfolio ? ` (${p.portfolio})` : '')}
              onClick={() => selectProperty(on ? null : p.property)}>
              <span className="pt-icon-badge" style={{ background: color }}>{badge}</span>
              <span className="pt-icon-text">
                <span className="pt-icon-name">{p.property.replace(/ LLC$/, '')}</span>
                <span className="pt-icon-meta">{p.loans === 0 ? 'No loans' : `${p.loans} loan${p.loans === 1 ? '' : 's'}`}</span>
              </span>
            </button>
          </div>
        );
      });
    }
  }

  return (
    <section id="property-browser">
      <div className="pt-proj-head">
        <h2 className="pt-h2">Properties</h2>
      </div>
      <div className={'pt-icons' + (s.status === 'loading' ? ' dash-skeleton' : '')}>{body}</div>
    </section>
  );
}
