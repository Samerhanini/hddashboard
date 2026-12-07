import { hdfmBatchUpdate, hdfmGridGet, hdfmSheetId, hdfmValuesGetRaw } from './googleSheets';
import { colLetters } from './proformaSwitch';
import { clientInputLayout, type ClientInputLayout, LayoutError } from './clientInputLayout';

// The Proforma tab's "New scenario" form, done by the dashboard itself through the
// Sheets API (no Apps Script). It repeats what the HDFM website's save
// (submitClientData with isNew) does on the Client Input tab:
//   - read the input fields from columns A-F (bold label = category, everything
//     under "ASSUMPTIONS" is an assumption; the Field Schema tab may override
//     category and type). One change from the HDFM: a field's type comes first
//     from the project's own column (its dropdown, checkbox or date format), and
//     only then from column B, because column B is wrong for some rows (the loan
//     types have a stray checkbox there while the scenarios hold a dropdown),
//   - insert a column right after the project's last scenario,
//   - start from the project's first (base) column, put the form's values over it,
//   - check the loan rules (one construction loan, one takeout loan, no HUD /
//     agency loan with C-PACE or ASPIRE),
//   - link the assumption rows to the base column (=H<row>), copy the header formulas
//     (Scenario, Loan Code, Incentive Code…) from the source column, so the model names it,
//   - tick the new column's "Active in model" and "Website Live" boxes and untick the others.
// The header rows are found by their column-A labels (clientInputLayout), not fixed row numbers.
// All sheet changes go in one batchUpdate, which Google applies whole or not at all.

const TAB = 'Client Input';
/** First scenario column (H), 0-based. G is the model's live "Active" copy. */
const FIRST_COL = 7;
const FIELD_TYPES = ['text', 'currency', 'percentage', 'number', 'yesno', 'dropdown', 'monthyear'];

export class ScenarioError extends Error {}

/** One input row of Client Input, as the HDFM's getFormSetup reads it. */
export interface ModelField {
  rowIndex: number;
  category: string;
  label: string;
  type: string;
  min: number | null;
  max: number | null;
  options: string[] | null;
  isAssumption: boolean;
  key: string;
}

/** A form field as the dashboard shows it. Assumption rows are left out: they always follow Base. */
export type ScenarioField = Pick<ModelField, 'rowIndex' | 'category' | 'label' | 'type' | 'min' | 'max' | 'options'>;
export type FieldValue = string | boolean;
export interface ScenarioForm { fields: ScenarioField[]; values: Record<string, FieldValue> }

export type Validation = { kind: 'list'; options: string[] } | { kind: 'checkbox' } | null;

/** What the dashboard needs from one row of Client Input. */
export interface SetupRow {
  /** A..F as shown (formattedValue). */
  text: string[];
  /** C and D as stored. */
  min: unknown;
  max: unknown;
  bold: boolean;
  /** Column B's data validation, and whether column B holds a true/false. */
  validation: Validation;
  bIsBool: boolean;
  /** The same row in the project's own scenario column: validation, number format type, stored value. */
  cell: { validation: Validation; format: string; pattern: string; value: unknown };
}

const str = (v: unknown) => String(v ?? '').trim();
const num = (v: unknown): number | null => {
  if (v === '' || v == null) return null;
  const n = typeof v === 'number' ? v : parseFloat(String(v));
  return isFinite(n) ? n : null;
};

