'use client';

import { useMemo } from 'react';
import { useSavedLegalDocs } from '@/lib/hooks';

/**
 * Saved legal documents (Dec 6, 2026): the Google Doc + PDF pairs filed from
 * the Legal page, read from the "Saved Legal Docs" tab.
 *
 * Two modes: pass a Zoho project name and it lists that project's saves
 * (filtered server-side); pass a property name/street and it lists saves
 * whose filed property string contains that street or name — the form files
 * the full address ("744 Broad Street, Newark, New Jersey"), while the
 * sidebar picks the AppFolio property name ("744 Broad LLC"), so the match
 * is by substring, not equality. With neither, it lists every save filed
 * under a property.
 */
export default function SavedLegalDocsList({
  project,
  propertyName,
  propertyStreet,
}: {
  project?: string | null;
  propertyName?: string | null;
  propertyStreet?: string | null;
}) {
  const saved = useSavedLegalDocs(project ?? null);
  const rows = useMemo(() => {
    if (saved.status !== 'ok') return [];
    const list = [...saved.data].reverse();
    if (project) return list;
    const withProperty = list.filter((r) => r.property.trim());
    const needles = [propertyName, propertyStreet]
      .map((s) => (s || '').trim().toLowerCase())
      .filter(Boolean);
    if (!needles.length) return withProperty;
    return withProperty.filter((r) => {
      const p = r.property.toLowerCase();
      return needles.some((n) => p.includes(n));
    });
  }, [saved, project, propertyName, propertyStreet]);

  const emptyText = project
    ? 'No saved documents for this project yet — save one from the Legal page.'
    : propertyName
      ? `No saved documents for ${propertyName} yet — save one from the Legal page.`
      : 'No saved legal documents yet — save one from the Legal page.';

  return (
    <div>
      <h3 className="pt-h2">Saved documents</h3>
      {saved.status === 'loading' && <p className="pt-empty">Loading saved documents…</p>}
      {saved.status === 'error' && <p className="pt-empty">Couldn’t load saved documents.</p>}
      {saved.status === 'ok' && rows.length === 0 && <p className="pt-empty">{emptyText}</p>}
      {saved.status === 'ok' && rows.length > 0 && (
        <div className="pt-table-wrap">
          <table className="pt-table">
            <thead>
              <tr>
                <th>Document</th>
                <th>Filed under</th>
                <th>Date</th>
                <th>Counterparty</th>
                <th>Links</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id || r.docId}>
                  <td>{r.document}</td>
                  <td>{r.project || r.property || '—'}</td>
                  <td>{r.date || '—'}</td>
                  <td>{r.counterparty || '—'}</td>
                  <td>
                    {r.docUrl ? (
                      <a href={r.docUrl} target="_blank" rel="noreferrer">Google Doc</a>
                    ) : '—'}
                    {r.docUrl && r.pdfUrl ? ' · ' : ''}
                    {r.pdfUrl ? (
                      <a href={r.pdfUrl} target="_blank" rel="noreferrer">PDF</a>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
