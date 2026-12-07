// Where the HDFM's Client Input header rows are. People add and move rows on that tab
// (Dec 7, 2026: "Loan Code" and "Incentive Code (auto)" went in at rows 3-4, pushing
// "Active in model" from row 4 to row 6), so every reader and writer finds the rows by
// their column-A label instead of a fixed row number.

export interface ClientInputLayout {
  /** 0-based row indexes. */
  code: number;
  name: number;
  summary: number;
  active: number;
  /** -1 when the tab has no "Website Live" row. */
  websiteLive: number;
  /** Header rows that the model fills itself (formulas such as "Summary (auto)", "Incentive Code (auto)") or that sit
      between the scenario name and the ticks ("Loan Code"); a new scenario copies these from its source column. */
  copied: number[];
  /** 0-based index of the first input row after the header block. */
  firstField: number;
}

export class LayoutError extends Error {}

const label = (r: unknown) => String((Array.isArray(r) ? r[0] : '') ?? '').trim().toLowerCase();

/** Find the header rows in `rows` (row-major, at least column A; row i is sheet row i + 1). Pure, for tests. */
export function clientInputLayout(rows: unknown[][]): ClientInputLayout {
  const head = rows.slice(0, 20).map(label);
  const find = (...names: string[]) => head.findIndex((l) => names.includes(l));
  const code = find('property name', 'property code', 'code');
  const name = find('scenario', 'scenario name');
  const summary = find('summary (auto)', 'summary');
  const active = find('active in model');
  const websiteLive = find('website live');
  const missing = [['Property Name', code], ['Scenario', name], ['Active in model', active]].filter(([, i]) => (i as number) < 0).map(([l]) => l);
  if (missing.length) throw new LayoutError(`The HDFM's Client Input tab has no "${missing.join('", "')}" row in column A. The dashboard won't change the model until it does.`);
  const last = Math.max(code, name, summary, active, websiteLive);
  const copied: number[] = [];
  for (let i = 0; i <= last; i++) if (![code, name, active, websiteLive].includes(i)) copied.push(i);
  return { code, name, summary, active, websiteLive, copied, firstField: last + 1 };
}
