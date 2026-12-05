'use client';

import { useMemo } from 'react';
import { useAfLeases, useAfRentRoll, usePropertyPortfolios } from '@/lib/hooks';
import { useDashboard } from '../DashboardContext';

// Leasing — leases expiring in 2026 plus vacancy, from the AppFolio Rent Roll
// and Lease Expiration Detail exports. Filtered by the selected portfolio and
// the sidebar-picked property, like the Overview table.

const fmtUsd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });

const VACANT = (s: string) => s.startsWith('Vacant') || s.startsWith('Notice');

function parseDate(d: string): number {
  const t = Date.parse(d);
  return Number.isNaN(t) ? 0 : t;
}

export default function SkLeasingView() {
  const { portfolio, selectedProperty } = useDashboard();
  const rr = useAfRentRoll();
  const le = useAfLeases();
  const pp = usePropertyPortfolios();

  const portfolioByProperty = useMemo(() => {
    const m = new Map<string, string>();
    for (const r of pp.data) m.set(r.property.toUpperCase(), r.portfolio);
    return m;
  }, [pp.data]);

  const inScope = (property: string) => {
    if (selectedProperty && property !== selectedProperty) return false;
    if (portfolio && (portfolioByProperty.get(property.toUpperCase()) || '') !== portfolio) return false;
    return true;
  };

  const units = useMemo(() => rr.data.filter((u) => inScope(u.property)), [rr.data, portfolio, portfolioByProperty, selectedProperty]);
  const expirations = useMemo(
    () => le.data.filter((e) => inScope(e.property)).sort((a, b) => parseDate(a.lease_expires) - parseDate(b.lease_expires)),
    [le.data, portfolio, portfolioByProperty, selectedProperty],
  );

  const stats = useMemo(() => {
    const total = units.length;
    const vacant = units.filter((u) => VACANT(u.status)).length;
    const rentExpiring = expirations.reduce((sum, e) => sum + (e.rent || 0), 0);
    return { total, vacant, occ: total ? Math.round((100 * (total - vacant)) / total) : 0, rentExpiring };
  }, [units, expirations]);

  const vacancyByProperty = useMemo(() => {
    const m = new Map<string, { total: number; vacant: number }>();
    for (const u of units) {
      const cur = m.get(u.property) || { total: 0, vacant: 0 };
      cur.total += 1;
      if (VACANT(u.status)) cur.vacant += 1;
      m.set(u.property, cur);
    }
    return [...m.entries()]
      .map(([property, v]) => ({ property, ...v, occ: v.total ? Math.round((100 * (v.total - v.vacant)) / v.total) : 0 }))
      .sort((a, b) => a.property.localeCompare(b.property));
  }, [units]);

  const vacantUnits = useMemo(
    () => units.filter((u) => VACANT(u.status)).sort((a, b) => a.property.localeCompare(b.property) || a.unit.localeCompare(b.unit)),
    [units],
  );

  const loading = rr.status === 'loading' || le.status === 'loading';
  const error = rr.status === 'error' || le.status === 'error';

  return (
    <div>
      <h2 className="pt-h2">Leasing</h2>
      <p className="pt-sub">
        {stats.total} units · {stats.occ}% occupied · {stats.vacant} vacant or on notice
        {' · '}{expirations.length} leases expiring in 2026 ({fmtUsd.format(stats.rentExpiring)}/mo)
        {rr.asOf ? ` · Snapshot as of ${rr.asOf}` : ''}
        {portfolio ? ` · ${portfolio}` : ''}
        {selectedProperty ? ` · ${selectedProperty}` : ''}
      </p>
      {loading && <p className="pt-empty">Loading leasing…</p>}
      {error && <p className="pt-empty">Couldn&rsquo;t load leasing from AppFolio.</p>}
      {!loading && !error && (
        <>
          <h3 className="pt-h3">Leases expiring in 2026</h3>
          {expirations.length === 0 ? (
            <p className="pt-empty">No leases expiring in 2026 in this selection.</p>
          ) : (
            <div className="pt-table-wrap">
              <table className="pt-table">
                <thead>
                  <tr>
                    <th>Expires</th>
                    <th>Property</th>
                    <th>Unit</th>
                    <th>Tenant</th>
                    <th className="pt-num">Rent</th>
                  </tr>
                </thead>
                <tbody>
                  {expirations.map((e, i) => (
                    <tr key={i}>
                      <td>{e.lease_expires}</td>
                      <td>{e.property}</td>
                      <td>{e.unit}</td>
                      <td>{e.tenant}</td>
                      <td className="pt-num">{e.rent != null ? fmtUsd.format(e.rent) : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <h3 className="pt-h3">Vacancy by property</h3>
          {vacancyByProperty.length === 0 ? (
            <p className="pt-empty">No units in this selection.</p>
          ) : (
            <div className="pt-table-wrap">
              <table className="pt-table">
                <thead>
                  <tr>
                    <th>Property</th>
                    <th className="pt-num">Units</th>
                    <th className="pt-num">Occupied</th>
                    <th className="pt-num">Vacant</th>
                    <th className="pt-num">Occupancy</th>
                  </tr>
                </thead>
                <tbody>
                  {vacancyByProperty.map((v) => (
                    <tr key={v.property}>
                      <td>{v.property}</td>
                      <td className="pt-num">{v.total}</td>
                      <td className="pt-num">{v.total - v.vacant}</td>
                      <td className="pt-num">{v.vacant}</td>
                      <td className="pt-num">{v.occ}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <h3 className="pt-h3">Vacant units</h3>
          {vacantUnits.length === 0 ? (
            <p className="pt-empty">No vacant units in this selection.</p>
          ) : (
            <div className="pt-table-wrap">
              <table className="pt-table">
                <thead>
                  <tr>
                    <th>Property</th>
                    <th>Unit</th>
                    <th>Status</th>
                    <th>Sqft</th>
                  </tr>
                </thead>
                <tbody>
                  {vacantUnits.map((u, i) => (
                    <tr key={i}>
                      <td>{u.property}</td>
                      <td>{u.unit}</td>
                      <td>{u.status}</td>
                      <td>{u.sqft || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  );
}
