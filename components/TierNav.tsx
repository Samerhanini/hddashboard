'use client';

import { usePropertyPortfolios } from '@/lib/hooks';
import { PORTFOLIO_BUTTONS, SK_PORTFOLIO_BUTTONS, TIER1_SECTIONS } from '@/lib/rules';
import { useDashboard } from './DashboardContext';

/** Tier 1 shows department-code letters, not icons (Dec 5, 2026): HD, BS, UC,
 *  SK, VN, OP. Home has no code, so it keeps its house icon. The section
 *  description still shows on hover via the button's title. */
const HOME_ICON = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z" /><path d="M9 22V12h6v10" /></svg>
);

/** The Settings gear (Dec 5, 2026): moved here from the topbar into the empty 8th Tier 1 square. */
const SETTINGS_ICON = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1 1.55V21a2 2 0 1 1-4 0v-.09a1.7 1.7 0 0 0-1-1.55 1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l-.06-.06a1.7 1.7 0 0 0 .34-1.87 1.7 1.7 0 0 0-1.55-1H3a2 2 0 1 1 0-4h.09a1.7 1.7 0 0 0 1.55-1 1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.7 1.7 0 0 0 1.87.34h.01a1.7 1.7 0 0 0 1-1.55V3a2 2 0 1 1 4 0v.09a1.7 1.7 0 0 0 1 1.55h.01a1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.7 1.7 0 0 0-.34 1.87v.01a1.7 1.7 0 0 0 1.55 1H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.55 1Z" /></svg>
);

/** The sidebar's three access tiers (Dec 4, 2026): 50px square buttons
 *  (Dec 11, 2026). Tier 1 has 8 squares (7 sections + Settings, Super
 *  Admin and Admin only), Tier 2
 *  the 4 portfolios, Tier 3 the master views. Since Dec 10, 2026 a person sees
 *  only the Tier 1 departments they can access, and no blank squares. Thick lines
 *  separate the tiers; there are no tier labels. Project tiles still render
 *  below this, on the Projects page only. */