/** getFormSetupInferred_ + applyFieldSchema_. `rows[i]` is sheet row i + 1. Pure, for tests. */
export function inferFields(rows: SetupRow[], schema: unknown[][], firstFieldRow: number): ModelField[] {
  const fields: ModelField[] = [];
  let category = 'General';
  let inAssumptions = false;
  for (let i = firstFieldRow - 1; i < rows.length; i++) {
    const r = rows[i];
    const label = str(r?.text[0]);
    if (!label) continue;
    if (r.bold) {
      category = label;
      if (category.toUpperCase() === 'ASSUMPTIONS') inAssumptions = true;
      continue;
    }
    const fmt = str(r.text[1]).toUpperCase();
    const own = r.cell;
    let type = 'text';
    let options: string[] | null = null;
    if (own.validation?.kind === 'list') { type = 'dropdown'; options = own.validation.options; }
    else if (own.validation?.kind === 'checkbox' || typeof own.value === 'boolean') type = 'yesno';
    else if (own.validation === null && r.validation?.kind === 'list') { type = 'dropdown'; options = r.validation.options; }
    else if (r.validation?.kind === 'checkbox' && r.bIsBool) type = 'yesno';
    else if (own.format === 'DATE' || own.format === 'DATE_TIME') type = 'monthyear';
    else if (own.format === 'PERCENT') type = 'percentage';
    else if (own.format === 'CURRENCY' || own.pattern.includes('$')) type = 'currency';
    else {
      // The HDFM's own rules, from column B's text.
      if (fmt.includes('$') || fmt.includes('CURRENCY')) type = 'currency';
      else if (fmt.includes('%') || fmt.includes('PERCENT')) type = 'percentage';
      else if (fmt.includes('COUNT') || fmt.includes('NUMBER') || fmt.includes('0')) type = 'number';
      if (fmt.includes('YES') || fmt.includes('NO') || fmt.includes('BOOL') || category.toUpperCase().includes('INCENTIVES')) type = 'yesno';
      else if (label.toLowerCase().includes('closing date')) type = 'monthyear';
      else if (type === 'text' && typeof own.value === 'number') type = 'number';
    }
    let min = num(r.min);
    let max = num(r.max);
    if (type === 'percentage') { if (min !== null) min *= 100; if (max !== null) max *= 100; }
    fields.push({ rowIndex: i + 1, category, label, type, min, max, options, isAssumption: inAssumptions, key: str(r.text[5]) });
  }

  const byKey: Record<string, unknown[]> = {};
  for (const s of schema) { const k = str(s[0]); if (k) byKey[k] = s; }
  for (const f of fields) {
    const s = f.key ? byKey[f.key] : undefined;
    if (!s) continue;
    if (str(s[3])) f.category = str(s[3]);
    const t = str(s[4]).toLowerCase();
    if (t && t !== f.type && FIELD_TYPES.includes(t) && !(t === 'dropdown' && !f.options)) {
      if (t === 'percentage' && f.type !== 'percentage') { if (f.min !== null) f.min *= 100; if (f.max !== null) f.max *= 100; }
      else if (f.type === 'percentage' && t !== 'percentage') { if (f.min !== null) f.min /= 100; if (f.max !== null) f.max /= 100; }
      f.type = t;
    }
  }
  return fields;
}

// ---- values ---------------------------------------------------------------

