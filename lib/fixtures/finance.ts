// Made-up sample rows for QuickBooks and AppFolio, shaped like the qbSales / qbAR loaders and the
// appfolio_*.json fields listed in reference/datasets.json. Customer and property names line up with
// the sample projects so the matching rules (ptQbMatch, ptAfMatch) find them.

import type { AppfolioIncomeStatementRow, AppfolioLeaseExpirationRow, AppfolioLoanRow, AppfolioRentRollRow, AppfolioSpendRow, AppfolioWorkOrderRow, QbArRow, QbContractRow, QbOwnerContractRow, QbSalesRow } from '../types';

// QuickBooks names UC jobs like "153 Halsey J04" (building number, street, job number).
export const sampleQbSales: QbSalesRow[] = [
  { customer: '153 Halsey', is_total: false, total_sales: 0 },
  { customer: '153 Halsey J04 Interior Fit-out', is_total: false, total_sales: 1284500 },
  { customer: '153 Halsey J05 Facade', is_total: false, total_sales: 212750 },
  { customer: 'Total for 153 Halsey', is_total: true, total_sales: 1497250 },
  { customer: '88 Market J02 Renovation', is_total: false, total_sales: 641320 },
  { customer: 'Sample Client LLC', is_total: false, total_sales: 18400 },
];

export const sampleQbAr: QbArRow[] = [
  { customer: '153 Halsey J04 Interior Fit-out', is_total: false, current: 96500, d1_30: 54200, d31_60: 0, d61_90: 12800, d91_plus: 8750, total: 172250 },
  { customer: 'Total for 153 Halsey', is_total: true, current: 96500, d1_30: 54200, d31_60: 0, d61_90: 12800, d91_plus: 8750, total: 172250 },
  { customer: '88 Market J02 Renovation', is_total: false, current: 0, d1_30: 0, d31_60: 0, d61_90: 0, d91_plus: 0, total: 0 },
];

// AppFolio properties are matched by building number + 3-letter street code (HD609BRO -> 609 / BRO).
export const sampleAfSpend: AppfolioSpendRow[] = [
  { property_id: 'sample-1', property: '609 Broad Street', street: '609 Broad St', city: 'Sample City', bldg_num: 609, street_abbr: 'BRO', bills_to_date: 214, spent_to_date: 1865420.55, bills_ytd: 61, spend_ytd: 402310.1 },
  { property_id: 'sample-2', property: '609 Broad Street - Retail', street: '609 Broad St Unit R1', city: 'Sample City', bldg_num: 609, street_abbr: 'BRO', bills_to_date: 18, spent_to_date: 48210, bills_ytd: 4, spend_ytd: 9120 },
  { property_id: 'sample-3', property: '225 Washington Avenue', street: '225 Washington Ave', city: 'Sample City', bldg_num: 225, street_abbr: 'WAS', bills_to_date: 37, spent_to_date: 126700, bills_ytd: 37, spend_ytd: 126700 },
];

export const sampleAfLoans: AppfolioLoanRow[] = [
  { loan_id: 'sample-loan-1', lender: 'Sample Community Bank', street: '609 Broad St', bldg_num: 609, street_abbr: 'BRO', balance: 7450000, interest_rate: 6.875, monthly_payment: 48932.17, maturity_date: '2028-04-01' },
  { loan_id: 'sample-loan-2', lender: 'Sample Bridge Lender', street: '609 Broad St', bldg_num: 609, street_abbr: 'BRO', balance: 1200000, interest_rate: 9.5, monthly_payment: 9500, maturity_date: '2027-02-15' },
];

// SK views (Dec 5 2026): sample rows shaped like the appfolio_*.json snapshots,
// used only while those files are missing.
export const sampleAfIncomeStatement: AppfolioIncomeStatementRow[] = [
  { name: 'Operating Income & Expense', amount: null, level: 0, is_total: false },
  { name: 'Income', amount: null, level: 1, is_total: false },
  { name: 'Rent - Residential', amount: 120000, level: 4, is_total: false },
  { name: 'Total REVENUE', amount: 120000, level: 3, is_total: true },
  { name: 'Total Operating Income', amount: 120000, level: 1, is_total: true },
  { name: 'Total Operating Expense', amount: 80000, level: 1, is_total: true },
  { name: 'NOI - Net Operating Income', amount: 40000, level: 1, is_total: true },
  { name: 'Net Income', amount: 25000, level: 1, is_total: true },
];

export const sampleAfRentRoll: AppfolioRentRollRow[] = [
  { property: '609 Broad Street', unit: '1A', beds_baths: '2/1', tenant: 'Sample Tenant', status: 'Current', sqft: '900', rent: 1800, deposit: 1800, lease_from: '01/01/2026', lease_to: '12/31/2026', move_in: '01/01/2026', move_out: '', past_due: 0 },
  { property: '609 Broad Street', unit: '1B', beds_baths: '1/1', tenant: '', status: 'Vacant-Unrented', sqft: '650', rent: null, deposit: 0, lease_from: '', lease_to: '', move_in: '', move_out: '', past_due: null },
];

export const sampleAfLeases: AppfolioLeaseExpirationRow[] = [
  { property: '609 Broad Street', unit: '1A', tenant: 'Sample Tenant', move_in: '01/01/2026', lease_expires: '12/31/2026', rent: 1800 },
];

export const sampleAfWorkOrders: AppfolioWorkOrderRow[] = [
  { property: '609 Broad Street', priority: 'Normal', job: 'Sample repair', status: 'Scheduled', unit: '1A', created_at: '12/01/2026', scheduled_start: '12/05/2026 at 10:00 AM', scheduled_end: '12/05/2026 at 11:00 AM', completed_on: '' },
  { property: '609 Broad Street', priority: 'Urgent', job: 'Sample completed fix', status: 'Completed', unit: '1B', created_at: '11/20/2026', scheduled_start: '', scheduled_end: '', completed_on: '12/02/2026' },
];

export const sampleQbContracts: QbContractRow[] = [
  { key: '153HAL|4|1', bldg: '153', street: 'HAL', job: '4', vendor: 'Sample Electric Co.', code: 'S04SAM1', amount: 420000, billed: 315000, paid: 283500, bills: 6, last_bill: '2026-11-02' },
  { key: '153HAL|4|2', bldg: '153', street: 'HAL', job: '4', vendor: 'Sample Plumbing LLC', code: 'S04PLU', amount: null, billed: 98200, paid: 98200, bills: 4, last_bill: '2026-10-15' },
  { key: '153HAL|21|3', bldg: '153', street: 'HAL', job: '21', vendor: 'Sample HVAC Group', code: 'S21HVA1', amount: null, billed: 12801, paid: 12801, bills: 1, last_bill: '2026-10-26' },
];

export const sampleQbOwnerContracts: QbOwnerContractRow[] = [
  { id: 's1', customer: '153 Halsey J04 Interior Fit-out', full_name: '153 Halsey:153 Halsey J04 Interior Fit-out', is_total: false, amount: 1900000, billed: 1284500, paid: 1150000, invoices: 9, last_invoice: '2026-11-01' },
  { id: 's2', customer: '153 Halsey J05 Facade', full_name: '153 Halsey:153 Halsey J05 Facade', is_total: false, amount: null, billed: 212750, paid: 212750, invoices: 3, last_invoice: '2026-09-01' },
];