export default function TierNav() {
  const { section, selectSection, portfolio, setPortfolio, projects, page, canManageAccess, canSeeSection, goProjects, goDocuments, goSettings, goPeople, goCompliance, goSanad, goTimesheets, goMeetings, hasFeature } = useDashboard();
  const pp = usePropertyPortfolios();

  // Projects in a portfolio button's group, excluding Completed/Cancelled (same as the tiles).
  const portfolioCount = (values: string[]): number =>
    projects.data.filter(
      (p) => values.includes((p.portfolio || '').trim()) && p.status !== 'Completed' && p.status !== 'Cancelled',
    ).length;

  // On the Properties page (SK section) the portfolio row switches to the portfolios Samer marked
  // on the Properties tab of the Roles Matrix sheet: All, HG, HR, 3D.
  const skMode = section === 'asset';
  const portfolioButtons = skMode ? SK_PORTFOLIO_BUTTONS : PORTFOLIO_BUTTONS;
  const skCount = (values: string[]): number =>
    pp.data.filter((r) => values.includes(r.portfolio)).length;

  return (
    <div className="pt-tiers">
      <div className="pt-tier-btns" role="tablist" aria-label="Section">
        {/* Only the departments this person can access (Dec 10, 2026): no blank tiles. */}
        {TIER1_SECTIONS.filter((s) => canSeeSection(s.key)).map((s) => (
          <button key={s.key} type="button" role="tab" aria-selected={section === s.key}
            className={'pt-square pt-square-tier-' + s.key + (section === s.key ? ' pt-square-on' : '')}
            aria-label={s.label} title={s.desc} onClick={() => selectSection(s.key)}>
            {s.key === 'home' ? HOME_ICON : s.label}
          </button>
        ))}
        {canManageAccess && (
          <button type="button" role="tab" aria-selected={page === 'settings'}
            className={'pt-square pt-square-tier-settings' + (page === 'settings' ? ' pt-square-on' : '')}
            aria-label="Settings" title="Settings" onClick={goSettings}>
            {SETTINGS_ICON}
          </button>
        )}
      </div>
      <div className="pt-tier-sep" aria-hidden="true" />
      <div className="pt-tier-title">Portfolio</div>
      {projects.data.length > 0 && (
        <div className="pt-portfolio-btns" role="tablist" aria-label="Portfolio">
          <button type="button" role="tab" aria-selected={portfolio === null}
            className={'pt-square pt-square-portfolio-all' + (portfolio === null ? ' pt-square-on' : '')}
            aria-label="All portfolios" title={skMode ? 'All portfolios' : `All · ${projects.data.filter((p) => p.status !== 'Completed' && p.status !== 'Cancelled').length} projects`}
            onClick={() => setPortfolio(null)}>
            All
          </button>
          {portfolioButtons.map((b) => (
            <button key={b.key} type="button" role="tab" aria-selected={portfolio === b.key}
              className={'pt-square pt-square-portfolio-' + b.key.toLowerCase() + (portfolio === b.key ? ' pt-square-on' : '')}
              aria-label={b.values.join(' and ')}
              title={skMode
                ? (pp.status === 'ok' ? `${b.values.join(' + ')} · ${skCount(b.values)} properties` : b.values.join(' + '))
                : `${b.values.join(' + ')} · ${portfolioCount(b.values)} projects`}
              onClick={() => setPortfolio(portfolio === b.key ? null : b.key)}>
              {b.label}
            </button>
          ))}
        </div>
      )}
      <div className="pt-tier-sep" aria-hidden="true" />
      <div className="pt-tier-title">Master Views</div>
      <div className="pt-tier-btns" role="tablist" aria-label="Destination">
        <button type="button" role="tab" aria-selected={page === 'main' || page === 'properties'}
          className={'pt-square pt-square-projects' + (page === 'main' || page === 'properties' ? ' pt-square-on' : '')}
          aria-label="Projects" title="Projects" onClick={goProjects}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" /><rect x="3" y="14" width="7" height="7" rx="1" /><rect x="14" y="14" width="7" height="7" rx="1" /></svg>
        </button>
        <button type="button" role="tab" aria-selected={page === 'documents'}
          className={'pt-square pt-square-legal' + (page === 'documents' ? ' pt-square-on' : '')}
          aria-label="Legal" title="Legal" onClick={goDocuments}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z" /><path d="M14 2v6h6M9 13h6M9 17h6" /></svg>
        </button>
        <button type="button" role="tab" aria-selected={page === 'people'}
          className={'pt-square pt-square-people' + (page === 'people' ? ' pt-square-on' : '')}
          aria-label="People" title="People" onClick={goPeople}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" /><circle cx="12" cy="7" r="4" /></svg>
        </button>
        {canManageAccess && (
          <button type="button" role="tab" aria-selected={page === 'compliance'}
            className={'pt-square pt-square-compliance' + (page === 'compliance' ? ' pt-square-on' : '')}
            aria-label="Compliance" title="Compliance: entity registrations and annual due dates (Admins only)" onClick={goCompliance}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3l7 3v5c0 4.5-3 8.5-7 10-4-1.5-7-5.5-7-10V6Z" /><path d="M9 12l2 2 4-4" /></svg>
          </button>
        )}
        {hasFeature('sanad') && (
          <button type="button" role="tab" aria-selected={page === 'sanad'}
            className={'pt-square pt-square-sanad' + (page === 'sanad' ? ' pt-square-on' : '')}
            aria-label="Meetings" title="Meetings: meeting notes (Sanad) and your calendar" onClick={goSanad}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="17" rx="2" /><path d="M8 2v4M16 2v4M3 10h18M8 14h3M8 17h6" /></svg>
          </button>
        )}
        {hasFeature('timesheets') && (
          <button type="button" role="tab" aria-selected={page === 'timesheets'}
            className={'pt-square pt-square-timesheets' + (page === 'timesheets' ? ' pt-square-on' : '')}
            aria-label="Timesheets" title="Timesheets: hours by week or month" onClick={goTimesheets}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>
          </button>
        )}
        {hasFeature('dept-meetings') && (
          <button type="button" role="tab" aria-selected={page === 'meetings'}
            className={'pt-square pt-square-meetings' + (page === 'meetings' ? ' pt-square-on' : '')}
            aria-label="Agenda" title="Agenda: the department’s project agendas" onClick={goMeetings}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 6h11M9 12h11M9 18h11" /><path d="M4 5.5l1 1 2-2M4 11.5l1 1 2-2M4 17.5l1 1 2-2" /></svg>
          </button>
        )}
      </div>
      <div className="pt-tier-sep" aria-hidden="true" />
    </div>
  );
}
