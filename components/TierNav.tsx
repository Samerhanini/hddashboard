'use client';

import { PORTFOLIO_BUTTONS, TIER1_SECTIONS } from '@/lib/rules';
import { useDashboard } from './DashboardContext';

/** The sidebar's three access tiers (Dec 4, 2026): Tier 1 sections, Tier 2
 *  portfolios, Tier 3 destinations. Project tiles still render below this,
 *  on the Projects page only. */
export default function TierNav() {
  const { section, selectSection, portfolio, setPortfolio, projects, page, goProjects, goDocuments, goPeople } = useDashboard();

  // Projects in a portfolio button's group, excluding Completed/Cancelled (same as the tiles).
  const portfolioCount = (values: string[]): number =>
    projects.data.filter(
      (p) => values.includes((p.portfolio || '').trim()) && p.status !== 'Completed' && p.status !== 'Cancelled',
    ).length;

  return (
    <>
      <div className="pt-side-label">Tier 1</div>
      <div className="pt-nav-tier1" role="tablist" aria-label="Section">
        {TIER1_SECTIONS.map((s) => (
          <button key={s.key} type="button" role="tab" aria-selected={section === s.key}
            className={'pt-tier1-btn pt-tier1-' + s.key + (section === s.key ? ' pt-tier1-btn-on' : '')}
            title={s.label} onClick={() => selectSection(s.key)}>
            {s.label}
          </button>
        ))}
      </div>
      {projects.data.length > 0 && (
        <>
          <div className="pt-side-label">Tier 2</div>
          <div className="pt-portfolio-btns" role="tablist" aria-label="Portfolio">
            <button type="button" role="tab" aria-selected={portfolio === null}
              className={'pt-square' + (portfolio === null ? ' pt-square-on' : '')}
              aria-label="All portfolios" title="All portfolios" onClick={() => setPortfolio(null)}>
              All
            </button>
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
      <div className="pt-side-label">Tier 3</div>
      <div className="pt-quick-links" role="tablist" aria-label="Destination">
        <button type="button" role="tab" aria-selected={page === 'main' || page === 'properties'}
          className={'pt-square pt-square-projects' + (page === 'main' || page === 'properties' ? ' pt-square-on' : '')}
          aria-label="Projects" title="Projects" onClick={goProjects}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" /><rect x="3" y="14" width="7" height="7" rx="1" /><rect x="14" y="14" width="7" height="7" rx="1" /></svg>
        </button>
        <button type="button" role="tab" aria-selected={page === 'documents'}
          className={'pt-square pt-square-documents' + (page === 'documents' ? ' pt-square-on' : '')}
          aria-label="Documents" title="Documents" onClick={goDocuments}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z" /><path d="M14 2v6h6M9 13h6M9 17h6" /></svg>
        </button>
        <button type="button" role="tab" aria-selected={page === 'people'}
          className={'pt-square pt-square-people' + (page === 'people' ? ' pt-square-on' : '')}
          aria-label="People" title="People" onClick={goPeople}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" /><circle cx="12" cy="7" r="4" /></svg>
        </button>
      </div>
    </>
  );
}
