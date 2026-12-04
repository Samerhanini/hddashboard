'use client';

import { DEPTS, DEPT_COLORS, DEPT_NAMES } from '@/lib/types';
import { deptBadgeInverted, deptBadgeLabel, portfolioMatches, PORTFOLIO_BUTTONS, rowInDept } from '@/lib/rules';
import { useDashboard } from './DashboardContext';

/** Department tabs (deptBadge + deptCount in the original), with the portfolio buttons above them. */
export default function DeptTabs() {
  const { dept, projects, selectDept, portfolio, setPortfolio } = useDashboard();

  const countText = (d: string) => {
    if (projects.status === 'error') return 'Failed to load';
    if (projects.status !== 'ok') return '—';
    // Tiles show every project except Completed/Cancelled, so count those.
    const all = projects.data.filter((p) => rowInDept(p, d) && portfolioMatches(p, portfolio) && p.status !== 'Completed' && p.status !== 'Cancelled');
    const act = all.filter((p) => p.status === 'Active');
    const held = all.filter((p) => p.status === 'On Hold');
    if (!act.length && held.length) return held.length + ' On Hold';
    if (held.length) return act.length + ' active · ' + held.length + ' On Hold';
    return act.length + ' active';
  };

  // Projects in a portfolio button's group, excluding Completed/Cancelled (same as the tiles).
  const portfolioCount = (values: string[]): number =>
    projects.data.filter(
      (p) => values.includes((p.portfolio || '').trim()) && p.status !== 'Completed' && p.status !== 'Cancelled',
    ).length;

  return (
    <header id="overview">
      {projects.data.length > 0 && (
        <>
          <div className="pt-side-label">Portfolio</div>
          <div className="pt-portfolio-btns" role="tablist" aria-label="Portfolio">
            {PORTFOLIO_BUTTONS.map((b) => (
              <button key={b.key} type="button" role="tab" aria-selected={portfolio === b.key}
                className={'pt-square pt-square-portfolio-' + b.key.toLowerCase() + (portfolio === b.key ? ' pt-square-on' : '')}
                aria-label={b.values.join(' and ')} title={`${b.values.join(' + ')} · ${portfolioCount(b.values)} projects`}
                onClick={() => setPortfolio(portfolio === b.key ? null : b.key)}>
                {b.label}
              </button>
            ))}
          </div>
        </>
      )}
      <div className="pt-side-label">Departments</div>
      <div className="pt-tabs pt-depts" role="tablist" aria-label="Department">
        {DEPTS.map((d) => {
          const on = d === dept;
          return (
            <button key={d} type="button" role="tab" aria-selected={on}
              className={'pt-tab pt-dept' + (on ? ' pt-tab-on' : '')}
              onClick={() => selectDept(d)}>
              <span className={'pt-icon-badge pt-dept-badge' + (deptBadgeInverted(d) ? ' pt-badge-inv' : '')} style={deptBadgeInverted(d) ? { color: DEPT_COLORS[d] } : { background: DEPT_COLORS[d] }}>{deptBadgeLabel(d)}</span>
              <span className={'pt-icon-text' + (d === 'OP' ? ' pt-op-text' : '')}>
                <span className="pt-icon-name">{DEPT_NAMES[d]}</span>
                <span className="pt-icon-meta">{countText(d)}</span>
              </span>
            </button>
          );
        })}
      </div>
    </header>
  );
}
