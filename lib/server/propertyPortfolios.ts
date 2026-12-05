import type { ApiRows, PropertyPortfolioRow } from '../types';
import { cached } from './cache';
import { matrixValuesGet, sheetsReady } from './googleSheets';

// Portfolio per property, from the "Properties" tab of the Project Roles
// Matrix sheet. Samer marks each property's portfolio there (HG, HR, 3D …);
// the Properties page (SK) filters on it. The sheet is the control
// surface — edits show up within ~5 minutes. A failed read fails OPEN
// (empty rows) so the properties API never breaks because the sheet is
// unreachable; an unmarked property simply has no portfolio and only
// shows under All.

const CACHE_KEY = 'sheets:matrix:property-portfolios';

/** One row per marked property. Empty when the sheet can't be read. */
export async function loadPropertyPortfolios(): Promise<ApiRows<PropertyPortfolioRow>> {
  if (!sheetsReady()) return { rows: [], source: 'live' };
  return cached(CACHE_KEY, async () => {
    try {
      const values = await matrixValuesGet('Properties!A1:H100');
      if (!values.length) return { rows: [], source: 'live' };
      const head = values[0].map((h) => String(h ?? '').trim().toLowerCase());
      const col = (name: string) => head.indexOf(name);
      const pick = (r: unknown[], name: string): string => {
        const i = col(name);
        return i >= 0 && r[i] != null ? String(r[i]).trim() : '';
      };
      const rows: PropertyPortfolioRow[] = [];
      for (const row of values.slice(1)) {
        const r = Array.isArray(row) ? row : [];
        const property = pick(r, 'property');
        const portfolio = pick(r, 'portfolio');
        if (!property || !portfolio) continue;
        rows.push({ property, portfolio });
      }
      return { rows, source: 'live' };
    } catch (err) {
      console.warn('[property-portfolios] sheet read failed, ignoring portfolios:', err instanceof Error ? err.message : String(err));
      return { rows: [], source: 'live' };
    }
  });
}