/** Sheets date serial (days since 1899-12-30) <-> 'YYYY-MM'. */
const EPOCH = Date.UTC(1899, 11, 30);
const monthToSerial = (ym: string) => { const [y, m] = ym.split('-').map(Number); return (Date.UTC(y, m - 1, 1) - EPOCH) / 86_400_000; };
const serialToMonth = (n: number) => { const d = new Date(EPOCH + Math.round(n) * 86_400_000); return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`; };

const toNum = (v: unknown): number | null => {
  if (typeof v === 'number') return isFinite(v) ? v : null;
  const t = String(v ?? '').replace(/[^0-9.-]/g, '');
  if (!t) return null;
  const n = parseFloat(t);
  return isNaN(n) ? null : n;
};

/** A stored sheet value -> the form's value, as the HDFM website shows it. */
export function formValue(f: Pick<ModelField, 'type'>, raw: unknown): FieldValue {
  if (f.type === 'yesno') return raw === true || /^(true|yes)$/i.test(String(raw ?? ''));
  if (raw === '' || raw == null) return '';
  if (f.type === 'percentage') {
    const n = toNum(raw);
    // A percent string ("4.5%") is already x100; a stored fraction (0.045) isn't.
    if (n === null) return '';
    return String(parseFloat((/%/.test(String(raw)) ? n : n * 100).toFixed(6)));
  }
  if (f.type === 'currency' || f.type === 'number') { const n = toNum(raw); return n === null ? '' : String(n); }
  if (f.type === 'monthyear') {
    if (typeof raw === 'number') return serialToMonth(raw);
    const s = String(raw);
    const m = s.match(/^(\d{1,2})\/\d{1,2}\/(\d{4})$/);
    if (m) return `${m[2]}-${m[1].padStart(2, '0')}`;
    const d = new Date(s);
    return isNaN(+d) ? '' : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  }
  return String(raw);
}

/** A value typed in the dashboard, checked for its type; null when it is invalid. */
export function cleanValue(f: Pick<ModelField, 'type' | 'options'>, v: unknown): FieldValue | null {
  if (f.type === 'yesno') return typeof v === 'boolean' ? v : null;
  if (typeof v !== 'string' || v.length > 200) return null;
  const s = v.trim();
  if (s === '') return '';
  if (f.type === 'percentage' || f.type === 'currency' || f.type === 'number') {
    const t = s.replace(/[,$%\s]/g, '');
    return /^-?\d+(\.\d+)?$/.test(t) ? t : null;
  }
  if (f.type === 'monthyear') return /^\d{4}-(0[1-9]|1[0-2])$/.test(s) ? s : null;
  if (f.type === 'dropdown' && Array.isArray(f.options) && f.options.length) return f.options.map(String).includes(s) ? s : null;
  return s;
}

/** A cleaned form value -> what goes in the cell (submitClientData's conversions). */
function cellValue(type: string, v: FieldValue): unknown {
  if (type === 'yesno') return v === true;
  if (v === '') return '';
  if (type === 'percentage') return parseFloat(String(v)) / 100;
  if (type === 'currency' || type === 'number') return parseFloat(String(v));
  if (type === 'monthyear') return monthToSerial(String(v));
  // A typed number stays a number, as the HDFM's setValues would store it.
  if (typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v)) return parseFloat(v);
  return v;
}

// ---- loan rules (submitClientData's checks) -------------------------------

const lower = (s: string) => s.toLowerCase();
const isConstruction = (f: ModelField) => f.type === 'yesno' && f.category.toUpperCase().includes('CONSTRUCTION LOAN');
const isTakeout = (f: ModelField) => f.type === 'yesno' && f.category.toUpperCase().includes('TAKEOUT LOAN');
const isHudOrAgency = (label: string) => lower(label).includes('hud') || /agency|freddie|fannie/.test(lower(label));
const isCpace = (label: string) => lower(label).replace(/[\s-]/g, '').includes('cpace');
const isAspire = (label: string) => lower(label).includes('aspire');

/** The HDFM's loan checks on a finished column; the error message, or null. Pure, for tests. */
export function loanRuleError(fields: ModelField[], col: unknown[]): string | null {
  const on = (f: ModelField) => col[f.rowIndex - 1] === true;
  const construction = fields.filter(isConstruction);
  const takeout = fields.filter(isTakeout);
  if (construction.length && construction.filter(on).length !== 1) return 'Exactly one Construction Loan Type must be selected.';
  if (takeout.length && takeout.filter(on).length !== 1) return 'Exactly one Takeout Loan Type must be selected.';
  const selected = [...construction.filter(on), ...takeout.filter(on)];
  const blockers = selected.filter((f) => isHudOrAgency(f.label)).map((f) => f.label);
  if (!blockers.length) return null;
  if (construction.filter(on).some((f) => isCpace(f.label))) return `C-PACE construction can't be combined with ${blockers.join(', ')}.`;
  const aspire = fields.filter((f) => f.category.toUpperCase().includes('INCENTIVE') && isAspire(f.label)).some(on);
  if (aspire) return `ASPIRE can't be combined with ${blockers.join(', ')}.`;
  return null;
}

// ---- the plan -------------------------------------------------------------

export interface NewScenarioPlan {
  /** 0-based column the new scenario is inserted at. */
  insertAt: number;
  /** 0-based column the values were copied from (Base, or the project's last column). */
  source: number;
  /** Rows 1..n of the new column: values, or { formula } for assumption rows. */
  column: (unknown | { formula: string })[];
  /** Rows (1-based) that hold a month and get the "mmm yyyy" format. */
  monthRows: number[];
  /** Rows (1-based) that are checkboxes. */
  checkboxRows: number[];
  /** 0-based columns (after the insert) whose "Active in model" box is unticked. */
  untick: number[];
  /** Where the header rows are. */
  layout: ClientInputLayout;
}

