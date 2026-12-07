'use client';

import { OP_HIDDEN_VIEWS, type View } from '@/lib/types';
import { useDashboard } from './DashboardContext';

const svgProps = {
  viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8,
  strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true,
};

// Icons copied from reference/page.html.
const ITEMS: { view: View; label: string; icon: React.ReactNode }[] = [
  { view: 'overview', label: 'People', icon: <svg {...svgProps}><circle cx="9" cy="8" r="3" /><path d="M3.5 19c.6-3 2.8-5 5.5-5s4.9 2 5.5 5" /><circle cx="17" cy="9" r="2.3" /><path d="M15.5 14.2c2.4-.3 4.5 1.4 5 4.3" /></svg> },
  { view: 'agenda', label: 'Agenda', icon: <svg {...svgProps}><rect x="5" y="4" width="14" height="17" rx="2" /><path d="M9 4V3h6v1M9 10h6M9 14h6M9 18h4" /></svg> },
  { view: 'schedule', label: 'Schedule', icon: <svg {...svgProps}><rect x="3" y="4.5" width="18" height="16" rx="2" /><path d="M3 9h18M8 3v3M16 3v3M7 13h6M10 16.5h7" /></svg> },
  { view: 'finance', label: 'Finance', icon: <svg {...svgProps}><circle cx="12" cy="12" r="9" /><path d="M15 8.5c-.6-.9-1.7-1.5-3-1.5-1.7 0-3 .9-3 2.3 0 3.2 6 1.8 6 5 0 1.4-1.3 2.4-3 2.4-1.4 0-2.6-.6-3.2-1.6M12 5.5v13" /></svg> },
  { view: 'proforma', label: 'Proforma', icon: <svg {...svgProps}><path d="M5 20v-6M12 20V6M19 20v-9M3 20h18" /></svg> },
  { view: 'legal', label: 'Documents', icon: <svg {...svgProps}><path d="M12 3l7 3v5c0 5-3.5 8-7 9-3.5-1-7-4-7-9V6l7-3z" /></svg> },
  { view: 'media', label: 'Media', icon: <svg {...svgProps}><rect x="3" y="6" width="18" height="12" rx="2" /><path d="M10 9.5l5 2.5-5 2.5v-5z" /></svg> },
];

/** The view buttons — People, Agenda, Schedule, Finance, Proforma, Documents, Media.
 * Meetings left the bar (Dec 5, 2026) and now lives as a button at the top right
 * of the Agenda page; Resources did the same into the Finance page. In OP,
 * People, Agenda, Schedule and Proforma are also hidden, so OP shows only
 * Finance, Documents, Media. */
export default function ViewNav() {
  const { view, selectView, dept, hasFeature } = useDashboard();
  // Feature rollout (Dec 7, 2026): views not switched on for this person are hidden.
  const items = (dept === 'OP' ? ITEMS.filter((it) => !OP_HIDDEN_VIEWS.includes(it.view)) : ITEMS).filter((it) => hasFeature(it.view));
  if (!items.length) return null;
  return (
    <nav className="pt-views" role="tablist" aria-label="Project view" id="project-views">
      {items.map((it) => {
        const on = it.view === view;
        return (
          <button key={it.view} type="button" role="tab" aria-selected={on}
            className={'pt-view' + (on ? ' pt-view-on' : '')} onClick={() => selectView(it.view)}>
            {it.icon}<span>{it.label}</span>
          </button>
        );
      })}
    </nav>
  );
}
