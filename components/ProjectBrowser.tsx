'use client';

import { useState } from 'react';
import { format } from 'd3';
import { afMatch, deptBadgeInverted, isOpportunityProject, portfolioMatches, deptFamilyProjects, homeDeptOf, projectBadge, qbMatch, rowDept, tileTitle } from '@/lib/rules';
import { DEPT_COLORS, ROLES_MATRIX_URL } from '@/lib/types';
import { useAfLoans, useAfSpend, useQbAr, useQbSales } from '@/lib/hooks';
import type { ProjectRow } from '@/lib/types';
import { useDashboard } from './DashboardContext';

const fmtNum = format(',');

/** Project tiles with hide/unhide (projectIcons + hiddenToggle in the original). */
export default function ProjectBrowser() {
  const { dept, projects, projectId, hidden, showHidden, selectProject, setHidden, toggleShowHidden, hasFinance, portfolio } = useDashboardWithFinance();
  // Category filter (Dec 5, 2026): Active (default) or Opportunities, within the department shown.
  const [cat, setCat] = useState<'active' | 'opps'>('active');
  const inCat = (p: ProjectRow) => cat === 'opps' ? isOpportunityProject(p) : (p.status === 'Active' && !isOpportunityProject(p));
  const hiddenCount = projects.status === 'ok' ? deptFamilyProjects(projects.data, dept, hidden, 'hidden').filter((p) => portfolioMatches(p, portfolio) && inCat(p)).length : 0;

  let body: React.ReactNode = null;
  if (projects.status === 'error') body = <div className="pt-empty">Failed to load</div>;
  else if (projects.status === 'ok') {
    const list = deptFamilyProjects(projects.data, dept, hidden, showHidden ? 'hidden' : 'visible').filter((p) => portfolioMatches(p, portfolio) && inCat(p));
    if (!list.length) {
      body = <div className="pt-empty">{showHidden ? `No hidden ${cat === 'opps' ? 'opportunities' : 'active projects'} in ${dept}.` : `No ${cat === 'opps' ? 'opportunities' : 'active projects'} to show in ${dept}.`}</div>;
    } else {
      body = list.map((p) => {
        const on = p.id === projectId;
        const fin = hasFinance(p);
        const cls = 'pt-icon' + (on ? ' pt-icon-on' : '') + (p.status === 'Active' || fin ? '' : ' pt-icon-dim') + (fin ? ' pt-icon-fin' : '');
        // The badge is the project's own department color (in OP, the department it came from; grey when it has none).
        // Opportunities departments render inverted (wireframe).
        const home = dept === 'OP' ? homeDeptOf(p.name) : null;
        const badgeDept = dept === 'OP' ? home : (rowDept(p) ?? dept);
        const badgeColor = badgeDept ? DEPT_COLORS[badgeDept] : 'var(--dept-none)';
        const badgeInv = badgeDept ? deptBadgeInverted(badgeDept) : false;
        return (
          <div className="pt-icon-wrap" key={p.id}>
            <button type="button" className={cls} aria-pressed={on}
              title={p.name + ' (' + p.status + ')' + (fin ? ' · has QuickBooks or AppFolio activity' : '')}
              onClick={() => selectProject(p.id)}>
              <span className={'pt-icon-badge' + (badgeInv ? ' pt-badge-inv' : '')} style={badgeInv ? { color: badgeColor } : { background: badgeColor }}>{projectBadge(p.name, dept)}</span>
              <span className="pt-icon-text">
                <span className="pt-icon-name">{tileTitle(p.name, dept)}</span>
                <span className="pt-icon-meta"><span>{fmtNum(p.open_tasks)}</span>{' open' + (p.status === 'Active' ? '' : ' · ' + p.status)}</span>
              </span>
            </button>
            <button type="button" className="pt-icon-x"
              title={showHidden ? 'Show this project again' : 'Hide this project'}
              aria-label={(showHidden ? 'Unhide ' : 'Hide ') + p.name}
              onClick={(ev) => { ev.stopPropagation(); setHidden(p.id, !showHidden); }}>×</button>
          </div>
        );
      });
    }
  }

  return (
    <section id="project-browser">
      <div className="pt-proj-head">
        <h2 className="pt-h2">Projects</h2>
        <button type="button" className="pt-hidden-btn" aria-pressed={showHidden} onClick={toggleShowHidden}>
          {showHidden ? 'Back to projects' : 'Hidden' + (hiddenCount ? ' (' + hiddenCount + ')' : '')}
        </button>
        {dept === 'OP' && (
          <a className="pt-hidden-btn" href={ROLES_MATRIX_URL} target="_blank" rel="noreferrer">Project Roles Matrix ↗</a>
        )}
      </div>
      <div className="pt-cat-bar" role="tablist" aria-label="Project category">
        <button type="button" role="tab" aria-selected={cat === 'active'}
          className={'pt-cat' + (cat === 'active' ? ' pt-cat-on' : '')} onClick={() => setCat('active')}>Active</button>
        <button type="button" role="tab" aria-selected={cat === 'opps'}
          className={'pt-cat' + (cat === 'opps' ? ' pt-cat-on' : '')} onClick={() => setCat('opps')}>Opportunities</button>
      </div>
      {dept === 'OP' && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 14px', fontSize: 12, color: 'var(--color-fg-muted)', margin: '2px 0 8px' }}>
          <span><i style={{ display: 'inline-block', width: 10, height: 10, borderRadius: '50%', background: 'var(--dept-hd)', marginRight: 5 }} />HD - Active</span>
          <span><i style={{ display: 'inline-block', width: 10, height: 10, borderRadius: '50%', background: 'var(--dept-uc)', marginRight: 5 }} />UC - Active</span>
          <span><i style={{ display: 'inline-block', width: 10, height: 10, borderRadius: '50%', background: 'var(--dept-bs)', marginRight: 5 }} />BS - Active</span>
          <span><i style={{ display: 'inline-block', width: 10, height: 10, borderRadius: '50%', background: 'var(--dept-none)', marginRight: 5 }} />No department</span>
        </div>
      )}
      <div className={'pt-icons' + (projects.status === 'loading' ? ' dash-skeleton' : '')}>{body}</div>
    </section>
  );
}

/** In the Finance view, tiles with QuickBooks (UC) or AppFolio (HD) activity are highlighted green. */
function useDashboardWithFinance() {
  const ctx = useDashboard();
  const finOn = ctx.view === 'finance';
  // Only fetched while the Finance view is open, for the department that uses it.
  const qs = useQbSales(finOn && ctx.dept === 'UC'), qa = useQbAr(finOn && ctx.dept === 'UC');
  const as = useAfSpend(finOn && ctx.dept === 'HD'), al = useAfLoans(finOn && ctx.dept === 'HD');
  const qbOn = finOn && ctx.dept === 'UC' && qs.status === 'ok' && qa.status === 'ok';
  const afOn = finOn && ctx.dept === 'HD' && as.status === 'ok' && al.status === 'ok';
  const hasFinance = (p: ProjectRow) => {
    if (!finOn) return false;
    if (qbOn) { const s = qbMatch(qs.data, p), a = qbMatch(qa.data, p); if ((s && s.total_sales) || (a && a.total)) return true; }
    // ptAfHasActivity
    return afOn && (afMatch(as.data, p).some((r) => r.spent_to_date || r.spend_ytd) || afMatch(al.data, p).length > 0);
  };
  return { ...ctx, hasFinance };
}