/**
 * Work out the new column from the Client Input values (`table`, row-major, as stored) without
 * touching the sheet. Throws ScenarioError when it can't be done. Pure, for tests.
 */
export function planNewScenario(table: unknown[][], fields: ModelField[], code: string, values: Record<string, unknown>): NewScenarioPlan {
  let layout: ClientInputLayout;
  try { layout = clientInputLayout(table); } catch (e) { throw new ScenarioError((e as LayoutError).message); }
  const codes = table[layout.code] ?? [], names = table[layout.name] ?? [], ticks = table[layout.active] ?? [];
  const width = Math.max(codes.length, names.length, ticks.length);
  for (let c = FIRST_COL; c < width; c++) {
    if (str(names[c]).startsWith('__')) throw new ScenarioError('An analysis is running in the model right now. Try again in a few minutes.');
  }
  // Since Dec 7, 2026 the Scenario row is a formula (loan letter + running number, e.g. D.2), so the
  // new column's name comes from the model; the project's first column plays the old "Base" role.
  let lastProp = -1;
  let base = -1;
  for (let c = FIRST_COL; c < width; c++) {
    if (str(codes[c]).toUpperCase() !== code) continue;
    lastProp = c;
    if (base < 0) base = c;
  }
  if (lastProp < 0) throw new ScenarioError(`${code} isn't a project in the model.`);
  const source = base >= 0 ? base : lastProp;
  const insertAt = lastProp + 1;

  const n = Math.max(table.length, layout.firstField, ...fields.map((f) => f.rowIndex));
  const column: unknown[] = Array.from({ length: n }, (_, r) => table[r]?.[source] ?? '');
  column[layout.code] = code;
  column[layout.active] = true;
  // Shown on the Proforma tab (and the HDFM website), which list Website Live scenarios only.
  if (layout.websiteLive >= 0) column[layout.websiteLive] = true;

  const monthRows: number[] = [];
  for (const f of fields) {
    if (f.isAssumption) continue;
    const key = String(f.rowIndex);
    if (!(key in values)) continue;
    const v = cleanValue(f, values[key]);
    if (v === null) throw new ScenarioError(`"${f.label}" isn't a valid ${f.type === 'monthyear' ? 'month' : f.type}.`);
    column[f.rowIndex - 1] = cellValue(f.type, v);
    if (f.type === 'monthyear') monthRows.push(f.rowIndex);
  }

  const err = loanRuleError(fields, column);
  if (err) throw new ScenarioError(err);

  // Assumption rows follow the project's Base column (the HDFM's linkAssumptionRowsToBase).
  // Base sits left of the insert, so its letter doesn't move.
  if (base >= 0) for (const f of fields) if (f.isAssumption) column[f.rowIndex - 1] = { formula: `=${colLetters(base)}${f.rowIndex}` };

  const untick: number[] = [];
  for (let c = FIRST_COL; c < width; c++) if (str(ticks[c]).toUpperCase() === 'TRUE') untick.push(c >= insertAt ? c + 1 : c);

  return { insertAt, source, column, monthRows, checkboxRows: fields.filter((f) => f.type === 'yesno').map((f) => f.rowIndex), untick, layout };
}

const cellData = (v: unknown) => {
  if (v && typeof v === 'object' && 'formula' in v) return { userEnteredValue: { formulaValue: (v as { formula: string }).formula } };
  if (typeof v === 'boolean') return { userEnteredValue: { boolValue: v } };
  if (typeof v === 'number' && isFinite(v)) return { userEnteredValue: { numberValue: v } };
  if (v === '' || v == null) return {};
  return { userEnteredValue: { stringValue: String(v) } };
};

