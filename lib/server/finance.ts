import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { ApiRows, AppfolioIncomeStatementRow, AppfolioLeaseExpirationRow, AppfolioLoanRow, AppfolioRentRollRow, AppfolioSpendRow, AppfolioWorkOrderRow, QbArRow, QbContractRow, QbOwnerContractRow, QbSalesRow } from '../types';
import { cached } from './cache';
import type { QbCompanyKey } from '../qbCompanies';
import { columnTitles, flattenReport, qbConnection, qboGet, runReport, type ReportLine } from './quickbooks';
import { afDate, afIsoDate, afNum, afStr, appfolioReady, loadAfProperties, runAfReport, slug, streetKey, type AfRow } from './appfolio';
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

// AppFolio: live from the Reports API (lib/server/appfolio.ts) once the credentials are
// set, mapped into the exact shapes the snapshot files use so the SK views don't change.
// Any failure — not configured, API error, empty or unrecognizable answer — falls back
// to the static JSON snapshots in data/ (sample rows while those files are missing).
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

/**
 * Live first (cached 10 minutes), snapshot on any failure. Empty live rows count as
 * failure, and so does a mapping miss: each live loader below throws when its mapped
 * output is effectively empty (rows came back but the columns we guessed didn't), so
 * a wrong column name shows the snapshot, never a blank view.
 */
async function afLive<T>(key: string, load: () => Promise<ApiRows<T>>, fallback: () => Promise<ApiRows<T>>): Promise<ApiRows<T>> {
  if (!appfolioReady()) return fallback();
  try {
    const live = await cached(`appfolio:${key}`, load, 10 * 60 * 1000);
    if (!live.rows.length) throw new Error('empty');
    return live;
  } catch (e) {
    console.error(`AppFolio ${key} live load failed, using snapshot`, e instanceof Error ? e.message : e);
    return fallback();
  }
}

const r2 = (n: number) => Math.round(n * 100) / 100;

// Spend: the property list from Property Directory, with Bill Detail aggregated per
// property (all time, plus the current-year subset) — the shape of the Nov 26 snapshot.
async function liveAfSpend(): Promise<ApiRows<AppfolioSpendRow>> {
  const [{ properties }, bills] = await Promise.all([
    loadAfProperties(),
    runAfReport('bill_detail', { occurred_on_from: '2000-01-01', occurred_on_to: today() }),
  ]);
  const yearStart = `${new Date().getFullYear()}-01-01`;
  interface Agg { bills: Set<string>; spent: number; billsYtd: Set<string>; spentYtd: number }
  const byProperty = new Map<string, Agg>();
  bills.rows.forEach((row, i) => {
    const name = afStr(row, 'property_name', 'property');
    if (!name) return;
    const amount = afNum(row, 'amount', 'total_amount', 'bill_amount', 'total') ?? 0;
    const occurred = afIsoDate(row, 'occurred_on', 'bill_date', 'date', 'posted_on') || '';
    // Bill Detail may be one row per bill or per line item; count distinct bills when ids exist.
    const billId = afStr(row, 'bill_id', 'id') || `row-${i}`;
    const key = name.toUpperCase();
    let agg = byProperty.get(key);
    if (!agg) { agg = { bills: new Set(), spent: 0, billsYtd: new Set(), spentYtd: 0 }; byProperty.set(key, agg); }
    agg.bills.add(billId);
    agg.spent += amount;
    if (occurred >= yearStart) { agg.billsYtd.add(billId); agg.spentYtd += amount; }
  });
  const seen = new Set<string>();
  const rows: AppfolioSpendRow[] = properties.map((p) => {
    seen.add(p.name.toUpperCase());
    const agg = byProperty.get(p.name.toUpperCase());
    const k = streetKey(p.street || p.name);
    return {
      property_id: p.id || slug(p.name), property: p.name, street: p.street, city: p.city,
      bldg_num: k.bldg, street_abbr: k.abbr,
      bills_to_date: agg?.bills.size || 0, spent_to_date: r2(agg?.spent || 0),
      bills_ytd: agg?.billsYtd.size || 0, spend_ytd: r2(agg?.spentYtd || 0),
    };
  });
  // Properties with bills that the directory didn't list (hidden/renamed) still show.
  for (const [key, agg] of byProperty) {
    if (seen.has(key)) continue;
    const found = bills.rows.find((row) => afStr(row, 'property_name', 'property').toUpperCase() === key);
    const property = found ? afStr(found, 'property_name', 'property') : key;
    const k = streetKey(property);
    rows.push({
      property_id: slug(property), property, street: '', city: '',
      bldg_num: k.bldg, street_abbr: k.abbr,
      bills_to_date: agg.bills.size, spent_to_date: r2(agg.spent),
      bills_ytd: agg.billsYtd.size, spend_ytd: r2(agg.spentYtd),
    });
  }
  // Guard: directory rows exist even if Bill Detail mapped to nothing — all-zero
  // totals mean the amount/property columns missed, so fall back to the snapshot.
  if (!rows.some((r) => r.spent_to_date !== 0 || r.spend_ytd !== 0)) {
    throw new Error('AppFolio spend mapped to all-zero totals.');
  }
  return { rows, source: 'live', asOf: bills.asOf };
}

