import { hdfmCellsUpdateRaw, hdfmValuesGet } from './googleSheets';

// Switches the HDFM master model to another scenario, from the Proforma tab.
// It does exactly what a person does by hand on the Client Input tab: tick the
// scenario's "Active in model" box (row 4) and untick the one(s) ticked before.
// Nothing else in the model is written. The HDFM's own script only reacts to a
// tick by clearing its website cache, which it also does on its 30-minute check
// for edits made through the Sheets API, and row 4 isn't part of that cache.
// The model then recalculates on its own; the Proforma tab polls until it has.

/** First scenario column (H). G is the model's live "Active" copy and is never written. */
const FIRST_COL = 7;

export class SwitchError extends Error {}

/** 0-based column index -> A1 letters (0 -> A, 26 -> AA). */
export function colLetters(i: number): string {
  let n = i + 1;
  let out = '';
  while (n > 0) {
    const r = (n - 1) % 26;
    out = String.fromCharCode(65 + r) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

const text = (r: unknown[] | undefined, i: number) => String(r?.[i] ?? '').trim();

/** The cells to write for a switch, or a SwitchError explaining why it can't be done. Pure, for tests. */
export function planSwitch(top: unknown[][], code: string, name: string): { range: string; value: boolean }[] {
  const [codes = [], names = [], , ticks = []] = top;
  const width = Math.max(codes.length, names.length, ticks.length);
  // Matrix and sensitivity runs work in temporary "__…" columns and put the old
  // scenario back when they finish; switching in the middle would undo the run.
  for (let c = FIRST_COL; c < width; c++) {
    if (text(names, c).startsWith('__')) throw new SwitchError('An analysis is running in the model right now. Try again in a few minutes.');
  }
  let target = -1;
  for (let c = FIRST_COL; c < width; c++) {
    if (text(codes, c).toUpperCase() === code && text(names, c).toLowerCase() === name.toLowerCase()) { target = c; break; }
  }
  if (target < 0) throw new SwitchError(`There is no "${name}" scenario for ${code} in the model.`);
  // The model calculates the FIRST ticked column (Workbooks "Active project" is
  // MATCH(TRUE, row 4)), so when that is already the target nothing is written.
  let first = -1;
  for (let c = FIRST_COL; c < width; c++) if (text(ticks, c).toUpperCase() === 'TRUE') { first = c; break; }
  if (first === target) return [];
  // Otherwise tick the target and untick every other column, as the HDFM's own save does.
  const cells: { range: string; value: boolean }[] = [];
  for (let c = FIRST_COL; c < width; c++) {
    const on = text(ticks, c).toUpperCase() === 'TRUE';
    if (c === target && !on) cells.push({ range: `'Client Input'!${colLetters(c)}4`, value: true });
    if (c !== target && on) cells.push({ range: `'Client Input'!${colLetters(c)}4`, value: false });
  }
  return cells;
}

/** Make one scenario the model's active one. Returns false when it already was. */
export async function activateScenario(code: string, name: string): Promise<boolean> {
  const top = await hdfmValuesGet("'Client Input'!1:4");
  const cells = planSwitch(top, code, name);
  if (!cells.length) return false;
  await hdfmCellsUpdateRaw(cells);
  return true;
}
