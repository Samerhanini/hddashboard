'use client';

import { PORTFOLIO_BUTTONS, TIER1_SECTIONS } from '@/lib/rules';
import type { SectionKey } from '@/lib/rules';
import { useDashboard } from './DashboardContext';

/** One icon per Tier 1 section, each chosen for what the section actually is:
 *  Home is a house, Dev a floor plan (development plans), Design a pen tool,
 *  Build a hard hat (construction), Asset a building (properties), Venture a
 *  globe (ventures abroad, e.g. Al Haffar), Opps a gear (operations). Same
 *  24×24 stroke style as the Tier 3 icons. The section description shows on
 *  hover via the button's title. */
const TIER1_ICONS: Record<SectionKey, React.ReactNode> = {
  home: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z" /><path d="M9 22V12h6v10" /></svg>
  ),
  dev: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="1" /><path d="M12 3v9" /><path d="M3 12h9" /><path d="M12 16h9" /></svg>
  ),
  design: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m12 19 7-7 3 3-7 7-3-3Z" /><path d="m18 13-1.5-7.5L2 2l3.5 14.5L13 18l5-5Z" /><path d="m2 2 7.586 7.586" /><circle cx="11" cy="11" r="2" /></svg>
  ),
  build: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 14a6 6 0 0 1 12 0" /><path d="M3 14h18" /><path d="M5 17h14" /><path d="M12 8V6" /></svg>
  ),
  asset: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 22V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v18Z" /><path d="M2 22h20" /><path d="M9 6h1M14 6h1M9 10h1M14 10h1M9 14h1M14 14h1M10 22v-4h4v4" /></svg>
  ),
  venture: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10" /><path d="M2 12h20" /><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" /></svg>
  ),
  opps: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1 1.55V21a2 2 0 1 1-4 0v-.09a1.7 1.7 0 0 0-1-1.55 1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.7 1.7 0 0 0 .34-1.87 1.7 1.7 0 0 0-1.55-1H3a2 2 0 1 1 0-4h.09a1.7 1.7 0 0 0 1.55-1 1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.7 1.7 0 0 0 1.87.34h.01a1.7 1.7 0 0 0 1-1.55V3a2 2 0 1 1 4 0v.09a1.7 1.7 0 0 0 1 1.55h.01a1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.7 1.7 0 0 0-.34 1.87v.01a1.7 1.7 0 0 0 1.55 1H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.55 1Z" /></svg>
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
