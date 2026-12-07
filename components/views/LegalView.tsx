'use client';

import { useDashboard } from '../DashboardContext';
import { useLegalDocs } from '@/lib/hooks';
import { legalDeptForProject } from '@/lib/rules';
import type { LegalDocDept, LegalDocId } from '@/lib/types';
import { LOI_SPECS, type LoiKind } from './loiTemplates';
import SavedLegalDocsList from './SavedLegalDocs';

/** Project Documents tab (Dec 5, 2026): shows the documents ticked for this
 * project's department in the master Legal view (Tier 3, the whole company's
 * list). Clicking one opens its form on the master Legal page. A project with
 * no Legal department (OP, or no department at all) shows every document. */
const DOC_IDS: LegalDocId[] = ['nda', 'psa', 'jv', 'lease', 'dev'];
const titleFor = (id: LegalDocId): string => (id === 'nda' ? 'NDA' : LOI_SPECS[id as LoiKind].card);

export default function LegalView() {
  const { project, openLegalDoc } = useDashboard();
  const legal = useLegalDocs();
  const dept = legalDeptForProject(project);
  const ticked = (id: LegalDocId, d: LegalDocDept): boolean =>
    legal.data.find((r) => r.doc === id)?.departments[d] ?? true;
  const visible = DOC_IDS.filter((id) => !dept || ticked(id, dept));
  // While the ticks are still loading, show nothing rather than the unfiltered
  // list — otherwise every project briefly looks like it has all five documents.
  if (legal.status === 'loading') {
    return (
      <section className="pt-card" id="project-legal">
        <div className="pt-proj-head">
          <h2 className="pt-h2">Documents</h2>
        </div>
        <div className="pt-empty">Loading legal documents…</div>
      </section>
    );
  }
  return (
    <section className="pt-card" id="project-legal">
      <div className="pt-proj-head">
        <h2 className="pt-h2">Documents</h2>
      </div>
      {visible.length === 0 ? (
        <div className="pt-empty">No legal documents for {dept} yet — tick them on the Legal page.</div>
      ) : (
        <div className="pt-form-cards">
          {visible.map((id) => (
            <div key={id} role="button" tabIndex={0} aria-label={`Open ${titleFor(id)}`}
              className="pt-form-card"
              onClick={() => openLegalDoc(id)}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openLegalDoc(id); } }}>
              <span className="pt-form-card-title">{titleFor(id)}</span>
            </div>
          ))}
        </div>
      )}
      <SavedLegalDocsList project={project?.name ?? null} />
    </section>
  );
}
