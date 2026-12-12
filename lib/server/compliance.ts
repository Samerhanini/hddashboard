import type { ApiRows, ComplianceRow } from '../types';
import { cached } from './cache';
import { complianceValuesGet, sheetsReady } from './googleSheets';

// Entity compliance (Dec 12, 2026): every LLC/registration from Zoho CRM's
// LLC Compliance pipeline, with its annual due date and filing history by
// year. Zoho stays the source of truth; Samer asked for the full history on
// one Google Sheet ("HG-Hub Compliance", HG-Hub shared drive) feeding the
// Hub, refreshed manually for now. Read-only here — nothing writes back to
// Zoho or the sheet. EINs live on the sheet only: they are never read into
// the row shape, so they never reach the browser.

const CACHE_KEY = 'sheets:compliance:rows';

/** Every compliance row, in sheet order (active by next due, dissolved last). */
export async function loadCompliance(): Promise<ApiRows<ComplianceRow>> {
  if (!sheetsReady()) throw new Error('Google Sheets is not configured on this server.');
  return cached(CACHE_KEY, async () => {
    // One sheet tab per filing type (Samer, Dec 12, 2026); the "All" tab
    // mirrors them for browsing but the Hub reads the type tabs.
    const tabs = ['Annual Report', 'DCA Renewal', 'UEZ Renewal', 'MDRR Filing'];
    const perTab = await Promise.all(tabs.map((t) => complianceValuesGet(`'${t}'!A1:W1000`)));
    const values = perTab.flatMap((v) => v.slice(1));
    const headRow = perTab.find((v) => v.length)?.[0] || [];
    if (!values.length) throw new Error('The Compliance sheet came back empty.');
    const head = headRow.map((h) => String(h ?? '').trim().toLowerCase());
    const col = (name: string) => head.indexOf(name);
    const pick = (r: unknown[], name: string): string => {
      const i = col(name);
      return i >= 0 && r[i] != null ? String(r[i]).trim() : '';
    };
    // Year history columns are headed by the year itself, capped at 2030
    // (Samer, Dec 12, 2026) so a sheet refresh can't re-add later years.
    const yearCols = head
      .map((h, i) => ({ year: h, i }))
      .filter((c) => /^\d{4}$/.test(c.year) && Number(c.year) <= 2030);
    const rows: ComplianceRow[] = [];
    for (const row of values) {
      const r = Array.isArray(row) ? row : [];
      // Two DCA deals have no Account in Zoho, so Entity is blank; show the
      // Deal Name rather than dropping the registration (145, not 143).
      const entity = pick(r, 'entity') || pick(r, 'deal name');
      if (!entity) continue;
      rows.push({
        entity,
        registration: pick(r, 'registration'),
        deal_name: pick(r, 'deal name'),
        category: pick(r, 'category'),
        agency: pick(r, 'agency'),
        jurisdiction: pick(r, 'jurisdiction'),
        jurisdiction_id: pick(r, 'jurisdiction id'),
        entity_type: pick(r, 'entity type'),
        registered_agent: pick(r, 'registered agent'),
        filing_date: pick(r, 'filing date'),
        standing: pick(r, 'standing'),
        annual_due: pick(r, 'annual due'),
        next_due: pick(r, 'next due'),
        status: pick(r, 'status'),
        years: yearCols.map((c) => ({
          year: c.year,
          value: r[c.i] != null ? String(r[c.i]).trim() : '',
        })),
      });
    }
    const rank = (r: ComplianceRow) => (r.status === 'Dissolved' ? 2 : r.status === 'Dissolve Needed' ? 1 : 0);
    rows.sort((a, b) => rank(a) - rank(b) || (a.next_due || '9999').localeCompare(b.next_due || '9999') || a.entity.localeCompare(b.entity));
    if (!rows.length) throw new Error('The Compliance sheet has no data rows.');
    return { rows, source: 'live' as const, asOf: new Date().toISOString().slice(0, 10) };
  });
}
