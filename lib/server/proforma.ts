import type { ApiRows, ProformaFact, ProformaMilestone, ProformaScenario, ProformaSection, ProformaSnapshot } from '../types';
import { sampleProforma } from '../fixtures/people';
import { cached } from './cache';
import { hdfmValuesGet, sheetsReady } from './googleSheets';
import { clientInputLayout } from './clientInputLayout';
import { readSnapshots } from './proformaSnapshots';

// Sources & Uses from the "Active" tab of the HDFM master model
// (HDFM-Master Model-261112): the SOURCES & USES block in columns Q:U,
// rows 1-36 — Uses, Construction Sources, Perm Sources, each with a total.
// The model computes Sources & Uses for its active project only (one
// project+scenario at a time); the project name comes from Active!C2, the
// model code and workbook-feed status from the Workbooks tab, the scenario
// summary from Client Input!G3. Live once GOOGLE_SERVICE_ACCOUNT_JSON is
// set; sample rows until then. Snapshots saved with the tab's Save snapshot
// button come from the roster spreadsheet (proformaSnapshots.ts). A failed read throws (the route answers 502)
// instead of silently showing an empty proforma — same rule as the agenda
// loader.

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

/** A scenario's one-line description, built from its rows now that the model has no Summary row
    (removed Dec 7, 2026): "Freddie → Freddie · 4% LIHTC + FHTC · Merchants Capital". */
function describeColumn(values: unknown[][], c: number): string {
  const rowOf = (label: string) => values.find((r) => Array.isArray(r) && cell(r, 0).toLowerCase() === label.toLowerCase()) ?? [];
  const loans = [cell(rowOf('Construction Loan'), c), cell(rowOf('Takeout Loan'), c)].filter(Boolean).join(' → ');
  const incentives = INCENTIVE_ROWS.filter((l) => cell(rowOf(l), c).toUpperCase() === 'TRUE').join(' + ');
  return [loans, incentives, cell(rowOf('Lender'), c)].filter(Boolean).join(' · ');
}

/** Scenario columns of Client Input (H onward): code, name, summary and "Active in model" rows,
    found by their labels. Column G is the model's live copy and is skipped. */
function parseScenarios(values: unknown[][]): ProformaScenario[] {
  const rowOf = (label: string) => values.find((r) => Array.isArray(r) && cell(r, 0).toLowerCase() === label.toLowerCase()) ?? [];
  const L = clientInputLayout(values);
  const codes = values[L.code] ?? [], names = values[L.name] ?? [], active = values[L.active] ?? [];
  const summaries = L.summary >= 0 ? values[L.summary] ?? [] : [];
  const out: ProformaScenario[] = [];
  for (let c = 7; c < (codes as unknown[]).length; c++) {
    const code = cell(codes as unknown[], c).toUpperCase();
    if (!code || code === 'ACTIVE') continue;
    const inputs: Record<string, string> = {};
    const summary = L.summary >= 0 ? cell(summaries as unknown[], c) : describeColumn(values, c);
    for (const label of INPUT_ROWS) inputs[label] = cell(rowOf(label), c);
    inputs.Incentives = INCENTIVE_ROWS.filter((l) => cell(rowOf(l), c).toUpperCase() === 'TRUE').join(' + ');
    const live = rowOf('Website Live');
    out.push({
      code,
      name: cell(names as unknown[], c) || 'Base',
      summary,
      selected: cell(active as unknown[], c).toUpperCase() === 'TRUE',
      inputs,
      // No "Website Live" row (older sheet) = every scenario shows.
      websiteLive: live.length ? cell(live, c).toUpperCase() === 'TRUE' : true,
      details: parseDetails(values, c),
    });
  }
  return out;
}

const n = (v: string) => { const x = parseFloat(String(v).replace(/[^0-9.-]/g, '')); return isNaN(x) ? 0 : x; };
const fmt = (x: number) => Math.round(x).toLocaleString('en-US');

/** Project facts from Client Input for one scenario column: Building Overview (below
    "Assumptions", the same for every scenario) plus Areas and Unit Count (which can change
    per scenario). Rows are looked up within their section, because labels such as
    "0 Bedroom" repeat under Unit Count and Unit Areas; sections can move on the tab. */
