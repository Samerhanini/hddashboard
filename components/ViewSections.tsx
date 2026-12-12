'use client';

import type { Dept, View } from '@/lib/types';
import { useDashboard } from './DashboardContext';
import AgendaView from './views/AgendaView';
import { AppFolioCard, ContractsCard, QuickBooksCard } from './views/FinanceView';
import LegalView from './views/LegalView';
import MediaView from './views/MediaView';
import MeetingsView from './views/MeetingsView';
import OverviewView from './views/OverviewView';
import ProformaView from './views/ProformaView';
import ResourcesView from './views/ResourcesView';
import ScheduleView from './views/ScheduleView';

interface SectionDef {
  id: string;
  view: View;
  /** data-only-depts in the original */
  only?: Dept[];
  /** data-hide-depts in the original */
  hide?: Dept[];
  Component: React.ComponentType;
}

// One entry per <section data-view-section> in reference/page.html, in the same order.
const SECTIONS: SectionDef[] = [
  { id: 'project-overview', view: 'overview', Component: OverviewView },
  { id: 'project-hours', view: 'resources', Component: ResourcesView },
  { id: 'project-quickbooks', view: 'finance', Component: QuickBooksCard },
  { id: 'project-contracts', view: 'finance', Component: ContractsCard },
  { id: 'project-appfolio', view: 'finance', only: ['HD'], Component: AppFolioCard },
  { id: 'project-phases', view: 'schedule', Component: ScheduleView },
  { id: 'project-meetings', view: 'meetings', Component: MeetingsView },
  { id: 'project-agenda', view: 'agenda', Component: AgendaView },
  { id: 'project-proforma', view: 'proforma', Component: ProformaView },
  { id: 'project-legal', view: 'legal', Component: LegalView },
  { id: 'project-media', view: 'media', Component: MediaView },
];

/** ptApplyView: show only the sections of the current view, respecting the per-department limits. */
export default function ViewSections() {
  const { view, dept, hasFeature } = useDashboard();
  // Feature rollout: a view that isn't switched on for this person never renders
  // (Dashboard moves them to one they have; if they have none, say so).
  if (!hasFeature(view)) {
    return <p className="pt-empty">No project views are switched on for you yet. Ask an admin to turn one on in Settings.</p>;
  }
  return (
    <>
      {SECTIONS.filter((s) => s.view === view && (!s.only || s.only.includes(dept)) && !(s.hide || []).includes(dept))
        .map(({ id, Component }) => <Component key={id} />)}
    </>
  );
}
