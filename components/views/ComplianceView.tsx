'use client';

import { useMemo, useState } from 'react';
import { useCompliance } from '@/lib/hooks';

// Compliance master view (Dec 12, 2026): every entity registration from
// Zoho CRM's LLC Compliance pipeline, via the "HG-Hub Compliance" sheet,
// with annual due dates and filing history by year (prior years included,
// as Samer asked). Read-only; Zoho stays the source of truth and the sheet
// is refreshed manually. EINs stay on the sheet — never sent to the Hub.

const STATUS_ORDER = ['Overdue', 'Due within 30 days', 'Scheduled', 'No tasks in Zoho', 'Dissolve Needed', 'Dissolved'];

// Hub shows filing history through 2027; later years stay on the sheet.
const LAST_VISIBLE_YEAR = 2027;

function statusClass(status: string): string {
  if (status === 'Overdue') return 'pt-pill pt-comp-bad';
  if (status === 'Due within 30 days' || status === 'Dissolve Needed') return 'pt-pill pt-comp-warn';
  if (status === 'Dissolved') return 'pt-pill pt-comp-grey';
  if (status === 'Scheduled') return 'pt-pill pt-comp-good';
  return 'pt-pill';
}

/** "Filed 2025-09-01" → "Filed Sep 1"; anything else shows as written. */
function yearCell(value: string): string {
  const m = value.match(/^(Filed|Due)\s+(\d{4})-(\d{2})-(\d{2})/i);
  if (!m) return value;
  const d = new Date(Date.UTC(Number(m[2]), Number(m[3]) - 1, Number(m[4])));
  const md = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
  return `${m[1]} ${md}`;
}

export default function ComplianceView() {
  const comp = useCompliance();
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState('All');
  const TABS = ['All', 'Annual Report', 'DCA Renewal', 'UEZ Renewal', 'MDRR Filing'];
  const tabCounts = useMemo(() => {
    const m = new Map<string, number>([['All', comp.data.length]]);
    for (const r of comp.data) m.set(r.registration, (m.get(r.registration) || 0) + 1);
    return m;
  }, [comp.data]);
  const inTab = useMemo(
    () => (tab === 'All' ? comp.data : comp.data.filter((r) => r.registration === tab)),
    [comp.data, tab],
  );

  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of inTab) m.set(r.status, (m.get(r.status) || 0) + 1);
    return m;
  }, [inTab]);

  const nextDue = useMemo(() => {
    const dated = inTab
      .filter((r) => r.next_due && r.status !== 'Dissolved')
      .sort((a, b) => a.next_due.localeCompare(b.next_due));
    return dated[0] || null;
  }, [inTab]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return inTab;
    return inTab.filter((r) =>
      [r.entity, r.registration, r.agency, r.category, r.deal_name].some((v) => v.toLowerCase().includes(q)),
    );
  }, [inTab, query]);

  const years = (comp.data[0]?.years.map((y) => y.year) || []).filter((y) => Number(y) <= LAST_VISIBLE_YEAR);

  return (
    <div>
      <h2 className="pt-h2">Compliance</h2>
      <p className="pt-sub">
        {inTab.length} registrations
        {STATUS_ORDER.filter((s) => counts.get(s)).map((s) => ` · ${counts.get(s)} ${s.toLowerCase()}`).join('')}
        {nextDue ? ` · Next due ${nextDue.next_due} (${nextDue.entity})` : ''}
        {comp.asOf ? ` · Sheet as of ${comp.asOf}` : ''}
      </p>
      <p className="pt-sub">
        Year in <span className="pt-comp-doc">green</span> = document on file in HG-Hub Compliance (click to open) ·
        <span className="pt-comp-missing"> red</span> = filed or past due, document missing · plain = not due yet
      </p>
      <div className="pt-tabs" role="tablist" aria-label="Filing type">
        {TABS.map((t) => (
          <button key={t} type="button" role="tab" aria-selected={tab === t}
            className={'pt-tab' + (tab === t ? ' pt-tab-on' : '')} onClick={() => setTab(t)}>
            {t} ({tabCounts.get(t) || 0})
          </button>
        ))}
      </div>
      <div className="pt-comp-bar">
        <input
          className="dash-input pt-comp-search"
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search entity, registration, agency…"
          aria-label="Search compliance"
        />
        {query && <span className="pt-comp-count">{shown.length} shown</span>}
      </div>
      {comp.status === 'loading' ? (
        <p className="pt-empty">Loading compliance…</p>
      ) : comp.status === 'error' ? (
        <p className="pt-notice">Couldn&rsquo;t load the Compliance sheet. {comp.message || 'Try again in a moment.'}</p>
      ) : shown.length === 0 ? (
        <p className="pt-empty">No registrations match.</p>
      ) : (
        <div className="pt-table-wrap pt-comp-wrap">
          <table className="pt-table pt-comp-table">
            <thead>
              <tr>
                <th>Entity</th>
                <th>Registration</th>
                <th>Category</th>
                <th>Agency</th>
                <th>Jurisdiction</th>
                <th>Standing</th>
                <th>Annual Due</th>
                <th>Next Due</th>
                <th>Status</th>
                {years.map((y) => <th key={y} className="pt-comp-year">{y}</th>)}
              </tr>
            </thead>
            <tbody>
              {shown.map((r, i) => (
                <tr key={`${r.deal_name}-${i}`} className={r.status === 'Dissolved' ? 'pt-comp-dissolved' : undefined}>
                  <td className="pt-comp-entity" title={r.entity}>{r.entity}</td>
                  <td className="pt-nowrap">{r.registration}</td>
                  <td className="pt-nowrap">{r.category}</td>
                  <td>{r.agency}</td>
                  <td className="pt-nowrap">{r.jurisdiction}</td>
                  <td className="pt-nowrap">{r.standing}</td>
                  <td className="pt-nowrap">{r.annual_due}</td>
                  <td className="pt-nowrap">{r.next_due}</td>
                  <td className="pt-nowrap"><span className={statusClass(r.status)}>{r.status}</span></td>
                  {r.years.filter((y) => Number(y.year) <= LAST_VISIBLE_YEAR).map((y) => {
                    // Green = document on file (click opens it). Red = filed,
                    // or due date already passed, with no document. Future
                    // Due years and empty years stay plain — nothing to file
                    // yet. No red at all when Drive couldn't be checked.
                    const due = y.value.match(/^Due\s+(\d{4}-\d{2}-\d{2})/i);
                    const missing = !y.doc_url && r.docs_checked !== false &&
                      (/^Filed/i.test(y.value) || (!!due && due[1] <= new Date().toISOString().slice(0, 10)));
                    return (
                      <td key={y.year}
                        className={'pt-nowrap pt-comp-year' + (missing ? ' pt-comp-missing' : '')}
                        title={y.doc_name || y.value || undefined}>
                        {y.doc_url ? (
                          <a className="pt-comp-doc" href={y.doc_url} target="_blank" rel="noreferrer">
                            {yearCell(y.value) || y.year}
                          </a>
                        ) : (
                          yearCell(y.value)
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
