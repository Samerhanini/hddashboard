import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { ApiRows, AppfolioIncomeStatementRow, AppfolioLeaseExpirationRow, AppfolioLoanRow, AppfolioRentRollRow, AppfolioSpendRow, AppfolioWorkOrderRow, QbArRow, QbContractRow, QbOwnerContractRow, QbSalesRow } from '../types';
import { cached } from './cache';
import type { QbCompanyKey } from '../qbCompanies';
import { columnTitles, flattenReport, qbConnection, qboGet, runReport, type ReportLine } from './quickbooks';
import { sampleAfIncomeStatement, sampleAfLeases, sampleAfLoans, sampleAfRentRoll, sampleAfSpend, sampleAfWorkOrders, sampleQbAr, sampleQbContracts, sampleQbOwnerContracts, sampleQbSales } from '../fixtures/finance';

// QuickBooks (qbSales, qbAR): live from the QuickBooks Reports API for the company asked for
// (lib/qbCompanies.ts) once it is connected in Settings → Connections. Urban Core shows sample rows
// until then; the other companies show none. Read only. Cached 10 minutes per server.
const qbFullName = (l: ReportLine) => [...l.parents, l.name].join(':');
const today = () => new Date().toISOString().slice(0, 10);

export async function loadQbSales(co: QbCompanyKey = 'UC'): Promise<ApiRows<QbSalesRow>> {
  if (!(await qbConnection(co))) return { rows: co === 'UC' ? sampleQbSales : [], source: 'sample' };
  return cached(`qb:${co}:sales`, async () => {
    // "All dates": QuickBooks has no all-dates macro on the API, so start well before the company.
    const r = await runReport(co, 'CustomerSales', { start_date: '2000-01-01', end_date: today(), accounting_method: 'Accrual' });
    const titles = columnTitles(r).map((t) => t.toLowerCase());
    const totalCol = Math.max(0, titles.lastIndexOf('total'));
    const rows: QbSalesRow[] = flattenReport(r)
      .filter((l) => l.name)
      .map((l) => ({ customer: l.name, full_name: qbFullName(l), id: l.id, is_total: l.isTotal, total_sales: l.values[totalCol] ?? l.values[l.values.length - 1] ?? 0 }));
    return { rows, source: 'live' as const, asOf: today() };
  }, 10 * 60 * 1000);
}

export async function loadQbAr(co: QbCompanyKey = 'UC'): Promise<ApiRows<QbArRow>> {
  if (!(await qbConnection(co))) return { rows: co === 'UC' ? sampleQbAr : [], source: 'sample' };
  return cached(`qb:${co}:ar`, async () => {
    const r = await runReport(co, 'AgedReceivables', { report_date: today(), aging_period: '30', num_periods: '4' });
    const titles = columnTitles(r).map((t) => t.toLowerCase());
    const col = (test: (t: string) => boolean) => titles.findIndex(test);
    const iCur = col((t) => t.startsWith('current')), i1 = col((t) => /^1\s*-\s*30/.test(t)), i31 = col((t) => /^31\s*-\s*60/.test(t));
    const i61 = col((t) => /^61\s*-\s*90/.test(t)), i91 = col((t) => /^91/.test(t)), iTot = col((t) => t === 'total');
    const v = (l: ReportLine, i: number) => (i >= 0 ? l.values[i] || 0 : 0);
    const rows: QbArRow[] = flattenReport(r)
      .filter((l) => l.name)
      .map((l) => ({ customer: l.name, full_name: qbFullName(l), id: l.id, is_total: l.isTotal, current: v(l, iCur), d1_30: v(l, i1), d31_60: v(l, i31), d61_90: v(l, i61), d91_plus: v(l, i91), total: v(l, iTot) }));
    return { rows, source: 'live' as const, asOf: today() };
  }, 10 * 60 * 1000);
}

// Subcontracts (Dec 12, 2026, Samer: "a section that lists all of the contracts, with amounts, billed to
// date, and paid to date" + "this should be pulled from qb"). Urban Core codes each subcontractor bill like
// UC153HAL-S21AIR1-R01: building 153 HAL, job 21 (S21 ↔ project J21), vendor AIR contract 1, requisition 1.
// A contract = building + job + vendor. Billed = bill totals; paid = billed minus what is still open.
// QuickBooks has no contract amounts yet (no purchase orders, Dec 12): the amount is the sum of purchase
// orders coded the same way for that vendor, so it fills in once POs are entered. Read only.
interface QbRef { value?: string; name?: string }
interface QbTxn { Id?: string; CustomerRef?: QbRef; DocNumber?: string; TxnDate?: string; TotalAmt?: number; Balance?: number; VendorRef?: QbRef; Line?: { Description?: string }[] }

