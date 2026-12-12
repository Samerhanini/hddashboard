'use client';

import * as d3 from 'd3';
import { afMatch, COLORS, ownerContractsForProject, qbMatch, subcontractsForProject } from '@/lib/rules';
import { useAfLoans, useAfSpend, useQbAr, useQbContracts, useQbOwnerContracts, useQbSales } from '@/lib/hooks';
import type { AppfolioLoanRow, AppfolioSpendRow, QbContractRow, QbOwnerContractRow } from '@/lib/types';
import { qbCompanyForDept } from '@/lib/qbCompanies';
import { useDashboard } from '../DashboardContext';

const fmtNum = d3.format(',');
const fmtUsd = d3.format('$,.0f');

/** QuickBooks card: the project's figures from its department's QuickBooks company (lib/qbCompanies.ts). */
export function QuickBooksCard() {
  const { project, dept, selectView, hasFeature } = useDashboard();
  const co = qbCompanyForDept(dept);
  const s = useQbSales(co?.key ?? null), a = useQbAr(co?.key ?? null);
  const loading = !!co && (s.status === 'loading' || a.status === 'loading');
  const live = s.source === 'live';

  let body: React.ReactNode = null;
  const msg = (t: string) => <div className="pt-empty">{t}</div>;
  if (!co) body = msg('This department has no QuickBooks company linked to the hub.');
  else if (loading) body = null;
  else if (s.status === 'error' || a.status === 'error') body = msg('Couldn’t load QuickBooks right now. Try again in a minute.');
  else if (project && s.status === 'ok' && a.status === 'ok') {
    if (s.source === 'sample' && !s.data.length) body = msg(`${co.name} isn’t connected to the hub yet. An admin can connect it in Settings → Connections.`);
    else {
      const sale = qbMatch(s.data, project), ar = qbMatch(a.data, project);
      if (!sale && !ar) body = msg(`No ${co.name} QuickBooks customer matches this project. Customers are matched by building number and job number, e.g. UC153HAL-J04 → “153 Halsey J04”.`);
      else {
        const cust = (sale || ar)!;
        const custName = String(cust.full_name || cust.customer).replace(/^Total(\s+for)?\s+/i, '');
        const buckets: [string, number][] = ar ? [['Current', ar.current], ['1–30 days', ar.d1_30], ['31–60 days', ar.d31_60], ['61–90 days', ar.d61_90], ['91+ days', ar.d91_plus]] : [];
        const colors = ['var(--color-good, #3c8d5a)', COLORS[0], COLORS[1 % COLORS.length], 'var(--color-warn)', 'var(--color-bad)'];
        body = (
          <>
            <div className="pt-qb">
              <div><div className="pt-qb-label">Invoiced to date</div><div className="pt-qb-val">{fmtUsd(sale ? sale.total_sales : 0)}</div></div>
              <div><div className="pt-qb-label">Open balance (A/R)</div><div className={'pt-qb-val' + (ar && ar.total > 0 ? ' pt-warn' : '')}>{fmtUsd(ar ? ar.total : 0)}</div></div>
              <div><div className="pt-qb-label">Over 90 days past due</div><div className={'pt-qb-val' + (ar && ar.d91_plus > 0 ? ' pt-bad' : '')}>{fmtUsd(ar ? ar.d91_plus : 0)}</div></div>
            </div>
            {ar && ar.total > 0 && (
              <>
                <div className="pt-qb-aging">
                  {buckets.map(([n, v], i) => (v ? <span key={n} style={{ width: (100 * v) / ar.total + '%', background: colors[i] }} title={n + ': ' + fmtUsd(v)} /> : null))}
                </div>
                <div className="pt-qb-legend">
                  {buckets.map(([n, v], i) => (v ? <span key={n}><i style={{ background: colors[i] }} />{n + ' ' + fmtUsd(v)}</span> : null))}
                </div>
              </>
            )}
            <div className="pt-empty">QuickBooks customer: {custName}</div>
          </>
        );
      }
    }
  }

  return (
    <section className="pt-card" id="project-quickbooks">
      <div className="pt-proj-head">
        <h2 className="pt-h2">{project ? project.name + ' — QuickBooks' : 'QuickBooks'}</h2>
        <div style={{ display: 'flex', gap: 8, flex: 'none', marginLeft: 'auto' }}>
          {hasFeature('resources') && <button type="button" className="pt-print-btn" onClick={() => selectView('resources')}>Resources</button>}
        </div>
      </div>
      <p className="pt-sub">{co ? `From QuickBooks Online · ${co.name} · all dates${live ? '' : s.status === 'ok' && s.data.length ? ' · sample data' : ''}` : 'QuickBooks Online'}</p>
      <div className={loading ? 'dash-skeleton' : undefined} style={loading ? { minHeight: 80 } : undefined}>{body}</div>
    </section>
  );
}

const fmtD = d3.utcFormat('%b %-d, %Y');
const parseD = d3.utcParse('%Y-%m-%d');
const usd = (v: number | null | undefined) => (v == null ? '—' : fmtUsd(v));
const longDate = (v: string | undefined) => { const d = v ? parseD(v.slice(0, 10)) : null; return d ? d3.utcFormat('%B %-d, %Y')(d) : 'unknown date'; };

