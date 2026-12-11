import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { ApiRows, AppfolioIncomeStatementRow, AppfolioLeaseExpirationRow, AppfolioLoanRow, AppfolioRentRollRow, AppfolioSpendRow, AppfolioWorkOrderRow, QbArRow, QbSalesRow } from '../types';
import { cached } from './cache';
import type { QbCompanyKey } from '../qbCompanies';
import { columnTitles, flattenReport, qbConnection, runReport, type ReportLine } from './quickbooks';
import { sampleAfIncomeStatement, sampleAfLeases, sampleAfLoans, sampleAfRentRoll, sampleAfSpend, sampleAfWorkOrders, sampleQbAr, sampleQbSales } from '../fixtures/finance';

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
