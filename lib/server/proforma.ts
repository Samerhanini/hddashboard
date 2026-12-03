import type { ApiRows, ProformaFact, ProformaMilestone, ProformaScenario, ProformaSection, ProformaSnapshot } from '../types';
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
//
// Saved scenarios: a script in the HDFM (scripts/hdfm/DashboardResults.gs) copies
// Active!A1:U36 to its "Dashboard Results" tab each time a scenario is picked, one
// row per project code + scenario. The dashboard only reads that tab, with the same
// parsers as the live block, and never writes to the model.

export const PROFORMA_CACHE_KEY = 'sheets:hdfm:proforma';
const CACHE_KEY = PROFORMA_CACHE_KEY;
/** Short TTL: people switch the model's active project and expect the tab to follow. */
const TTL_MS = 60 * 1000;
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

/** Performance metrics (Active!I2:O11): label in I, value in J; label in M, value in O.
    "Un-Trended"/"Trended" rows sit under a yield heading and get its name. */
function parseMetrics(values: unknown[][]): ProformaFact[] {
  const out: ProformaFact[] = [];
  let group = '';
  for (let i = 1; i <= 10 && i < values.length; i++) {
    const r = Array.isArray(values[i]) ? values[i] : [];
    const a = cell(r, 8), av = cell(r, 9);
    if (a && av) out.push({ label: a, value: av });
    const b = cell(r, 12), bv = cell(r, 14);
    if (!b) continue;
    if (!bv) { group = b; continue; }
    const sub = /^(un-)?trended$/i.test(b);
    out.push({ label: sub && group ? `${group} (${b.toLowerCase()})` : b, value: bv });
  }
  return out;
}

/** Building overview (Active!B2:G11): label in B, value in C; label in E, value in G. */
function parseBuilding(values: unknown[][]): ProformaFact[] {
  const out: ProformaFact[] = [];
  for (let i = 1; i <= 10 && i < values.length; i++) {
    const r = Array.isArray(values[i]) ? values[i] : [];
    const a = cell(r, 1), av = cell(r, 2);
    if (a && av && a.toLowerCase() !== 'project name') out.push({ label: a, value: av });
    // Value in G; F sometimes holds a note ("96% efficiency" beside "312,950 SF").
    const b = cell(r, 4), f = cell(r, 5), g = cell(r, 6);
    const bv = f && g ? `${g} (${f})` : g || f;
    if (b && bv) out.push({ label: b, value: bv });
  }
  return out;
}

/** Timeline (Active!B13:G22): rows after "TIMELINE" until the first blank label. */
function parseTimeline(values: unknown[][]): ProformaMilestone[] {
  const out: ProformaMilestone[] = [];
  let on = false;
  for (const raw of values) {
    const r = Array.isArray(raw) ? raw : [];
    const label = cell(r, 1);
    if (!on) { if (label.toUpperCase() === 'TIMELINE') on = true; continue; }
    if (!label) { if (out.length) break; continue; }
    out.push({ label, month: cell(r, 4), date: cell(r, 6) });
  }
  return out;
}

/** Client Input rows shown in the scenario comparison, in this order (matched on column A). */
const INPUT_ROWS = ['Source', 'Lender', 'Construction Loan', 'Takeout Loan', 'Closing Date', 'Construction Period (Mo)', 'Pref Equity', 'Deferred dev fee', 'Exit Cap Rate'];
const INCENTIVE_ROWS = ['4% LIHTC', '9% LIHTC', 'FHTC', 'SHTC', 'ASPIRE', 'GL'];
export const INPUT_LABELS = [...INPUT_ROWS.slice(0, 4), 'Incentives', ...INPUT_ROWS.slice(4)];

/** Scenario columns of Client Input (H onward): row 1 code, row 2 name, row 3 summary,
    row 4 "Active in model". Column G is the model's live copy and is skipped. */
