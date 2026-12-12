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
    // All time: the Finance tab shows Bills / Spent to date, not just YTD.
    // paginateResults false because this is the one report past AppFolio's
    // 5,000-row page (~8,300 bills at the Nov 26 snapshot) and the one loader
    // still on its snapshot Dec 11, 2026, while every single-page report is
    // live — following next_page_url is the suspect, so don't. 180s is
    // AppFolio's timeout cap; one big response gets the full allowance.
    runAfReport('bill_detail', { occurred_on_from: '2000-01-01', occurred_on_to: today() }, { paginateResults: false, timeoutSec: 180 }),
  ]);
  const yearStart = `${new Date().getFullYear()}-01-01`;
  interface Agg { bills: Set<string>; spent: number; billsYtd: Set<string>; spentYtd: number }
  const byProperty = new Map<string, Agg>();
  bills.rows.forEach((row, i) => {
    const name = afStr(row, 'property_name');
    if (!name) return;
    // Verified live Dec 11, 2026: one row per bill line item; the line amount is
    // paid + unpaid, bills are distinct txn_id, the date is bill_date.
    const amount = (afNum(row, 'paid') ?? 0) + (afNum(row, 'unpaid') ?? 0);
    const occurred = afIsoDate(row, 'bill_date') || '';
    const billId = afStr(row, 'txn_id') || `row-${i}`;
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
    const found = bills.rows.find((row) => afStr(row, 'property_name').toUpperCase() === key);
    const property = found ? afStr(found, 'property_name') : key;
    const street = found ? afStr(found, 'property_street') : '';
    const k = streetKey(street || property);
    rows.push({
      property_id: slug(property), property, street, city: found ? afStr(found, 'property_city') : '',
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
    // Verified live Dec 11, 2026 (30 loans): vendor is the lender, ending_balance
    // the balance. loan_number arrives encrypted-looking and is never shown.
    const propertyName = afStr(row, 'property_name');
    const p = byName.get(propertyName.toUpperCase());
    const street = afStr(row, 'property_street') || p?.street || propertyName;
    const k = streetKey(street);
    const lender = afStr(row, 'vendor');
    return {
      loan_id: afStr(row, 'loan_id') || `${slug(propertyName)}-${slug(lender)}-${i}`,
      lender,
      street,
      bldg_num: k.bldg,
      street_abbr: k.abbr,
      balance: afNum(row, 'ending_balance'),
      interest_rate: afNum(row, 'interest_rate'),
      monthly_payment: afNum(row, 'monthly_payment'),
      maturity_date: afIsoDate(row, 'maturity_date'),
    };
  }).filter((r) => r.lender || r.balance !== null);
  // Guard: lenders mapped but every balance blank/zero means the balance column missed.
  if (!rows.some((r) => r.balance)) throw new Error('AppFolio loans mapped with no balances.');
  return { rows, source: 'live', asOf: loans.asOf };
}

// Income Statement: consolidated, cash basis, year to date — the Dec 5 snapshot's basis.
// Verified live Dec 11, 2026: 177 flat rows (account_name, account_number,
// month_to_date, year_to_date), no hierarchy, and only "Total Income"/"Total
// Expense" total rows — no Operating Income / NOI / Net Income headline rows, so
// the headline is derived here using the Dec 5 snapshot's own structure as the
// definition (data/appfolio_income_statement.json):
//   Total Operating Income = every income account (all income is operating there)
//   NOI                    = Total Operating Income - operating expense accounts
//   Net Income             = NOI - other expense (professional fees + debt expense)
// Applied to the snapshot's leaf rows this reproduces its headline exactly
// ($13,161,199.73 / $3,264,295.49 / -$3,020,599.19). Live leaves are the snapshot
// leaves in the same order plus a few new accounts (Bond Fees, SubContractor Cost,
// Uniforms, Professional Development, ...), classified below by the block they sit
// in. Amount = year_to_date + month_to_date: year_to_date alone runs through the
// last complete month (Rent - Residential YTD $4.234M + Dec MTD $0.534M vs the
// snapshot's Jan 1-Dec 5 $4.669M), so the sum is Jan 1 through today.
// Guards: derived income/expense must reconcile with AppFolio's own Total
// Income/Total Expense rows, and accounts we cannot classify must be immaterial —
// otherwise the snapshot serves, never a guessed headline.
const AF_INCOME_ACCOUNTS = new Set([
  'Early Termination Fee', 'HR-Staffing Fees', 'Insurance Reimbursement', 'Interest Income',
  'Less: Concessions - Commercial', 'Less: Concessions - Residential', 'Other Income',
  'Outsource Revenue', 'PM-Accounting Fees', 'PM-Asset Fees', 'PM-Housekeeping Fees',
  'PM-Lease Fees', 'PM-Maint Fees', 'PM-Management Fees', 'PM-Renewal Fees', 'PM-Software Fees',
  'PM-Staffing Fees', 'Prepaid Rent', 'Reimbursement CC', 'Rent - Office', 'Rent - Parking',
  'Rent - Residential', 'Rent - Retail', 'Rent - Storage', 'Rent - Voucher', 'Snow Removal Reimb',
  'Tenant - Survey Gift', 'Tenant App Fees', 'Tenant Charges - Insurance',
  'Tenant Charges - Legal Fees', 'Tenant Charges - Opex', 'Tenant Charges - Sewer & Water',
  'Tenant Charges - Trash', 'Tenant Charges -Tax', 'Tenant Cleaning Fee', 'Tenant Damages Fee',
  'Tenant Electric & Gas Revenue', 'Tenant Internet', 'Tenant Key Fees', 'Tenant Late Fees',
  'Tenant NSF Fees', 'Tenant Parking', 'Tenant Pet Fees', 'Tenant Prep of Summons /Warrant',
  'Tenant Repair Fee', 'Tenant Vending & Laundry',
]);
// Professional fees + debt expense: the snapshot's "Other Income & Expense" section.
const AF_OTHER_EXPENSE_ACCOUNTS = new Set([
  'Accounting', 'Consultant', 'Interest Expense', 'Legal fees', 'Loan Fees Expense', 'Marketing',
  'Member Loan Interest Expense', 'Mortgage Late Fees', 'Professional Development',
]);
// In both an operating block and the professional-fees block in the snapshot/live
// order: first occurrence operating, second other. Account-number class breaks the
// tie when present (operating 6xxx, professional/G&A 7xxx, debt 8xxx — the Dec 11
// live sums by first digit, 6:$7.22M 7:$3.09M 8:$5.80M, match the snapshot's
// operating / G&A+professional / debt blocks).
const AF_CROSS_CLASS_ACCOUNTS = new Set(['Advertising', 'Broker Commissions']);
// Operating expense accounts from the snapshot (management fees, general opex,
// repair & maintenance, G&A/personnel), plus live-only accounts verified Dec 11,
// 2026 in operating blocks (Bond Fees, Filing Fee, Misc Exp, SubContractor Cost,
// Uniforms). Anything else unknown is classified by account-number class and
// counted against the guard below.
const AF_OPERATING_ACCOUNTS = new Set([
  '401K Plan Expense', 'Annual Reports', 'Asset Management Fee', 'Bank Charges', 'Bond Fees',
  'Computer/Printer Expenses', 'Donations', 'Electricity & Gas', 'Employee Insurance',
  'Enviromental-Consultant', 'Filing Fee', 'Finance Charges', 'Fire-Security Alarm',
  'General Supplies', 'Gross Salaries', 'Housekeeping Fee', 'Inspections', 'Insurance',
  'Insurance - Auto', 'Insurance - Captive', 'Insurance - GL', 'Insurance - Workers Compensation',
  'Land Survey-OP-Consultant', 'Landscaping', 'Lease Fee', 'Legal Tenant-Consultant', 'Licenses',
  'Maintenance Fee', 'Management Fee', 'Meals & Entertainment', 'Misc Exp', 'Office Expense',
  'Outsource Services', 'Payment Processing', 'Permits', 'Pest Control Service',
  'Postage and Delivery', 'Property Accounting Fee', 'RM-Building Supplies', 'RM-Carpentry',
  'RM-Chutes', 'RM-Electric', 'RM-Elevator', 'RM-Finishes', 'RM-Flooring', 'RM-General',
  'RM-HVAC', 'RM-Janitorial', 'RM-Labor', 'RM-Masonry', 'RM-Plumbing', 'RM-Roof',
  'RM-Unit Turnover', 'Reimbursement Expense', 'Renewal Fee', 'Rent Exp', 'Security Service',
  'Snow Removal Exp', 'Software Costs', 'Software Fees', 'Staffing Fee', 'State Taxes - Other',
  'SubContractor Cost', 'Subscriptions', 'Tax- SID', 'Tax-Real Estate', 'Telecommunications',
  'Tenant - Background Check', 'Training & Tuition', 'Transfer Tax-State', 'Trash Removal',
  'Travel', 'Travel - Gas', 'Travel - Meals', 'Travel - Transportation', 'Uniforms',
  'Vehicle - Gas', 'Vehicle - Lease', 'Vehicle - Parts & Service', 'Water & Sewer',
]);

async function liveAfIncomeStatement(): Promise<ApiRows<AppfolioIncomeStatementRow>> {
  const now = new Date();
  const r = await runAfReport('income_statement', {
    accounting_basis: 'Cash',
    period_from: `${now.getFullYear()}-01`,
    period_to: `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`,
  });
  type Leaf = { name: string; amount: number; cls: 'income' | 'operating' | 'other' };
  const leaves: Leaf[] = [];
  const seen = new Map<string, number>();
  let totalIncome: number | null = null;
  let totalExpense: number | null = null;
  let unknown = 0;
  for (const row of r.rows) {
    const name = afStr(row, 'account_name');
    if (!name) continue;
    const ytd = afNum(row, 'year_to_date');
    const mtd = afNum(row, 'month_to_date');
    if (ytd === null && mtd === null) continue;
    const amount = (ytd ?? 0) + (mtd ?? 0);
    if (name === 'Total Income') { totalIncome = amount; continue; }
    if (name === 'Total Expense') { totalExpense = amount; continue; }
    const digit = afStr(row, 'account_number').charAt(0);
    const occurrence = (seen.get(name) ?? 0) + 1;
    seen.set(name, occurrence);
    let cls: Leaf['cls'];
    if (AF_INCOME_ACCOUNTS.has(name)) cls = 'income';
    else if (AF_OTHER_EXPENSE_ACCOUNTS.has(name)) cls = 'other';
    else if (AF_CROSS_CLASS_ACCOUNTS.has(name)) {
      cls = digit === '7' || digit === '8' ? 'other' : digit === '6' ? 'operating' : occurrence > 1 ? 'other' : 'operating';
    } else if (AF_OPERATING_ACCOUNTS.has(name)) cls = 'operating';
    else if (digit === '4') { cls = 'income'; unknown += Math.abs(amount); }
    else if (digit === '8') { cls = 'other'; unknown += Math.abs(amount); }
    else if (digit === '6' || digit === '7') { cls = 'operating'; unknown += Math.abs(amount); }
    else { cls = 'operating'; unknown += Math.abs(amount); }
    leaves.push({ name, amount, cls });
  }
  const sum = (cls: Leaf['cls']) => leaves.filter((l) => l.cls === cls).reduce((a, l) => a + l.amount, 0);
  const operatingIncome = sum('income');
  const operatingExpense = sum('operating');
  const otherExpense = sum('other');
  const noi = operatingIncome - operatingExpense;
  const net = noi - otherExpense;
  // Guards: amounts mapped, AppFolio's own totals present and reconciled within
  // $1,000 (rounding), unclassified accounts immaterial. Any miss -> snapshot.
  if (!leaves.some((l) => l.amount)) throw new Error('AppFolio income statement mapped with no amounts.');
  if (totalIncome === null || totalExpense === null) throw new Error('AppFolio income statement has no Total Income/Expense rows.');
  if (Math.abs(operatingIncome - totalIncome) > 1000) throw new Error('AppFolio income statement income does not reconcile with Total Income.');
  if (Math.abs(operatingExpense + otherExpense - totalExpense) > 1000) throw new Error('AppFolio income statement expense does not reconcile with Total Expense.');
  if (unknown > Math.max(50_000, Math.abs(totalIncome) * 0.01)) throw new Error('AppFolio income statement has material unclassified accounts.');
  const leaf = (l: Leaf): AppfolioIncomeStatementRow => ({ name: l.name, amount: l.amount, level: 2, is_total: false });
  const head = (name: string): AppfolioIncomeStatementRow => ({ name, amount: null, level: 1, is_total: false });
  const total = (name: string, amount: number): AppfolioIncomeStatementRow => ({ name, amount, level: 1, is_total: true });
  const rows: AppfolioIncomeStatementRow[] = [
    head('Income'),
    ...leaves.filter((l) => l.cls === 'income').map(leaf),
    total('Total Operating Income', operatingIncome),
    head('Operating Expense'),
    ...leaves.filter((l) => l.cls === 'operating').map(leaf),
    total('Total Operating Expense', operatingExpense),
    total('NOI - Net Operating Income', noi),
    head('Other Expense'),
    ...leaves.filter((l) => l.cls === 'other').map(leaf),
    total('Total Other Expense', otherExpense),
    total('Total Income', totalIncome),
    total('Total Expense', totalExpense),
    total('Net Income', net),
  ];
  return { rows, source: 'live', asOf: r.asOf };
}

async function liveAfRentRoll(): Promise<ApiRows<AppfolioRentRollRow>> {
  const r = await runAfReport('rent_roll', { property_visibility: 'active' });
  // Verified live Dec 11, 2026: 418 rows. rent is the lease rent (null when
  // vacant, as in the snapshot — market_rent is a different number, never a
  // fallback); sqft is a number, formatted like the snapshot's "2,390".
  const rows: AppfolioRentRollRow[] = r.rows.map((row) => {
    const sqft = afNum(row, 'sqft');
    return {
      property: afStr(row, 'property_name'),
      unit: afStr(row, 'unit'),
      beds_baths: afStr(row, 'bd_ba'),
      tenant: afStr(row, 'tenant'),
      status: afStr(row, 'status'),
      sqft: sqft === null ? '' : sqft.toLocaleString('en-US'),
      rent: afNum(row, 'rent'),
      deposit: afNum(row, 'deposit'),
      lease_from: afDate(row, 'lease_from'),
      lease_to: afDate(row, 'lease_to'),
      move_in: afDate(row, 'move_in'),
      move_out: afDate(row, 'move_out'),
      past_due: afNum(row, 'past_due'),
    };
  }).filter((row) => row.property);
  // Guard: properties mapped but no unit name anywhere means the unit column missed
  // (418 units across the portfolio — a real rent roll always names units).
  if (!rows.some((row) => row.unit)) throw new Error('AppFolio rent roll mapped with no unit names.');
  return { rows, source: 'live', asOf: r.asOf };
}

// Lease expirations: derived from the rent roll (lease_to in the current calendar
// year, status Current) — the lease_expiration_detail_by_month report answers 400
// without required filters we haven't identified, and derivation reproduces the
// Dec 5 snapshot exactly: its 18 rows are the rent roll's 19 leases expiring in
// 2026 minus one Notice-Unrented. Tenant names come in rent-roll order
// ("Yiyao Hu", where the snapshot export had "Hu, Yiyao").
async function liveAfLeases(): Promise<ApiRows<AppfolioLeaseExpirationRow>> {
  const r = await runAfReport('rent_roll', { property_visibility: 'active' });
  const year = new Date().getFullYear();
  const mapped: AppfolioLeaseExpirationRow[] = r.rows
    .filter((row) => afStr(row, 'status') === 'Current')
    .map((row) => ({
      property: afStr(row, 'property_name'),
      unit: afStr(row, 'unit'),
      tenant: afStr(row, 'tenant'),
      move_in: afDate(row, 'move_in'),
      lease_expires: afDate(row, 'lease_to'),
      rent: afNum(row, 'rent'),
    }));
  // Guard, checked before the year filter: rent-roll rows came back but no lease
  // dates mapped at all means the lease_to column missed. (Dates mapped but none
  // expiring this year is a legitimately empty list; afLive falls back the same.)
  if (mapped.length && !mapped.some((row) => row.lease_expires)) {
    throw new Error('AppFolio lease expirations mapped with no expiration dates.');
  }
  const rows = mapped.filter((row) => row.property && row.lease_expires.endsWith(`/${year}`));
  return { rows, source: 'live', asOf: r.asOf };
}

// Work orders: all statuses except Canceled, all time — the Dec 5 snapshot's scope.
// Verified live Dec 11, 2026: the unfiltered report returns only 69 rows (open /
// recent), not the snapshot's 2,646 with completed history. Filter variants that
// might return completed orders are being probed via the debug endpoint; until
// one works, the completed guard below keeps the snapshot so the view's
// Open/Completed/All counts don't collapse.
async function liveAfWorkOrders(): Promise<ApiRows<AppfolioWorkOrderRow>> {
  const r = await runAfReport('work_order');
  const rows: AppfolioWorkOrderRow[] = r.rows.map((row: AfRow) => ({
    property: afStr(row, 'property_name'),
    priority: afStr(row, 'priority'),
    job: afStr(row, 'job_description', 'service_request_description'),
    status: afStr(row, 'status'),
    unit: afStr(row, 'unit_name'),
    created_at: afDate(row, 'created_at'),
    scheduled_start: afDate(row, 'scheduled_start'),
    scheduled_end: afDate(row, 'scheduled_end'),
    completed_on: afDate(row, 'completed_on', 'work_completed_on'),
  })).filter((row) => row.property && !/^cancel/i.test(row.status));
  // Guards: no status/created date anywhere means those columns missed; and no
  // completed orders at all means the report's default open-only scope (above) —
  // either way the snapshot shows instead of a collapsed view.
  if (rows.length && !rows.some((row) => row.status || row.created_at)) {
    throw new Error('AppFolio work orders mapped with no status or created dates.');
  }
  if (!rows.some((row) => /^completed/i.test(row.status))) {
    throw new Error('AppFolio work orders came back without completed history.');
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