export function parseDetails(values: unknown[][], c: number): ProformaFact[] {
  const map = new Map<string, string>();
  let section = '';
  for (const raw of values) {
    const r = Array.isArray(raw) ? raw : [];
    const label = cell(r, 0);
    if (!label) continue;
    if (r.slice(1).every((x) => !String(x ?? '').trim())) { section = label.toLowerCase(); continue; }
    const key = `${section}|${label.toLowerCase()}`;
    if (!map.has(key)) map.set(key, cell(r, c));
  }
  const get = (sec: string, label: string) => map.get(`${sec}|${label}`) ?? '';
  const out: ProformaFact[] = [];
  const add = (label: string, value: string) => { if (value && value !== '0') out.push({ label, value }); };
  add('Address', [get('building overview', 'address'), get('building overview', 'city, state')].filter(Boolean).join(', '));
  add('Type', get('building overview', 'type'));
  add('Uses', get('building overview', 'uses'));
  const mix = [['0 bedroom', 'Studio'], ['1 bedroom', '1 BR'], ['2 bedroom', '2 BR'], ['3 bedroom', '3 BR']]
    .map(([k, l]) => [l, n(get('unit count', k))] as const);
  const units = mix.reduce((a, [, x]) => a + x, 0);
  if (units) add('Units', fmt(units));
  if (units) add('Unit mix', mix.filter(([, x]) => x > 0).map(([l, x]) => `${fmt(x)} ${l}`).join(' · '));
  const areas = [['residential', 'Residential'], ['retail', 'Retail'], ['amenity/boh', 'Amenity/BOH']]
    .map(([k, l]) => [l, n(get('areas', k))] as const);
  const gsf = areas.reduce((a, [, x]) => a + x, 0);
  if (gsf) add('Gross SF', fmt(gsf));
  for (const [l, x] of areas) if (x) add(`${l} SF`, fmt(x));
  const stories = get('building overview', 'stories');
  const bldgs = n(get('building overview', 'building count'));
  add('Stories', stories ? `${stories}${bldgs > 1 ? ` · ${fmt(bldgs)} buildings` : ''}` : '');
  const land = get('building overview', 'land area');
  add('Land area', /^[\d,.]+\s*sf$/i.test(land) ? `${fmt(n(land))} SF` : land);
  return out;
}

/** The live results as a snapshot (for the Save snapshot button). */
export function liveSnapshot(data: ApiRows<ProformaSection>, savedBy: string): ProformaSnapshot | null {
  const m = data.proforma;
  if (!m || !m.code || !m.scenarioName || !data.rows.length) return null;
  return {
    code: m.code, name: m.scenarioName, project: m.project, scenario: m.scenario,
    savedAt: new Date().toISOString(), savedBy,
    sections: data.rows, metrics: m.metrics, building: m.building, timeline: m.timeline,
  };
}

export async function loadProforma(): Promise<ApiRows<ProformaSection>> {
  if (!sheetsReady()) {
    const s = sampleProforma();
    return { rows: s.sections, source: 'sample', asOf: new Date().toISOString(), proforma: s.meta };
  }
  return cached(CACHE_KEY, async () => {
    const [active, workbooks, inputs, snapshots] = await Promise.all([
      hdfmValuesGet('Active!A1:U36'),
      hdfmValuesGet('Workbooks!A15:B20'),
      hdfmValuesGet('Client Input!A1:BJ140'),
      readSnapshots(),
    ]);
    const project = active.length > 1 ? cell(active[1], 2) : '';
    let code = '';
    let feedLive = false;
    let workbookProject = '';
    let workbookId = '';
    for (const raw of workbooks) {
      const r = Array.isArray(raw) ? raw : [];
      const label = cell(r, 0).toLowerCase();
      if (label === 'active project') code = cell(r, 1).toUpperCase();
      if (label === 'workbook feed live') feedLive = cell(r, 1).toUpperCase() === 'TRUE';
      if (label === "workbook's own active project") workbookProject = cell(r, 1).toUpperCase();
      if (label === 'workbook id for active project') workbookId = cell(r, 1);
    }
    // Client Input column G holds the active column's "Summary (auto)".
    const L = clientInputLayout(inputs);
    const scenarioText = L.summary >= 0 ? cell(inputs[L.summary], 6) : describeColumn(inputs, 6);
    const asOf = new Date().toISOString();
    const sections = parseSections(active);
    const metrics = parseMetrics(active);
    const building = parseBuilding(active);
    const timeline = parseTimeline(active);
    const scenarios = parseScenarios(inputs);
    const scenarioName = scenarios.find((s) => s.code === code && s.selected)?.name;
    // Just after a switch the project workbook still feeds the old project's numbers
    // (it reads the model back through IMPORTRANGE). A project without a workbook has no feed to wait for.
    const settled = !workbookId || workbookProject === code;
    return {
      rows: sections,
      source: 'live' as const,
      asOf,
      proforma: {
        project, code, scenario: scenarioText, scenarioName, feedLive, workbookProject, settled,
        metrics, building, timeline,
        scenarios,
        inputLabels: INPUT_LABELS,
        snapshots,
      },
    };
  }, TTL_MS);
}
