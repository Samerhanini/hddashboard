'use client';

import { format } from 'd3';
import { deptFamilyProjects, isOpportunityProject, portfolioMatches, PORTFOLIO_BUTTONS, TIER1_SECTIONS } from '@/lib/rules';
import { useDashboard } from '../DashboardContext';

const fmtNum = format(',');

/** Projects welcome page (Dec 8, 2026): what the Projects master view (and a
 *  Tier 1 department) opens to before a project is picked, instead of jumping
 *  into the first project. A few counts for the department + portfolio shown,
 *  and a pointer to the project tiles on the left. */
export default function ProjectsWelcome() {
  const { section, dept, projects, hidden, portfolio } = useDashboard();
  const sec = TIER1_SECTIONS.find((s) => s.key === section);
  const pf = portfolio ? PORTFOLIO_BUTTONS.find((b) => b.key === portfolio) : null;
  const ok = projects.status === 'ok';
  const list = ok
    ? deptFamilyProjects(projects.data, dept, hidden, 'visible').filter((p) => portfolioMatches(p, portfolio))
    : [];
  const active = list.filter((p) => p.status === 'Active' && !isOpportunityProject(p));
  const opps = list.filter(isOpportunityProject);
  const openTasks = active.reduce((n, p) => n + (p.open_tasks || 0), 0);
  const title = (sec ? sec.desc.split(' — ')[1] || sec.label : 'Projects') + (pf ? ` · ${pf.values.join(' + ')}` : '');

  return (
    <div className="pt-projects-welcome">
      <h2 className="pt-welcome-title">Projects</h2>
      <p className="pt-projects-welcome-sub">{title}</p>
      <div className="pt-welcome-stats">
        <div className="pt-card">
          <div className="pt-tile-value">{ok ? fmtNum(active.length) : '—'}</div>
          <div className="pt-tile-label">active projects</div>
        </div>
        <div className="pt-card">
          <div className="pt-tile-value">{ok ? fmtNum(opps.length) : '—'}</div>
          <div className="pt-tile-label">opportunities</div>
        </div>
        <div className="pt-card">
          <div className="pt-tile-value">{ok ? fmtNum(openTasks) : '—'}</div>
          <div className="pt-tile-label">open tasks on active projects</div>
        </div>
      </div>
      <p className="pt-projects-welcome-hint">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M19 12H5M11 6l-6 6 6 6" /></svg>
        Pick a project on the left to open it.
      </p>
    </div>
  );
}