// Loans: the Loans report, joined to the property directory for street/city so the
// building-number + street join in the views keeps working.
async function liveAfLoans(): Promise<ApiRows<AppfolioLoanRow>> {
  const [{ properties }, loans] = await Promise.all([loadAfProperties(), runAfReport('loans')]);
  const byName = new Map(properties.map((p) => [p.name.toUpperCase(), p]));
  const rows: AppfolioLoanRow[] = loans.rows.map((row, i) => {
    const propertyName = afStr(row, 'property_name', 'property');
    const p = byName.get(propertyName.toUpperCase());
    const street = p?.street || afStr(row, 'property_address', 'address', 'street_address') || propertyName;
    const k = streetKey(street);
    const lender = afStr(row, 'lender', 'lender_name', 'loan_holder', 'holder');
    return {
      loan_id: afStr(row, 'loan_id', 'id') || `${slug(propertyName)}-${slug(lender)}-${i}`,
      lender,
      street: p?.street || street,
      bldg_num: k.bldg,
      street_abbr: k.abbr,
      balance: afNum(row, 'balance', 'current_balance', 'principal_balance', 'loan_balance', 'amount'),
      interest_rate: afNum(row, 'interest_rate', 'rate'),
      monthly_payment: afNum(row, 'monthly_payment', 'payment_amount', 'payment'),
      maturity_date: afIsoDate(row, 'maturity_date', 'maturity', 'loan_maturity_date'),
    };
  }).filter((r) => r.lender || r.balance !== null);
  // Guard: lenders mapped but every balance blank/zero means the balance column missed.
  if (!rows.some((r) => r.balance)) throw new Error('AppFolio loans mapped with no balances.');
  return { rows, source: 'live', asOf: loans.asOf };
}

// Income Statement: consolidated, cash basis, year to date — the Dec 5 snapshot's basis.
// Hierarchy depth comes from a level column when present, else the name's indentation;
// totals are the rows AppFolio labels Total/NOI/Net Income (or flags itself).
async function liveAfIncomeStatement(): Promise<ApiRows<AppfolioIncomeStatementRow>> {
  const now = new Date();
  const r = await runAfReport('income_statement', {
    accounting_basis: 'Cash',
    period_from: `${now.getFullYear()}-01`,
    period_to: `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`,
  });
  const rows: AppfolioIncomeStatementRow[] = r.rows.map((row) => {
    // Not afStr: the name's leading spaces may be the only hierarchy signal.
    const rawName = String(row.account_name ?? row.name ?? row.account ?? row.gl_account_name ?? '');
    const name = rawName.trim();
    const indent = rawName.length - rawName.trimStart().length;
    const level = afNum(row, 'level', 'depth') ?? Math.round(indent / 4);
    const flagged = row.is_total === true || row.is_total === 'true' || row.total === true;
    return {
      name,
      amount: afNum(row, 'amount', 'total', 'balance', 'value'),
      level,
      is_total: flagged || /^(total\b|noi\b|net (operating )?income\b)/i.test(name),
    };
  }).filter((row) => row.name);
  // Guard: account names mapped but every amount blank/zero means the amount column
  // missed (seen live Dec 11, 2026: P&L headline dashes) — fall back to the snapshot.
  if (!rows.some((row) => row.amount)) throw new Error('AppFolio income statement mapped with no amounts.');
  return { rows, source: 'live', asOf: r.asOf };
}

async function liveAfRentRoll(): Promise<ApiRows<AppfolioRentRollRow>> {
  const r = await runAfReport('rent_roll', { property_visibility: 'active' });
  const rows: AppfolioRentRollRow[] = r.rows.map((row) => ({
    property: afStr(row, 'property_name', 'property'),
    unit: afStr(row, 'unit_name', 'unit', 'unit_number'),
    beds_baths: afStr(row, 'beds_baths', 'bed_bath', 'beds_baths_sqft')
      || [afStr(row, 'bedrooms', 'beds'), afStr(row, 'bathrooms', 'baths')].filter(Boolean).join('/'),
    tenant: afStr(row, 'tenant_name', 'tenant', 'resident_name', 'occupant'),
    status: afStr(row, 'status', 'unit_status', 'occupancy_status'),
    sqft: afStr(row, 'sqft', 'square_feet', 'unit_sqft', 'size'),
    rent: afNum(row, 'rent', 'lease_rent', 'monthly_rent', 'market_rent'),
    deposit: afNum(row, 'deposit', 'security_deposit', 'deposit_amount'),
    lease_from: afDate(row, 'lease_from', 'lease_start', 'lease_start_date', 'start_date'),
    lease_to: afDate(row, 'lease_to', 'lease_end', 'lease_end_date', 'end_date', 'lease_expires'),
    move_in: afDate(row, 'move_in', 'move_in_date'),
    move_out: afDate(row, 'move_out', 'move_out_date'),
    past_due: afNum(row, 'past_due', 'amount_due', 'balance_due', 'delinquent_amount'),
  })).filter((row) => row.property);
  // Guard: properties mapped but no unit name anywhere means the unit column missed
  // (418 units across the portfolio — a real rent roll always names units).
  if (!rows.some((row) => row.unit)) throw new Error('AppFolio rent roll mapped with no unit names.');
  return { rows, source: 'live', asOf: r.asOf };
}

