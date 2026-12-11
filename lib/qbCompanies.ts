import type { Dept } from './types';

// The QuickBooks companies the hub reads (Dec 11, 2026, Samer: "urban core, brick studios,
// Hanini development, and hanini group"). One QuickBooks app for the hub; each company is
// connected once from Settings → Connections. Read only. Safe to import in the browser
// (no secrets here: the sign-ins live on the server).

export type QbCompanyKey = 'UC' | 'BS' | 'HD' | 'HG';

export interface QbCompany {
  key: QbCompanyKey;
  name: string;
  /** Tier 1 departments whose project Finance tab reads this company. */
  depts: Dept[];
}

export const QB_COMPANIES: QbCompany[] = [
  { key: 'UC', name: 'Urban Core', depts: ['UC'] },
  { key: 'BS', name: 'Brick Studios', depts: ['BS', 'BSO'] },
  { key: 'HD', name: 'Hanini Development', depts: ['HD', 'HDO'] },
  { key: 'HG', name: 'Hanini Group', depts: [] },
];

export const isQbCompanyKey = (v: unknown): v is QbCompanyKey => QB_COMPANIES.some((c) => c.key === v);
export const qbCompany = (key: QbCompanyKey) => QB_COMPANIES.find((c) => c.key === key)!;
/** The company a department's projects read, if any. */
export const qbCompanyForDept = (dept: Dept | null | undefined): QbCompany | null =>
  (dept && QB_COMPANIES.find((c) => c.depts.includes(dept))) || null;