/** "UC153HAL-S04ARD1-R01" → building 153, street HAL, job 4, code S04ARD1. "15STAT-R01" → no job. */
export function parseContractCode(doc: string): { bldg: string; street: string; job: string | null; code: string } | null {
  const m = String(doc || '').trim().toUpperCase().match(/^(?:[A-Z]{2})?(\d+)([A-Z]+)(?:-([A-Z0-9]+))?/);
  if (!m || m[2].length < 3) return null;
  const seg = m[3] || '';
  const jm = seg.match(/^S([0-9O]{2})/);
  const job = jm ? String(Number(jm[1].replace(/O/g, '0'))) : null;
  return { bldg: m[1], street: m[2].slice(0, 3), job, code: jm ? seg.replace(/^S[0-9O]{2}/, (x) => x.replace(/O/g, '0')) : '' };
}

async function queryAll<T>(co: QbCompanyKey, entity: string): Promise<T[]> {
  const out: T[] = [];
  for (let start = 1; start < 20000; start += 1000) {
    const r = await qboGet<{ QueryResponse?: Record<string, T[] | undefined> }>(co, 'query', { query: `select * from ${entity} startposition ${start} maxresults 1000` });
    const page = r.QueryResponse?.[entity] || [];
    out.push(...page);
    if (page.length < 1000) break;
  }
  return out;
}

export async function loadQbContracts(co: QbCompanyKey = 'UC'): Promise<ApiRows<QbContractRow>> {
  if (!(await qbConnection(co))) return { rows: co === 'UC' ? sampleQbContracts : [], source: 'sample' };
  return cached(`qb:${co}:contracts`, async () => {
    const [bills, pos] = await Promise.all([queryAll<QbTxn>(co, 'Bill'), queryAll<QbTxn>(co, 'PurchaseOrder').catch(() => [] as QbTxn[])]);
    const keyOf = (t: QbTxn) => {
      const p = parseContractCode(t.DocNumber || '') || parseContractCode(t.Line?.[0]?.Description || '');
      if (!p || !t.VendorRef?.value) return null;
      return { p, key: `${p.bldg}${p.street}|${p.job ?? ''}|${t.VendorRef.value}` };
    };
    const map = new Map<string, QbContractRow>();
    for (const b of bills) {
      const k = keyOf(b);
      if (!k) continue;
      let row = map.get(k.key);
      if (!row) {
        row = { key: k.key, bldg: k.p.bldg, street: k.p.street, job: k.p.job, vendor: b.VendorRef?.name || 'Unknown vendor', code: k.p.code, amount: null, billed: 0, paid: 0, bills: 0, last_bill: '' };
        map.set(k.key, row);
      }
      const total = Number(b.TotalAmt) || 0, open = Number(b.Balance) || 0;
      row.billed += total;
      row.paid += total - open;
      row.bills += 1;
      if ((b.TxnDate || '') > row.last_bill) row.last_bill = b.TxnDate || '';
    }
    for (const po of pos) {
      const k = keyOf(po);
      const row = k && map.get(k.key);
      if (row) row.amount = (row.amount || 0) + (Number(po.TotalAmt) || 0);
    }
    const r2 = (n: number) => Math.round(n * 100) / 100;
    const rows = [...map.values()].map((r) => ({ ...r, billed: r2(r.billed), paid: r2(r.paid) }));
    return { rows, source: 'live' as const, asOf: today() };
  }, 10 * 60 * 1000);
}

// Owner contracts: one row per QuickBooks customer we invoice (UrbanCore: the jobs under each building LLC).
// Billed = invoice totals; paid = billed minus what is still open. The amount is the customer's income
// budget in QuickBooks (Budgets, by customer), when one is set (only 153 Halsey J04 on Dec 12). Read only.
interface QbCustomer { Id?: string; DisplayName?: string; FullyQualifiedName?: string }
interface QbAccount { Id?: string; Classification?: string }
interface QbBudget { Active?: boolean; BudgetDetail?: { AccountRef?: QbRef; CustomerRef?: QbRef; Amount?: number }[] }

