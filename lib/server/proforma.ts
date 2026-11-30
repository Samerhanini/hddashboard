import type { ApiRows, ProformaSection } from '../types';
import { sampleProforma } from '../fixtures/people';
import { cached } from './cache';
import { hdfmValuesGet, sheetsReady } from './googleSheets';

// Sources & Uses from the "Active" tab of the HDFM master model
// (HDFM-Master Model-261112): the SOURCES & USES block in columns Q:U,
// rows 1-36 — Uses, Construction Sources, Perm Sources, each with a total.
// The model computes Sources & Uses for its active project only (one
// project+scenario at a time); the project name comes from Active!C2, the
// model code and workbook-feed status from the Workbooks tab, the scenario
// summary from Client Input!G3. Live once GOOGLE_SERVICE_ACCOUNT_JSON is
// set; sample rows until then. A failed read throws (the route answers 502)
// instead of silently showing an empty proforma — same rule as the agenda
// loader.

const CACHE_KEY = 'sheets:hdfm:proforma';
const SECTIONS = ['uses', 'construction sources', 'perm sources'];

const cell = (r: unknown[], i: number): string => {
  const v = r[i];
  return v == null ? '' : String(v).trim();
};

function parseSections(values: unknown[][]): ProformaSection[] {
  const sections: ProformaSection[] = [];
  let current: ProformaSection | null = null;
  for (const raw of values) {
    const r = Array.isArray(raw) ? raw : [];
    const q = cell(r, 16); // col Q: label
    if (!q) continue;
    const lower = q.toLowerCase();
    if (lower === 'sources & uses') continue;
    if (SECTIONS.includes(lower)) {
      // The Uses section's first row is also the column-header row
      // (Per GSF / Per Unit / $) — start the section without adding a line.
      current = { title: q, lines: [] };
      sections.push(current);
      continue;
    }
    if (!current) continue;
    if (lower.startsWith('total')) {
      current.lines.push({ label: q, pct: cell(r, 17), perGsf: cell(r, 18), perUnit: cell(r, 19), amount: cell(r, 20), isTotal: true });
      continue;
    }
    current.lines.push({ label: q, pct: cell(r, 17), perGsf: cell(r, 18), perUnit: cell(r, 19), amount: cell(r, 20) });
  }
  return sections.filter((s) => s.lines.length > 0);
}

export async function loadProforma(): Promise<ApiRows<ProformaSection>> {
  if (!sheetsReady()) {
    const s = sampleProforma();
    return { rows: s.sections, source: 'sample', proforma: s.meta };
  }
  return cached(CACHE_KEY, async () => {
    const [active, workbooks, scenario] = await Promise.all([
      hdfmValuesGet('Active!A1:U36'),
      hdfmValuesGet('Workbooks!A15:B20'),
      hdfmValuesGet('Client Input!G3'),
    ]);
    const project = active.length > 1 ? cell(active[1], 2) : '';
    let code = '';
    let feedLive = false;
    for (const raw of workbooks) {
      const r = Array.isArray(raw) ? raw : [];
      const label = cell(r, 0).toLowerCase();
      if (label === 'active project') code = cell(r, 1).toUpperCase();
      if (label === 'workbook feed live') feedLive = cell(r, 1).toUpperCase() === 'TRUE';
    }
    const scenarioText = scenario.length && scenario[0] ? cell(scenario[0], 0) : '';
    const sections = parseSections(active);
    return { rows: sections, source: 'live' as const, proforma: { project, code, scenario: scenarioText, feedLive } };
  });
}