// Lease expirations: the Leasing view shows leases expiring in the current calendar
// year (the Dec 5 snapshot's scope), so live rows are filtered the same way.
async function liveAfLeases(): Promise<ApiRows<AppfolioLeaseExpirationRow>> {
  const r = await runAfReport('lease_expiration_detail_by_month');
  const year = new Date().getFullYear();
  const mapped: AppfolioLeaseExpirationRow[] = r.rows.map((row) => ({
    property: afStr(row, 'property_name', 'property'),
    unit: afStr(row, 'unit_name', 'unit', 'unit_number'),
    tenant: afStr(row, 'tenant_name', 'tenant', 'resident_name'),
    move_in: afDate(row, 'move_in', 'move_in_date', 'lease_start', 'lease_from'),
    lease_expires: afDate(row, 'lease_expires', 'lease_expiration_date', 'expiration_date', 'lease_end', 'lease_to'),
    rent: afNum(row, 'rent', 'lease_rent', 'monthly_rent'),
  }));
  // Guard, checked before the year filter: rows came back but no expiration date
  // mapped at all means the date column missed. (Dates mapped but none this year is
  // a legitimately empty list; afLive's empty check falls back the same way.)
  if (mapped.length && !mapped.some((row) => row.lease_expires)) {
    throw new Error('AppFolio lease expirations mapped with no expiration dates.');
  }
  const rows = mapped.filter((row) => row.property && row.lease_expires.endsWith(`/${year}`));
  return { rows, source: 'live', asOf: r.asOf };
}

// Work orders: all statuses except Canceled, all time — the Dec 5 snapshot's scope.
async function liveAfWorkOrders(): Promise<ApiRows<AppfolioWorkOrderRow>> {
  const r = await runAfReport('work_order');
  const rows: AppfolioWorkOrderRow[] = r.rows.map((row: AfRow) => ({
    property: afStr(row, 'property_name', 'property'),
    priority: afStr(row, 'priority'),
    job: afStr(row, 'job_description', 'description', 'job', 'title', 'work_order_description'),
    status: afStr(row, 'status', 'work_order_status'),
    unit: afStr(row, 'unit_name', 'unit', 'unit_number'),
    created_at: afDate(row, 'created_at', 'created_date', 'created_on', 'date_created'),
    scheduled_start: afDate(row, 'scheduled_start', 'scheduled_start_date', 'schedule_start', 'scheduled_date'),
    scheduled_end: afDate(row, 'scheduled_end', 'scheduled_end_date', 'schedule_end'),
    completed_on: afDate(row, 'completed_on', 'completed_date', 'completion_date', 'date_completed'),
  })).filter((row) => row.property && !/^cancel/i.test(row.status));
  // Guard: properties mapped but no status and no created date anywhere means those
  // columns missed. Based on field presence across all rows, so a legitimately short
  // open list (or none open) still passes as long as history mapped.
  if (rows.length && !rows.some((row) => row.status || row.created_at)) {
    throw new Error('AppFolio work orders mapped with no status or created dates.');
  }
  return { rows, source: 'live', asOf: r.asOf };
}

export const loadAfSpend = () => afLive('spend', liveAfSpend, () => readSnapshot<AppfolioSpendRow>('appfolio_spend.json', sampleAfSpend));
export const loadAfLoans = () => afLive('loans', liveAfLoans, () => readSnapshot<AppfolioLoanRow>('appfolio_loans.json', sampleAfLoans));

// SK views (Dec 5 2026): Income Statement YTD, Rent Roll, Lease Expirations, Work Orders.
export const loadAfIncomeStatement = () =>
  afLive('income-statement', liveAfIncomeStatement, () => readSnapshot<AppfolioIncomeStatementRow>('appfolio_income_statement.json', sampleAfIncomeStatement));
export const loadAfRentRoll = () =>
  afLive('rent-roll', liveAfRentRoll, () => readSnapshot<AppfolioRentRollRow>('appfolio_rent_roll.json', sampleAfRentRoll));
export const loadAfLeases = () =>
  afLive('lease-expirations', liveAfLeases, () => readSnapshot<AppfolioLeaseExpirationRow>('appfolio_lease_expirations.json', sampleAfLeases));
export const loadAfWorkOrders = () =>
  afLive('work-orders', liveAfWorkOrders, () => readSnapshot<AppfolioWorkOrderRow>('appfolio_work_orders.json', sampleAfWorkOrders));
