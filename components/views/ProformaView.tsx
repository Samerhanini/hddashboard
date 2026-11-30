'use client';

import { HDFM_URL } from '@/lib/types';
import { useProforma } from '@/lib/hooks';
import { useDashboard } from '../DashboardContext';

/** Projects with a scenario column in the HDFM master model. */
const MODEL_CODES = new Set(['77UNIV', '24COMM', '744BRO', '260WAS']);

/** "HD744BRO-Main" -> "744BRO". */
const modelCodeOf = (name: string): string =>
  String(name || '').replace(/^HD/i, '').split('-')[0].toUpperCase();

/** Sources & Uses from the HDFM master model. The model computes it for its
    active project only, so the tab shows that project's numbers and says so;
    projects with no model column get a short note instead. */
export default function ProformaView() {
  const { project } = useDashboard();
  const pf = useProforma();
  const code = modelCodeOf(project?.name ?? '');
  const inModel = MODEL_CODES.has(code);
  const meta = pf.proforma;
  const mismatch = !!meta && inModel && meta.code !== code;

  let body: React.ReactNode;
  if (pf.status === 'loading') body = <p className="pt-empty">Loading Sources &amp; Uses…</p>;
  else if (pf.status === 'error') body = <p className="pt-empty">Failed to load Sources &amp; Uses.</p>;
  else if (!meta || !pf.data.length) body = <p className="pt-empty">No Sources &amp; Uses in the model.</p>;
  else if (!inModel) {
    body = (
      <p className="pt-empty">
        No proforma in the HDFM for this project. The model covers 77 University, 24 Commerce, 744 Broad and 260 Washington.{' '}
        <a href={HDFM_URL} target="_blank" rel="noreferrer">Open the HDFM master model</a>
      </p>
    );
  } else {
    body = (
      <>
        {mismatch && (
          <p className="pt-ph-note">
            The model is currently set to {meta.project} — these are {meta.project}&rsquo;s Sources &amp; Uses.
            Switch the active project in the HDFM to see {project?.name ?? 'this project'}&rsquo;s.
          </p>
        )}
        {pf.data.map((s) => (
          <div key={s.title}>
            <h3 className="pt-ph-phase">{s.title}</h3>
            <table className="pt-pf-table">
              <thead>
                <tr><th>Item</th><th className="pt-num">%</th><th className="pt-num">$/GSF</th><th className="pt-num">$/Unit</th><th className="pt-num">$</th></tr>
              </thead>
              <tbody>
                {s.lines.map((l) => (
                  <tr key={l.label} className={l.isTotal ? 'pt-pf-total' : undefined}>
                    <td>{l.label}</td>
                    <td className="pt-num">{l.pct || '–'}</td>
                    <td className="pt-num">{l.perGsf || '–'}</td>
                    <td className="pt-num">{l.perUnit || '–'}</td>
                    <td className="pt-num">{l.amount || '–'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}
      </>
    );
  }

  const sub = meta
    ? [meta.project ? `Sources & Uses: ${meta.project}` : '', meta.scenario, pf.source === 'sample' ? 'sample data' : 'live from the HDFM master model'].filter(Boolean).join(' · ')
    : 'Sources & Uses from the HDFM master model';

  return (
    <section className="pt-card" id="project-proforma">
      <div className="pt-overview-head">
        <div>
          <h2 className="pt-h2">{project ? `${project.name} — proforma` : 'Proforma'}</h2>
          <p className="pt-sub">{sub}</p>
        </div>
        <a className="pt-print-btn" href={HDFM_URL} target="_blank" rel="noreferrer">Open model</a>
      </div>
      {body}
    </section>
  );
}
