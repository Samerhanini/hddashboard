'use client';

import type { SkView } from '@/lib/types';
import { useDashboard } from './DashboardContext';

const svgProps = {
  viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8,
  strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true,
};

// The four views on the Properties (SK) page, from the Dec 5 AppFolio exports.
const ITEMS: { view: SkView; label: string; icon: React.ReactNode }[] = [
  { view: 'overview', label: 'Overview', icon: <svg {...svgProps}><rect x="3" y="3" width="7" height="9" rx="1" /><rect x="14" y="3" width="7" height="5" rx="1" /><rect x="14" y="12" width="7" height="9" rx="1" /><rect x="3" y="16" width="7" height="5" rx="1" /></svg> },
  { view: 'pnl', label: 'P & L', icon: <svg {...svgProps}><circle cx="12" cy="12" r="9" /><path d="M15 8.5c-.6-.9-1.7-1.5-3-1.5-1.7 0-3 .9-3 2.3 0 3.2 6 1.8 6 5 0 1.4-1.3 2.4-3 2.4-1.4 0-2.6-.6-3.2-1.6M12 5.5v13" /></svg> },
  { view: 'leasing', label: 'Leasing', icon: <svg {...svgProps}><path d="M3 11l9-7 9 7" /><path d="M5 10v10h14V10" /><path d="M10 20v-6h4v6" /></svg> },
  { view: 'work-orders', label: 'Work Orders', icon: <svg {...svgProps}><path d="M14.7 6.3a4.5 4.5 0 0 0-6 6L3 18l3 3 5.7-5.7a4.5 4.5 0 0 0 6-6L14 13l-3-3 3.7-3.7z" /></svg> },
];

/** The four SK view buttons, shown in the topbar on the Properties page. */
export default function SkViewNav() {
  const { skView, selectSkView } = useDashboard();
  return (
    <nav className="pt-views" role="tablist" aria-label="Properties view" id="sk-views">
      {ITEMS.map((it) => {
        const on = it.view === skView;
        return (
          <button key={it.view} type="button" role="tab" aria-selected={on}
            className={'pt-view' + (on ? ' pt-view-on' : '')} onClick={() => selectSkView(it.view)}>
            {it.icon}<span>{it.label}</span>
          </button>
        );
      })}
    </nav>
  );
}