function parseScenarios(values: unknown[][]): ProformaScenario[] {
  const rowOf = (label: string) => values.find((r) => Array.isArray(r) && cell(r, 0).toLowerCase() === label.toLowerCase()) ?? [];
  const [codes = [], names = [], summaries = [], active = []] = values;
  const out: ProformaScenario[] = [];
  for (let c = 7; c < (codes as unknown[]).length; c++) {
    const code = cell(codes as unknown[], c).toUpperCase();
    if (!code || code === 'ACTIVE') continue;
    const inputs: Record<string, string> = {};
    for (const label of INPUT_ROWS) inputs[label] = cell(rowOf(label), c);
    inputs.Incentives = INCENTIVE_ROWS.filter((l) => cell(rowOf(l), c).toUpperCase() === 'TRUE').join(' + ');
    out.push({
      code,
      name: cell(names as unknown[], c) || 'Base',
      summary: cell(summaries as unknown[], c),
      selected: cell(active as unknown[], c).toUpperCase() === 'TRUE',
      inputs,
    });
  }
  return out;
}

/** Tab of the HDFM where its Dashboard Results script saves each scenario's Active block. */
const RESULTS_RANGE = "'Dashboard Results'!A2:F500";
const scenarioKey = (code: string, name: string) => `${code.trim().toUpperCase()}|${name.trim().toLowerCase()}`;

/** Rows of the Dashboard Results tab: Code | Scenario | Summary | Project | Saved at | Active tab (JSON). */
function parseSaved(values: unknown[][]): ProformaSnapshot[] {
  const out: ProformaSnapshot[] = [];
  for (const raw of values) {
    const r = Array.isArray(raw) ? raw : [];
    const code = cell(r, 0).toUpperCase();
    const name = cell(r, 1);
    if (!code || !name) continue;
    let grid: unknown[][];
    try {
      const g = JSON.parse(cell(r, 5));
      if (!Array.isArray(g)) continue;
      grid = g.map((row: unknown) => (Array.isArray(row) ? row : []));
    } catch {
      continue;
    }
    const sections = parseSections(grid);
    if (!sections.length) continue;
    out.push({
      code, name, scenario: cell(r, 2), project: cell(r, 3), savedAt: cell(r, 4),
      sections, metrics: parseMetrics(grid), building: parseBuilding(grid), timeline: parseTimeline(grid),
    });
  }
  return out;
}

/** The saved rows, or none while the tab doesn't exist yet (the script creates it on its first save). */
async function readSaved(): Promise<ProformaSnapshot[]> {
  try {
    return parseSaved(await hdfmValuesGet(RESULTS_RANGE));
  } catch (err) {
    if (!/unable to parse range/i.test(err instanceof Error ? err.message : '')) console.error('HDFM Dashboard Results read failed', err);
    return [];
  }
}

export async function loadProforma(): Promise<ApiRows<ProformaSection>> {
  if (!sheetsReady()) {
    const s = sampleProforma();
    return { rows: s.sections, source: 'sample', asOf: new Date().toISOString(), proforma: s.meta };
  }
  return cached(CACHE_KEY, async () => {
    const [active, workbooks, inputs, saved] = await Promise.all([
      hdfmValuesGet('Active!A1:U36'),
      hdfmValuesGet('Workbooks!A15:B20'),
      hdfmValuesGet('Client Input!A1:BJ40'),
      readSaved(),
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
    // Client Input!G3 is the active column's "Summary (auto)".
    const scenarioText = inputs.length > 2 ? cell(inputs[2], 6) : '';
    const scenarios = parseScenarios(inputs);
    // The active project's ticked column names the scenario being calculated.
    const scenarioName = scenarios.find((s) => s.code === code && s.selected)?.name ?? '';
    const asOf = new Date().toISOString();
    const sections = parseSections(active);
    const metrics = parseMetrics(active);
    const building = parseBuilding(active);
    const timeline = parseTimeline(active);
    // Every saved scenario except the one the model is calculating now (that one is shown live).
    const liveKey = scenarioKey(code, scenarioName);
    const snapshots = saved.filter((s) => scenarioKey(s.code, s.name) !== liveKey);
    return {
      rows: sections,
      source: 'live' as const,
      asOf,
      proforma: {
        project, code, scenario: scenarioText, scenarioName, feedLive,
        metrics, building, timeline,
        scenarios,
        inputLabels: INPUT_LABELS,
        snapshots,
      },
    };
  }, TTL_MS);
}