/** The batchUpdate requests for a plan. Pure, for tests. */
export function planRequests(sheetId: number, p: NewScenarioPlan): unknown[] {
  const n = p.column.length;
  const col = (c: number, r0: number, r1: number) => ({ sheetId, startRowIndex: r0, endRowIndex: r1, startColumnIndex: c, endColumnIndex: c + 1 });
  const values = (r0: number, r1: number) => ({
    updateCells: {
      start: { sheetId, rowIndex: r0, columnIndex: p.insertAt },
      rows: p.column.slice(r0, r1).map((v) => ({ values: [cellData(v)] })),
      fields: 'userEnteredValue',
    },
  });
  return [
    { insertDimension: { range: { sheetId, dimension: 'COLUMNS', startIndex: p.insertAt, endIndex: p.insertAt + 1 }, inheritFromBefore: true } },
    // Same look and the same dropdowns / checkboxes as the column it starts from.
    { copyPaste: { source: col(p.source, 0, n), destination: col(p.insertAt, 0, n), pasteType: 'PASTE_FORMAT' } },
    { copyPaste: { source: col(p.source, 0, n), destination: col(p.insertAt, 0, n), pasteType: 'PASTE_DATA_VALIDATION' } },
    values(0, n),
    // Header rows the model fills itself (Summary, Incentive Code, Loan Code): copied as formulas,
    // so their references move to the new column. Pasted after the values, so they win.
    ...[p.layout.name, ...p.layout.copied].map((r) => ({ copyPaste: { source: col(p.source, r, r + 1), destination: col(p.insertAt, r, r + 1), pasteType: 'PASTE_FORMULA' } })),
    ...p.checkboxRows.map((r) => ({ setDataValidation: { range: col(p.insertAt, r - 1, r), rule: { condition: { type: 'BOOLEAN' } } } })),
    ...p.monthRows.map((r) => ({
      repeatCell: { range: col(p.insertAt, r - 1, r), cell: { userEnteredFormat: { numberFormat: { type: 'DATE', pattern: 'mmm yyyy' } } }, fields: 'userEnteredFormat.numberFormat' },
    })),
    ...p.untick.map((c) => ({
      updateCells: { start: { sheetId, rowIndex: p.layout.active, columnIndex: c }, rows: [{ values: [{ userEnteredValue: { boolValue: false } }] }], fields: 'userEnteredValue' },
    })),
  ];
}

// ---- reading the model ----------------------------------------------------

interface GridCell {
  formattedValue?: string;
  effectiveValue?: { numberValue?: number; stringValue?: string; boolValue?: boolean };
  effectiveFormat?: { textFormat?: { bold?: boolean }; numberFormat?: { type?: string; pattern?: string } };
  dataValidation?: { condition?: { type?: string; values?: { userEnteredValue?: string }[] } };
}

const GRID_FIELDS = 'sheets.data.rowData.values(formattedValue,effectiveValue,effectiveFormat(textFormat.bold,numberFormat),dataValidation.condition)';
const stored = (c?: GridCell): unknown => c?.effectiveValue?.boolValue ?? c?.effectiveValue?.numberValue ?? c?.effectiveValue?.stringValue ?? '';

