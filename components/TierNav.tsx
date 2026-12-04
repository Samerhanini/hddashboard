'use client';

import { PORTFOLIO_BUTTONS, TIER1_SECTIONS } from '@/lib/rules';
import type { SectionKey } from '@/lib/rules';
import { useDashboard } from './DashboardContext';

/** One icon per Tier 1 section (same 24×24 stroke style as the Tier 3 icons).
 *  The section name/description shows on hover via the button's title. */
const TIER1_ICONS: Record<SectionKey, React.ReactNode> = {
  home: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z" /><path d="M9 22V12h6v10" /></svg>
  ),
  dev: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 2 2 7l10 5 10-5-10-5Z" /><path d="m2 17 10 5 10-5" /><path d="m2 12 10 5 10-5" /></svg>
  ),
  design: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m12 19 7-7 3 3-7 7-3-3Z" /><path d="m18 13-1.5-7.5L2 2l3.5 14.5L13 18l5-5Z" /><path d="m2 2 7.586 7.586" /><circle cx="11" cy="11" r="2" /></svg>
  ),
  build: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76Z" /></svg>
  ),
  asset: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 22V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v18Z" /><path d="M2 22h20" /><path d="M9 6h1M14 6h1M9 10h1M14 10h1M9 14h1M14 14h1M10 22v-4h4v4" /></svg>
  ),
  venture: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10" /><path d="m16.24 7.76-2.12 6.36-6.36 2.12 2.12-6.36 6.36-2.12Z" /></svg>
  ),
  opps: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6" /></svg>
  ),
};

/** The sidebar's three access tiers (Dec 4, 2026): all three use the same
 *  48px square buttons. Tier 1 has 8 squares (7 sections + 1 blank for later),
 *  Tier 2 the 4 portfolios, Tier 3 the 3 destinations + 1 blank. Thick lines
 *  separate the tiers; there are no tier labels. Project tiles still render
 *  below this, on the Projects page only. */
export default function TierNav() {
  const { section, selectSection, portfolio, setPortfolio, projects, page, goProjects, goDocuments, goPeople } = useDashboard();

  // Projects in a portfolio button's group, excluding Completed/Cancelled (same as the tiles).
  const portfolioCount = (values: string[]): number =>
    projects.data.filter(
      (p) => values.includes((p.portfolio || '').trim()) && p.status !== 'Completed' && p.status !== 'Cancelled',
    ).length;

  return (
    <div className="pt-tiers">
      <div className="pt-tier-title">Department</div>
      <div className="pt-tier-btns" role="tablist" aria-label="Section">
        {TIER1_SECTIONS.map((s) => (
          <button key={s.key} type="button" role="tab" aria-selected={section === s.key}
            className={'pt-square pt-square-tier-' + s.key + (section === s.key ? ' pt-square-on' : '')}
            aria-label={s.label} title={s.desc} onClick={() => selectSection(s.key)}>
            {TIER1_ICONS[s.key]}
          </button>
        ))}
        <span className="pt-square pt-square-blank" aria-hidden="true" />
      </div>
      <div className="pt-tier-sep" aria-hidden="true" />
      <div className="pt-tier-title">Portfolio</div>
      {projects.data.length > 0 && (
        <div className="pt-portfolio-btns" role="tablist" aria-label="Portfolio">
          <button type="button" role="tab" aria-selected={portfolio === null}
            className={'pt-square pt-square-portfolio-all' + (portfolio === null ? ' pt-square-on' : '')}
            aria-label="All portfolios" title={`All · ${projects.data.filter((p) => p.status !== 'Completed' && p.status !== 'Cancelled').length} projects`}
            onClick={() => setPortfolio(null)}>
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
      )}
      <div className="pt-tier-sep" aria-hidden="true" />
      <div className="pt-tier-title">Views</div>
      <div className="pt-tier-btns" role="tablist" aria-label="Destination">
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
        <span className="pt-square pt-square-blank" aria-hidden="true" />
      </div>
    </div>
  );
}
