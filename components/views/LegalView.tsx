'use client';

import { useDashboard } from '../DashboardContext';
import SavedLegalDocsList from './SavedLegalDocs';

/** Project Documents tab (Dec 6, 2026): shows only the documents saved for
 * this project (filed from the Legal page's Save to Property / Project).
 * The NDA/LOI template cards live on the master Legal page (Tier 3) only. */
export default function LegalView() {
  const { project } = useDashboard();
  return (
    <section className="pt-card" id="project-legal">
      <div className="pt-proj-head">
        <h2 className="pt-h2">Documents</h2>
      </div>
      <SavedLegalDocsList project={project?.name ?? null} />
    </section>
  );
}