/** The input fields, with types read from the project's column `col` (0-based). */
async function readFields(col: number): Promise<ModelField[]> {
  const letter = colLetters(col);
  const [grid, schema] = await Promise.all([
    hdfmGridGet([`'${TAB}'!A1:F`, `'${TAB}'!${letter}1:${letter}`], GRID_FIELDS),
    // The Field Schema tab is optional; the HDFM ignores it when it can't be read.
    hdfmValuesGetRaw("'Field Schema'!A2:G").catch(() => [] as unknown[][]),
  ]);
  const data = (grid.sheets as { data?: { rowData?: { values?: GridCell[] }[] }[] }[] | undefined)?.[0]?.data ?? [];
  const left = data[0]?.rowData ?? [];
  const own = data[1]?.rowData ?? [];

  // Dropdowns whose options live in a range ("='Loan Type Lists'!$V$21:$V$26").
  const rangeOf = (c?: GridCell) => c?.dataValidation?.condition?.type === 'ONE_OF_RANGE'
    ? String(c.dataValidation.condition.values?.[0]?.userEnteredValue ?? '').replace(/^=/, '').replace(/\$/g, '') : '';
  const ranges = [...new Set([...left.map((r) => rangeOf(r.values?.[1])), ...own.map((r) => rangeOf(r.values?.[0]))].filter(Boolean))];
  const lists: Record<string, string[]> = {};
  await Promise.all(ranges.map(async (r) => {
    const vals = await hdfmValuesGetRaw(r).catch(() => [] as unknown[][]);
    lists[r] = vals.flat().map(str).filter(Boolean);
  }));
  const validation = (c?: GridCell): Validation => {
    const cond = c?.dataValidation?.condition;
    if (cond?.type === 'ONE_OF_LIST') return { kind: 'list', options: (cond.values ?? []).map((x) => String(x.userEnteredValue ?? '')) };
    if (cond?.type === 'ONE_OF_RANGE') { const o = lists[rangeOf(c)]; return o?.length ? { kind: 'list', options: o } : null; }
    if (cond?.type === 'BOOLEAN') return { kind: 'checkbox' };
    return null;
  };

  const rows: SetupRow[] = left.map((r, i) => {
    const v = r.values ?? [];
    const o = own[i]?.values?.[0];
    return {
      text: [0, 1, 2, 3, 4, 5].map((j) => v[j]?.formattedValue ?? ''),
      min: stored(v[2]),
      max: stored(v[3]),
      bold: !!v[0]?.effectiveFormat?.textFormat?.bold,
      validation: validation(v[1]),
      bIsBool: typeof v[1]?.effectiveValue?.boolValue === 'boolean',
      cell: {
        validation: validation(o),
        format: o?.effectiveFormat?.numberFormat?.type ?? '',
        pattern: o?.effectiveFormat?.numberFormat?.pattern ?? '',
        value: stored(o),
      },
    };
  });
  return inferFields(rows, schema, clientInputLayout(rows.map((r) => [r.text[0]])).firstField + 1);
}

const formField = (f: ModelField): ScenarioField => ({ rowIndex: f.rowIndex, category: f.category, label: f.label, type: f.type, min: f.min, max: f.max, options: f.options });

/** The form for a new scenario of `code`, pre-filled from its scenario `from` (blanks fall back to Base). */
export async function loadScenarioForm(code: string, from: string): Promise<ScenarioForm> {
  const table = await hdfmValuesGetRaw(`'${TAB}'`);
  let L: ClientInputLayout;
  try { L = clientInputLayout(table); } catch (e) { throw new ScenarioError((e as LayoutError).message); }
  const codes = table[L.code] ?? [], names = table[L.name] ?? [];
  let col = -1;
  let base = -1;
  for (let c = FIRST_COL; c < codes.length; c++) {
    if (str(codes[c]).toUpperCase() !== code) continue;
    if (lower(str(names[c])) === lower(from)) col = c;
    if (base < 0) base = c;
  }
  if (col < 0) throw new ScenarioError(`There is no "${from}" scenario for ${code} in the model.`);
  const fields = await readFields(base >= 0 ? base : col);
  const visible = fields.filter((f) => !f.isAssumption);
  const values: Record<string, FieldValue> = {};
  for (const f of visible) {
    let raw = table[f.rowIndex - 1]?.[col];
    if ((raw === '' || raw == null) && base >= 0) raw = table[f.rowIndex - 1]?.[base];
    values[String(f.rowIndex)] = formValue(f, raw);
  }
  return { fields: visible.map(formField), values };
}

/** Add the scenario to Client Input and make it the model's active one. */
/** Returns the name the model gave the new scenario (its Scenario formula, e.g. "D.6"). */
export async function createScenario(code: string, values: Record<string, unknown>): Promise<string> {
  const sheetId = await hdfmSheetId(TAB);
  if (sheetId === null) throw new Error(`The HDFM has no "${TAB}" tab.`);
  // Types come from the project's Base (as in the form); the plan is then made on a fresh read,
  // right before the write, so the insert lands where the plan expects.
  const first = planNewScenario(await hdfmValuesGetRaw(`'${TAB}'`), [], code, {});
  const fields = await readFields(first.source);
  const plan = planNewScenario(await hdfmValuesGetRaw(`'${TAB}'`), fields, code, values);
  await hdfmBatchUpdate(planRequests(sheetId, plan));
  const back = await hdfmValuesGetRaw(`'${TAB}'!${colLetters(plan.insertAt)}${plan.layout.name + 1}`);
  return str(back[0]?.[0]);
}
