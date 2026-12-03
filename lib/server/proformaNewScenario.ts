import { callHdfm, HdfmWebAppError, type HdfmField } from './hdfmWebApp';
import { hdfmValuesGet } from './googleSheets';

// The Proforma tab's "New scenario" form. It is filled from an existing scenario
// (the suggestion), and the new scenario is saved through the HDFM's own
// submitClientData, which also makes it the model's active scenario.

/** A form field as the dashboard shows it. Assumption rows are left out: they always follow Base. */
export interface ScenarioField {
  rowIndex: number;
  category: string;
  label: string;
  type: string;
  min: number | null;
  max: number | null;
  options: string[] | null;
}
export type FieldValue = string | boolean;
export interface ScenarioForm { fields: ScenarioField[]; values: Record<string, FieldValue> }

const visible = (f: HdfmField) => !f.isAssumption && !f.hidden && Number.isInteger(f.rowIndex);

async function setup(): Promise<HdfmField[]> {
  const s = await callHdfm<{ fields?: HdfmField[] }>('getFormSetup', {});
  return (s.fields ?? []).filter(visible);
}

const toNum = (v: unknown): number | null => {
  if (typeof v === 'number') return isFinite(v) ? v : null;
  const t = String(v ?? '').replace(/[^0-9.-]/g, '');
  if (!t) return null;
  const n = parseFloat(t);
  return isNaN(n) ? null : n;
};

/** A raw sheet value -> the form's value, as the HDFM website's populateGrid does. */
export function formValue(f: Pick<HdfmField, 'type'>, raw: unknown): FieldValue {
  if (f.type === 'yesno') return raw === true || /^(true|yes)$/i.test(String(raw ?? ''));
  if (raw === '' || raw == null) return '';
  if (f.type === 'percentage') {
    const n = toNum(raw);
    // A percent string ("4.5%") is already x100; a raw fraction (0.045) isn't.
    if (n === null) return '';
    return String(parseFloat((/%/.test(String(raw)) ? n : n * 100).toFixed(6)));
  }
  if (f.type === 'currency' || f.type === 'number') { const n = toNum(raw); return n === null ? '' : String(n); }
  if (f.type === 'monthyear') {
    const s = String(raw);
    const m = s.match(/^(\d{1,2})\/\d{1,2}\/(\d{4})$/) || null;
    if (m) return `${m[2]}-${m[1].padStart(2, '0')}`;
    const d = new Date(s);
    return isNaN(+d) ? '' : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  }
  return String(raw);
}

/** A value typed in the dashboard -> the value submitClientData expects, or null when it is invalid. */
export function cleanValue(f: Pick<HdfmField, 'type' | 'options'>, v: unknown): FieldValue | null {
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

export async function loadScenarioForm(code: string, from: string): Promise<ScenarioForm> {
  const [fields, data] = await Promise.all([
    setup(),
    callHdfm<Record<string, unknown>>('getScenarioData', { property: code, scenario: from }),
  ]);
  const values: Record<string, FieldValue> = {};
  for (const f of fields) values[String(f.rowIndex)] = formValue(f, data?.[String(f.rowIndex)]);
  return {
    fields: fields.map((f) => ({
      rowIndex: f.rowIndex, category: f.category, label: f.label, type: f.type,
      min: f.min ?? null, max: f.max ?? null, options: Array.isArray(f.options) ? f.options.map(String) : null,
    })),
    values,
  };
}

/** Save a new scenario: every visible field from `values` (the form, pre-filled from a suggestion). */
export async function createScenario(code: string, name: string, values: Record<string, unknown>): Promise<void> {
  const top = await hdfmValuesGet("'Client Input'!1:2");
  const [codes = [], names = []] = top;
  for (let c = 7; c < codes.length; c++) {
    if (String(codes[c] ?? '').trim().toUpperCase() === code && String(names[c] ?? '').trim().toLowerCase() === name.toLowerCase()) {
      throw new HdfmWebAppError(`${code} already has a scenario called "${name}". Pick another name.`);
    }
  }
  if (!codes.slice(7).some((c) => String(c ?? '').trim().toUpperCase() === code)) {
    throw new HdfmWebAppError(`${code} isn't a project in the model.`);
  }
  const fields = await setup();
  const inputs = [];
  for (const f of fields) {
    const key = String(f.rowIndex);
    if (!(key in values)) continue;
    const value = cleanValue(f, values[key]);
    if (value === null) throw new HdfmWebAppError(`"${f.label}" isn't a valid ${f.type === 'monthyear' ? 'month' : f.type}.`);
    inputs.push({ rowIndex: f.rowIndex, value, type: f.type, location: f.location ?? '', category: f.category, isAssumption: false });
  }
  await callHdfm('submitClientData', {
    payload: { property: code, scenario: name, isNew: true, newScenarioName: name, inputs, log: null },
  });
}