interface Col<T> { label: string; num?: boolean; fmt: (r: T) => string }
function Table<T>({ cols, rows, rowKey }: { cols: Col<T>[]; rows: T[]; rowKey: (r: T) => string }) {
  return (
    <div className="pt-table-wrap">
      <table className="pt-table">
        <thead><tr>{cols.map((c) => <th key={c.label} className={c.num ? 'pt-num' : undefined}>{c.label}</th>)}</tr></thead>
        <tbody>{rows.map((r) => <tr key={rowKey(r)}>{cols.map((c) => <td key={c.label} className={c.num ? 'pt-num' : undefined}>{c.fmt(r)}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}

/** AppFolio card (afTitle + afBody). HD only. */
export function AppFolioCard() {
  const { project, selectView, hasFeature } = useDashboard();
  const s = useAfSpend(), l = useAfLoans();
  const loading = s.status === 'loading' || l.status === 'loading';

  let body: React.ReactNode = null;
  if (s.status === 'error' || l.status === 'error') body = <div className="pt-empty">Failed to load</div>;
  else if (project && s.status === 'ok' && l.status === 'ok') {
    const spend = afMatch(s.data, project), loans = afMatch(l.data, project);
    if (!spend.length && !loans.length) {
      body = <div className="pt-empty">No AppFolio property matches this project. Properties are matched by building number and street, e.g. HD609BRO → 609 Broad St.</div>;
    } else {
      const propCol: Col<AppfolioSpendRow> = { label: 'Property', fmt: (r) => (r.property || '') + (r.street ? ' · ' + r.street : '') };
      const noBills = <div className="pt-empty">No bills recorded in AppFolio for this property.</div>;
      body = (
        <>
          <div className="pt-af-sec">
            <h3 className="pt-af-h3">Loan</h3>
            {!loans.length ? <div className="pt-empty">No active loans recorded in AppFolio for this property.</div> : (
              <Table<AppfolioLoanRow> rowKey={(r) => r.loan_id} rows={loans.slice().sort((a, b) => (b.balance || 0) - (a.balance || 0))} cols={[
                { label: 'Lender', fmt: (r) => r.lender || '—' },
                { label: 'Property', fmt: (r) => r.street || '—' },
                { label: 'Balance', num: true, fmt: (r) => usd(r.balance) },
                { label: 'Rate', num: true, fmt: (r) => (r.interest_rate == null ? '—' : r.interest_rate.toFixed(2) + '%') },
                { label: 'Monthly payment', num: true, fmt: (r) => usd(r.monthly_payment) },
                { label: 'Matures', fmt: (r) => { const d = r.maturity_date ? parseD(String(r.maturity_date).slice(0, 10)) : null; return d ? fmtD(d) : '—'; } },
              ]} />
            )}
          </div>
          <div className="pt-af-sec">
            <h3 className="pt-af-h3">Spent to date</h3>
            {!spend.length ? noBills : <Table<AppfolioSpendRow> rowKey={(r) => r.property_id} rows={spend} cols={[propCol, { label: 'Bills', num: true, fmt: (r) => fmtNum(r.bills_to_date || 0) }, { label: 'Spent to date', num: true, fmt: (r) => usd(r.spent_to_date) }]} />}
          </div>
          <div className="pt-af-sec">
            <h3 className="pt-af-h3">Spend year to date ({new Date().getFullYear()})</h3>
            {!spend.length ? noBills : <Table<AppfolioSpendRow> rowKey={(r) => r.property_id} rows={spend} cols={[propCol, { label: 'Bills', num: true, fmt: (r) => fmtNum(r.bills_ytd || 0) }, { label: 'Spend YTD', num: true, fmt: (r) => usd(r.spend_ytd) }]} />}
          </div>
        </>
      );
    }
  }

  return (
    <section className="pt-card" id="project-appfolio">
      <div className="pt-proj-head">
        <h2 className="pt-h2">{project ? project.name + ' — AppFolio' : 'AppFolio'}</h2>
        <div style={{ display: 'flex', gap: 8, flex: 'none', marginLeft: 'auto' }}>
          {hasFeature('resources') && <button type="button" className="pt-print-btn" onClick={() => selectView('resources')}>Resources</button>}
        </div>
      </div>
      <p className="pt-sub">From AppFolio · snapshot of {longDate(s.asOf)} · spend is bill amounts, paid and unpaid{s.source === 'sample' ? ' · sample data' : ''}</p>
      <div className={loading ? 'dash-skeleton' : undefined} style={loading ? { minHeight: 120 } : undefined}>{body}</div>
    </section>
  );
}

/** One contracts table with a totals line. */
function ContractTable<T extends { billed: number; paid: number; amount: number | null }>({ rows, rowKey, first, second }: {
  rows: T[]; rowKey: (r: T) => string; first: Col<T>; second: Col<T>;
}) {
  const sum = (f: (r: T) => number) => rows.reduce((a, r) => a + f(r), 0);
  const amt = rows.some((r) => r.amount != null) ? fmtUsd(sum((r) => r.amount || 0)) : '—';
  return (
    <div className="pt-table-wrap">
      <table className="pt-table pt-contracts">
        <thead><tr>
          <th>{first.label}</th><th>{second.label}</th>
          <th className="pt-num">Contract amount</th><th className="pt-num">Billed to date</th><th className="pt-num">Paid to date</th><th className="pt-num">Not paid yet</th>
        </tr></thead>
        <tbody>{rows.map((r) => (
          <tr key={rowKey(r)}>
            <td>{first.fmt(r)}</td><td>{second.fmt(r)}</td>
            <td className="pt-num" title={r.amount == null ? 'No contract amount recorded in QuickBooks' : undefined}>{usd(r.amount)}</td>
            <td className="pt-num">{fmtUsd(r.billed)}</td>
            <td className="pt-num">{fmtUsd(r.paid)}</td>
            <td className={'pt-num' + (r.billed - r.paid > 0.5 ? ' pt-warn' : '')}>{fmtUsd(r.billed - r.paid)}</td>
          </tr>
        ))}</tbody>
        {rows.length > 1 && (
          <tfoot><tr>
            <td>Total</td><td>{rows.length} contracts</td>
            <td className="pt-num">{amt}</td><td className="pt-num">{fmtUsd(sum((r) => r.billed))}</td>
            <td className="pt-num">{fmtUsd(sum((r) => r.paid))}</td><td className="pt-num">{fmtUsd(sum((r) => r.billed - r.paid))}</td>
          </tr></tfoot>
        )}
      </table>
    </div>
  );
}

/** Contracts card (Dec 12, 2026, Samer): every owner contract and subcontract of the project, from its
 * department's QuickBooks company: contract amount, billed to date, paid to date. Read only. */
export function ContractsCard() {
  const { project, dept } = useDashboard();
  const co = qbCompanyForDept(dept);
  const o = useQbOwnerContracts(co?.key ?? null), c = useQbContracts(co?.key ?? null);
  if (!co) return null;
  const loading = o.status === 'loading' || c.status === 'loading';
  const sample = o.status === 'ok' && o.source === 'sample';
  const notConnected = sample && !o.data.length;
  const byBilled = <T extends { billed: number }>(a: T, b: T) => b.billed - a.billed;
  const owner = o.status === 'ok' ? ownerContractsForProject(o.data, project).sort(byBilled) : [];
  const subs = c.status === 'ok' ? subcontractsForProject(c.data, project).sort(byBilled) : [];
  const shortDate = (v: string) => { const d = v ? parseD(v.slice(0, 10)) : null; return d ? fmtD(d) : '—'; };

  let body: React.ReactNode = null;
  if (loading) body = null;
  else if (o.status === 'error' || c.status === 'error') body = <div className="pt-empty">Couldn’t load contracts from QuickBooks right now. Try again in a minute.</div>;
  else if (notConnected) body = <div className="pt-empty">{co.name} isn’t connected to the hub yet. An admin can connect it in Settings → Connections.</div>;
  else body = (
    <>
      <div className="pt-af-sec">
        <h3 className="pt-af-h3">Owner contracts <span className="pt-contracts-note">what we bill the owner</span></h3>
        {!owner.length ? <div className="pt-empty">No {co.name} invoices match this project in QuickBooks.</div> : (
          <ContractTable<QbOwnerContractRow> rows={owner} rowKey={(r) => r.id}
            first={{ label: 'Customer', fmt: (r) => r.customer }}
            second={{ label: 'Invoices', fmt: (r) => `${fmtNum(r.invoices)} · last ${shortDate(r.last_invoice)}` }} />
        )}
      </div>
      <div className="pt-af-sec">
        <h3 className="pt-af-h3">Subcontracts <span className="pt-contracts-note">what subcontractors bill us</span></h3>
        {!subs.length ? <div className="pt-empty">No {co.name} subcontractor bills match this project in QuickBooks. Bills are matched by their number, e.g. UC153HAL-S21AIR1-R01 → 153 Halsey job 21.</div> : (
          <ContractTable<QbContractRow> rows={subs} rowKey={(r) => r.key}
            first={{ label: 'Subcontractor', fmt: (r) => r.vendor }}
            second={{ label: 'Contract', fmt: (r) => `${r.code || 'No job number'} · ${fmtNum(r.bills)} bill${r.bills === 1 ? '' : 's'}` }} />
        )}
      </div>
      <p className="pt-sub">Billed and paid come from QuickBooks. A contract amount shows once it is recorded in QuickBooks: a budget for the customer (owner contracts) or a purchase order numbered like the bills (subcontracts).</p>
    </>
  );

  return (
    <section className="pt-card" id="project-contracts">
      <div className="pt-proj-head"><h2 className="pt-h2">Contracts</h2></div>
      <p className="pt-sub">From QuickBooks Online · {co.name} · all dates{sample && !notConnected ? ' · sample data' : ''}</p>
      <div className={loading ? 'dash-skeleton' : undefined} style={loading ? { minHeight: 120 } : undefined}>{body}</div>
    </section>
  );
}
