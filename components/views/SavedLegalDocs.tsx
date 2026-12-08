'use client';

import { Fragment, useMemo, useState } from 'react';
import { useDashboard } from '@/components/DashboardContext';
import { useSavedLegalDocs } from '@/lib/hooks';
import type { SavedLegalDocRow } from '@/lib/types';

/**
 * Edit fields (Dec 8, 2026): the values tagged in the saved Google Doc. Saving
 * changes every copy of each edited value in the Doc and re-exports the PDF
 * (/api/legal-saved/fields, lib/server/legalFields.ts).
 */
function EditFields({ row, onDone }: { row: SavedLegalDocRow; onDone: () => void }) {
  const fields = row.fields || [];
  const [vals, setVals] = useState<Record<string, string>>(() => Object.fromEntries(fields.map((f) => [f.key, f.value])));
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const changes = fields.filter((f) => (vals[f.key] || '').trim() && (vals[f.key] || '').trim() !== f.value).map((f) => ({ key: f.key, value: vals[f.key].trim() }));
  const save = async () => {
    setBusy(true); setNote('');
    try {
      const res = await fetch('/api/legal-saved/fields', {
        method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: row.id, changes }),
      });
      const body = (await res.json().catch(() => ({}))) as { message?: string; missing?: string[]; pdfUpdated?: boolean };
      if (!res.ok) throw new Error(body.message || `Save failed (${res.status}).`);
      const parts = ['Updated in the Google Doc.'];
      if (body.pdfUpdated === false) parts.push('The PDF couldn’t be refreshed.');
      if (body.missing?.length) parts.push(`Not found in the Doc any more: ${body.missing.map((k) => fields.find((f) => f.key === k)?.label || k).join(', ')}.`);
      setNote(parts.join(' '));
      onDone();
    } catch (err) {
      setNote(err instanceof Error ? err.message : 'Save failed.');
    } finally { setBusy(false); }
  };
  return (
    <div className="pt-fields-edit">
      <div className="pt-form-fields">
        {fields.map((f) => (
          <label key={f.key} className="pt-form-field">
            <span>{f.label}</span>
            <input type="text" value={vals[f.key] ?? ''} onChange={(e) => setVals({ ...vals, [f.key]: e.target.value })} />
          </label>
        ))}
      </div>
      <div className="pt-paste-actions">
        <button type="button" className="pt-acc-save" disabled={busy || !changes.length} onClick={() => void save()}>
          {busy ? 'Updating the Doc…' : `Update ${changes.length || ''} field${changes.length === 1 ? '' : 's'}`.replace('  ', ' ')}
        </button>
      </div>
      {note && <p className="pt-paste-note">{note}</p>}
    </div>
  );
}

/**
 * Saved legal documents (Dec 6, 2026): the Google Doc + PDF pairs filed from
 * the Legal page, read from the "Legal" tab.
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
  const { canEdit } = useDashboard();
  const [open, setOpen] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const remove = async (r: SavedLegalDocRow) => {
    const what = `${r.document}${r.parties ? ` with ${r.parties}` : ''}${r.date ? ` (${r.date})` : ''}`;
    if (!window.confirm(`Delete ${what}?\n\nThe Google Doc and PDF go to Drive's trash (recoverable for 30 days) and the document leaves this list.`)) return;
    setDeleting(r.id); setNote('');
    try {
      const res = await fetch('/api/legal-saved/delete', {
        method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: r.id, docId: r.docId }),
      });
      const body = (await res.json().catch(() => ({}))) as { message?: string; trashed?: boolean };
      if (!res.ok) throw new Error(body.message || `Delete failed (${res.status}).`);
      setNote(body.trashed === false
        ? `${r.document} removed from the list, but its files couldn’t be moved to the trash. Delete them in Drive if you need to.`
        : `${r.document} deleted. Its Doc and PDF are in Drive’s trash.`);
      if (open === r.id) setOpen(null);
      saved.refresh?.();
    } catch (err) {
      setNote(err instanceof Error ? err.message : 'Delete failed.');
    } finally { setDeleting(null); }
  };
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
      {note && <p className="pt-paste-note">{note}</p>}
      {saved.status === 'ok' && rows.length === 0 && <p className="pt-empty">{emptyText}</p>}
      {saved.status === 'ok' && rows.length > 0 && (
        <div className="pt-table-wrap">
          <table className="pt-table">
            <thead>
              <tr>
                <th>Document</th>
                <th>Filed under</th>
                <th>Date</th>
                <th>Parties</th>
                <th>Links</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <Fragment key={r.id || r.docId}>
                <tr>
                  <td>{r.document}</td>
                  <td>{r.project || r.property || '—'}</td>
                  <td>{r.date || '—'}</td>
                  <td>{r.parties || '—'}</td>
                  <td>
                    {r.docUrl ? (
                      <a href={r.docUrl} target="_blank" rel="noreferrer">Google Doc</a>
                    ) : '—'}
                    {r.docUrl && r.pdfUrl ? ' · ' : ''}
                    {r.pdfUrl ? (
                      <a href={r.pdfUrl} target="_blank" rel="noreferrer">PDF</a>
                    ) : null}
                    {canEdit && r.id && (r.fields?.length || 0) > 0 && (
                      <>
                        {' · '}
                        <button type="button" className="pt-link-btn" onClick={() => setOpen(open === r.id ? null : r.id)}>
                          {open === r.id ? 'Close fields' : 'Edit fields'}
                        </button>
                      </>
                    )}
                    {canEdit && r.id && r.docId && (
                      <>
                        {' · '}
                        <button type="button" className="pt-link-btn pt-link-danger" disabled={deleting === r.id} onClick={() => void remove(r)}>
                          {deleting === r.id ? 'Deleting…' : 'Delete'}
                        </button>
                      </>
                    )}
                  </td>
                </tr>
                {open === r.id && (
                  <tr>
                    <td colSpan={5}><EditFields row={r} onDone={() => saved.refresh?.()} /></td>
                  </tr>
                )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
