// The one list of departments the dashboard shows (Aldeeri, Dec 9, 2026): the
// Tier 1 sidebar departments, HD, BS, UC, SK, VN, OP, in this order, everywhere.
// Every department row, picker, tick list and colour reads from here. Zoho's
// own codes (HDO, BSO, HC) and Sanad's hub names stay in the data and fold
// into a Tier 1 department for display; they are never shown as departments.

import type { Dept } from './types';

export type Tier1Code = 'HD' | 'BS' | 'UC' | 'SK' | 'VN' | 'OP';

export interface Tier1Dept {
  code: Tier1Code;
  /** Plain name, shown on hover and in headings. */
  name: string;
  color: string;
  /** The Zoho departments it covers (SK has none: it is the AppFolio Properties page). */
  zoho: Dept[];
}

export const TIER1_DEPTS: Tier1Dept[] = [
  { code: 'HD', name: 'Development', color: 'var(--dept-hd)', zoho: ['HD', 'HDO'] },
  { code: 'BS', name: 'Brick Studios (design)', color: 'var(--dept-bs)', zoho: ['BS', 'BSO'] },
  { code: 'UC', name: 'UrbanCore (construction)', color: 'var(--dept-uc)', zoho: ['UC'] },
  { code: 'SK', name: 'Skye (property management)', color: '#800020', zoho: [] },
  { code: 'VN', name: 'Ventures', color: 'var(--dept-hd)', zoho: ['HC'] },
  { code: 'OP', name: 'Operations', color: 'var(--dept-op)', zoho: ['OP'] },
];

export const TIER1_CODES: Tier1Code[] = TIER1_DEPTS.map((d) => d.code);

/** The Tier 1 department for any code the data uses: HDO → HD, BSO → BS, HC → VN; null when none fits. */
export function tier1Of(code: string | null | undefined): Tier1Code | null {
  const c = String(code || '').trim().toUpperCase();
  if (!c) return null;
  if ((TIER1_CODES as string[]).includes(c)) return c as Tier1Code;
  const hit = TIER1_DEPTS.find((d) => (d.zoho as string[]).includes(c));
  return hit ? hit.code : null;
}

/** Name and colour of a Tier 1 department (any code tier1Of understands); null when it isn't one. */
export function tier1Info(code: string | null | undefined): Tier1Dept | null {
  const t = tier1Of(code);
  return t ? TIER1_DEPTS.find((d) => d.code === t)! : null;
}

/**
 * Sanad's hubs (sheet tabs) and the Tier 1 departments their tasks show under.
 * The HD + BS Joint hub shows under both HD and BS. AI, Marketing and
 * Accounting have no Tier 1 department; the Sanad page keeps them as extra
 * squares for now (Aldeeri, Dec 9, 2026).
 */
export const SANAD_HUB_DEPTS: Record<string, Tier1Code[]> = {
  Development: ['HD'],
  'HD + BS Joint': ['HD', 'BS'],
  'Brick Studios': ['BS'],
  'Urban Core': ['UC'],
  'Property Management': ['SK'],
};
export const sanadHubDepts = (hub: string): Tier1Code[] => SANAD_HUB_DEPTS[hub] || [];
