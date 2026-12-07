'use client';

import { useEffect, useMemo, useState } from 'react';
import { useAfLoans, useAfSpend, usePropertyPortfolios } from '@/lib/hooks';
import { useDashboard } from '../DashboardContext';
import SavedLegalDocsList from './SavedLegalDocs';

// Properties — every property in AppFolio (from the AppFolio snapshots), with
// spend and the loans on each one. Loans join to a property by building number
// and street, the same match the Finance tab uses.

const fmtUsd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });

function fmtMaturity(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso + (iso.length === 10 ? 'T00:00:00' : ''));
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat('en-US', { month: 'short', year: 'numeric' }).format(d);
}

export default function PropertiesView() {
  const { portfolio, selectedProperty, selectProperty } = useDashboard();
  const s = useAfSpend();
  const l = useAfLoans();
  const pp = usePropertyPortfolios();
  const [q, setQ] = useState('');

  // Portfolio per property, from the Properties tab of the Roles Matrix sheet.
  const portfolioByProperty = useMemo(() => {
    const m = new Map<string, string>();
    for (const r of pp.data) m.set(r.property.toUpperCase(), r.portfolio);
    return m;
  }, [pp.data]);

  // A property picked in the sidebar T4 list stops matching when the portfolio
  // filter changes to one that excludes it — clear the pick so the table
  // doesn't go empty. (Only once the portfolios have loaded.)
  useEffect(() => {
    if (!selectedProperty || !portfolio || pp.status !== 'ok') return;
    if ((portfolioByProperty.get(selectedProperty.toUpperCase()) || '') !== portfolio) selectProperty(null);
  }, [selectedProperty, portfolio, portfolioByProperty, pp.status, selectProperty]);

  const loansByKey = useMemo(() => {
    const m = new Map<string, typeof l.data>();
    for (const row of l.data) {
      const k = `${row.bldg_num}|${String(row.street_abbr).toUpperCase()}`;
      const arr = m.get(k) || [];
      arr.push(row);
      m.set(k, arr);
    }
    return m;
  }, [l.data]);

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return s.data
      .map((p) => {
        const k = `${p.bldg_num}|${String(p.street_abbr).toUpperCase()}`;
        return { ...p, loans: loansByKey.get(k) || [] };
      })
      .filter((p) => {
        if (selectedProperty && p.property !== selectedProperty) return false;
        if (portfolio && (portfolioByProperty.get(p.property.toUpperCase()) || '') !== portfolio) return false;
        if (!needle) return true;
        const hay = [p.property, p.street, p.city, ...p.loans.map((x) => x.lender)]
          .join(' ')
          .toLowerCase();
        return hay.includes(needle);
      })
      .sort((a, b) => a.property.localeCompare(b.property));
  }, [s.data, loansByKey, q, portfolio, portfolioByProperty, selectedProperty]);

  const loading = s.status === 'loading' || l.status === 'loading';
  const error = s.status === 'error' || l.status === 'error';

  return (
    <div>
      <h2 className="pt-h2">Properties</h2>
      <p className="pt-sub">
        {s.data.length} properties from AppFolio
        {s.asOf ? ` · Snapshot as of ${s.asOf}` : ''}
      </p>
      <p>
        <input
          className="dash-input"
          type="search"
          placeholder="Search properties, streets, lenders…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          aria-label="Search properties"
        />
      </p>
      {loading && <p className="pt-empty">Loading properties…</p>}
      {error && <p className="pt-empty">Couldn&rsquo;t load properties from AppFolio.</p>}
      {!loading && !error && rows.length === 0 && <p className="pt-empty">No properties match that search.</p>}
      {!loading && !error && rows.length > 0 && (
        <>
          <p className="pt-sub">
            Showing {rows.length} of {s.data.length} properties
            {portfolio ? ` · ${portfolio}` : ''}
            {selectedProperty ? ` · ${selectedProperty}` : ''}
          </p>
          <div className="pt-table-wrap">
            <table className="pt-table">
              <thead>
                <tr>
                  <th>Property</th>
                  <th>Address</th>
                  <th className="pt-num">Spend YTD</th>
                  <th className="pt-num">Bills YTD</th>
                  <th>Loans</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((p) => (
                  <tr key={p.property_id}>
                    <td>{p.property}</td>
                    <td>
                      {p.street}
                      {p.city ? `, ${p.city}` : ''}
                    </td>
                    <td className="pt-num">{fmtUsd.format(p.spend_ytd)}</td>
                    <td className="pt-num">{p.bills_ytd}</td>
                    <td>
                      {p.loans.length === 0
                        ? '—'
                        : p.loans.map((x) => (
                            <div key={x.loan_id}>
                              {x.lender} — {x.balance != null ? fmtUsd.format(x.balance) : '—'}
                              {x.interest_rate != null ? ` · ${x.interest_rate}%` : ''}
                              {x.maturity_date ? ` · due ${fmtMaturity(x.maturity_date)}` : ''}
                            </div>
                          ))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      {!loading && !error && (
        <SavedLegalDocsList
          propertyName={selectedProperty}
          propertyStreet={selectedProperty ? (s.data.find((p) => p.property === selectedProperty)?.street ?? null) : null}
        />
      )}
    </div>
  );
}
