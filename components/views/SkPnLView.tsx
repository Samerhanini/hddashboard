'use client';

import { useMemo } from 'react';
import { useAfIncomeStatement } from '@/lib/hooks';

// P&L — AppFolio's Income Statement, live via the Reports API with the Dec 5,
// 2026 snapshot as fallback (the loader derives the Operating Income / NOI /
// Net Income headline from the live accounts). AppFolio has no report literally
// named "Profit & Loss"; this is its P&L equivalent. The statement is
// consolidated across all properties + corporate entities, YTD, cash basis —
// it does not split by property, so the portfolio filter does not change it.

const fmtUsd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });

function findAmount(rows: { name: string; amount: number | null }[], name: string): number | null {
  const r = rows.find((x) => x.name === name);
  return r ? r.amount : null;
}

export default function SkPnLView() {
  const s = useAfIncomeStatement();

  const headline = useMemo(() => ({
    income: findAmount(s.data, 'Total Operating Income'),
    noi: findAmount(s.data, 'NOI - Net Operating Income'),
    net: findAmount(s.data, 'Net Income'),
  }), [s.data]);

  const loading = s.status === 'loading';
  const error = s.status === 'error';

  return (
    <div>
      <h2 className="pt-h2">P &amp; L</h2>
      <p className="pt-sub">
        Portfolio-wide · YTD Jan 1{s.asOf ? ` – ${s.asOf}` : ''} · cash basis
        {s.asOf ? ` · ${s.source === 'live' ? 'Live' : 'Snapshot'} as of ${s.asOf}` : ''}
      </p>
      {!loading && !error && (
        <p className="pt-sub">
          Operating income {headline.income != null ? fmtUsd.format(headline.income) : '—'}
          {' · '}NOI {headline.noi != null ? fmtUsd.format(headline.noi) : '—'}
          {' · '}Net income {headline.net != null ? fmtUsd.format(headline.net) : '—'}
        </p>
      )}
      {loading && <p className="pt-empty">Loading P &amp; L…</p>}
      {error && <p className="pt-empty">Couldn&rsquo;t load the P &amp; L from AppFolio.</p>}
      {!loading && !error && s.data.length > 0 && (
        <div className="pt-table-wrap">
          <table className="pt-table">
            <thead>
              <tr>
                <th>Account</th>
                <th className="pt-num">Jan 1{s.asOf ? ` – ${s.asOf}` : ''}</th>
              </tr>
            </thead>
            <tbody>
              {s.data.map((r, i) => {
                const isKey = r.name === 'NOI - Net Operating Income' || r.name === 'Net Income';
                const cls = isKey ? 'pt-pl-key' : r.is_total ? 'pt-pl-total' : r.amount == null ? 'pt-pl-head' : '';
                return (
                  <tr key={i} className={cls}>
                    <td style={{ paddingLeft: 8 + r.level * 14 }}>{r.name}</td>
                    <td className="pt-num">{r.amount == null ? '' : fmtUsd.format(r.amount)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