export async function loadQbOwnerContracts(co: QbCompanyKey = 'UC'): Promise<ApiRows<QbOwnerContractRow>> {
  if (!(await qbConnection(co))) return { rows: co === 'UC' ? sampleQbOwnerContracts : [], source: 'sample' };
  return cached(`qb:${co}:owner-contracts`, async () => {
    const [invoices, customers] = await Promise.all([queryAll<QbTxn>(co, 'Invoice'), queryAll<QbCustomer>(co, 'Customer')]);
    const custById = new Map(customers.map((c) => [String(c.Id), c]));
    const map = new Map<string, QbOwnerContractRow>();
    for (const inv of invoices) {
      const id = inv.CustomerRef?.value;
      if (!id) continue;
      let row = map.get(id);
      if (!row) {
        const c = custById.get(id);
        const name = c?.DisplayName || inv.CustomerRef?.name || 'Unknown customer';
        row = { id, customer: name, full_name: c?.FullyQualifiedName || name, is_total: false, amount: null, billed: 0, paid: 0, invoices: 0, last_invoice: '' };
        map.set(id, row);
      }
      const total = Number(inv.TotalAmt) || 0, open = Number(inv.Balance) || 0;
      row.billed += total;
      row.paid += total - open;
      row.invoices += 1;
      if ((inv.TxnDate || '') > row.last_invoice) row.last_invoice = inv.TxnDate || '';
    }
    // Contract amounts from budgets: income lines per customer. Best effort; never blocks the list.
    try {
      const [budgets, accounts] = await Promise.all([queryAll<QbBudget>(co, 'Budget'), queryAll<QbAccount>(co, 'Account')]);
      const revenue = new Set(accounts.filter((a) => a.Classification === 'Revenue').map((a) => String(a.Id)));
      const sums = new Map<string, number>();
      for (const b of budgets) {
        if (b.Active === false) continue;
        for (const d of b.BudgetDetail || []) {
          const cid = d.CustomerRef?.value, aid = d.AccountRef?.value;
          if (!cid || !aid || !revenue.has(aid)) continue;
          sums.set(cid, (sums.get(cid) || 0) + (Number(d.Amount) || 0));
        }
      }
      for (const [cid, v] of sums) { const row = map.get(cid); if (row && v) row.amount = Math.round(v * 100) / 100; }
    } catch (e) {
      console.error('QuickBooks budgets unavailable', e instanceof Error ? e.message : e);
    }
    const r2 = (n: number) => Math.round(n * 100) / 100;
    const rows = [...map.values()].map((r) => ({ ...r, billed: r2(r.billed), paid: r2(r.paid) }));
    return { rows, source: 'live' as const, asOf: today() };
  }, 10 * 60 * 1000);
}

// AppFolio: static JSON snapshots in data/. Falls back to sample rows while the files are missing.
// Accepts either a plain array of rows or { "as_of": "2026-11-17", "rows": [...] }.
const SNAPSHOT_DATE = process.env.APPFOLIO_SNAPSHOT_DATE || '2026-11-17';

async function readSnapshot<T>(file: string, sample: T[]): Promise<ApiRows<T>> {
  let text: string;
  try {
    text = await readFile(path.join(process.cwd(), 'data', file), 'utf8');
  } catch {
    return { rows: sample, source: 'sample', asOf: SNAPSHOT_DATE };
  }
  const json = JSON.parse(text) as T[] | { rows?: T[]; as_of?: string };
  const rows = Array.isArray(json) ? json : json.rows || [];
  const asOf = (!Array.isArray(json) && json.as_of) || SNAPSHOT_DATE;
  return { rows, source: 'snapshot', asOf };
}

export const loadAfSpend = () => readSnapshot<AppfolioSpendRow>('appfolio_spend.json', sampleAfSpend);
export const loadAfLoans = () => readSnapshot<AppfolioLoanRow>('appfolio_loans.json', sampleAfLoans);

// SK views (Dec 5 2026): snapshots from the Dec 5 AppFolio exports — Income
// Statement YTD 2026, Rent Roll, Lease Expirations, Work Orders.
export const loadAfIncomeStatement = () =>
  readSnapshot<AppfolioIncomeStatementRow>('appfolio_income_statement.json', sampleAfIncomeStatement);
export const loadAfRentRoll = () =>
  readSnapshot<AppfolioRentRollRow>('appfolio_rent_roll.json', sampleAfRentRoll);
export const loadAfLeases = () =>
  readSnapshot<AppfolioLeaseExpirationRow>('appfolio_lease_expirations.json', sampleAfLeases);
export const loadAfWorkOrders = () =>
  readSnapshot<AppfolioWorkOrderRow>('appfolio_work_orders.json', sampleAfWorkOrders);
