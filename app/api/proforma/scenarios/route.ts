import { NextResponse, type NextRequest } from 'next/server';
import { bust } from '@/lib/server/cache';
import { sheetsReady } from '@/lib/server/googleSheets';
import { PROFORMA_CACHE_KEY } from '@/lib/server/proforma';
import { jsonBody, MODEL_CODE, SCENARIO_NAME } from '@/lib/server/proformaInput';
import { createScenario, loadScenarioForm, ScenarioError } from '@/lib/server/proformaNewScenario';
import { badInput } from '@/lib/server/respond';
import { requireSession } from '@/lib/server/session';
import { requireFeature } from '@/lib/server/features';

// The Proforma tab's New scenario form.
// GET ?code=&from=  the model's input fields, pre-filled from the scenario `from` (the suggestion).
// POST { code, values }  add the scenario (the model names it, e.g. D.6; the answer carries the name) to the HDFM's Client Input tab (the same steps as the
// HDFM's own save, done here through the Sheets API); it becomes the model's
// active scenario (that changes the model for everyone; the tab asks first).
export const maxDuration = 60;

/** Without Google credentials (local development) the form shows these sample fields. */
const SAMPLE_FORM = {
  fields: [
    { rowIndex: 6, category: 'General', label: 'Source', type: 'dropdown', min: null, max: null, options: ['Internal', 'Bank Quote'] },
    { rowIndex: 7, category: 'General', label: 'Lender', type: 'text', min: null, max: null, options: null },
    { rowIndex: 9, category: 'Incentives', label: '4% LIHTC', type: 'yesno', min: null, max: null, options: null },
    { rowIndex: 11, category: 'Incentives', label: 'FHTC', type: 'yesno', min: null, max: null, options: null },
    { rowIndex: 17, category: 'Loan Types', label: 'Construction Loan', type: 'dropdown', min: null, max: null, options: ['Bank Sr Loan', 'Freddie', 'HUD 221(d)(4)'] },
    { rowIndex: 23, category: 'Timeline', label: 'Closing Date', type: 'monthyear', min: null, max: null, options: null },
    { rowIndex: 24, category: 'Timeline', label: 'Construction Period (Mo)', type: 'number', min: 12, max: 36, options: null },
    { rowIndex: 27, category: 'Equity', label: 'Pref Equity', type: 'currency', min: null, max: null, options: null },
    { rowIndex: 29, category: 'Equity', label: 'Deferred dev fee', type: 'percentage', min: 0, max: 100, options: null },
  ],
  values: { '6': 'Internal', '7': '', '9': true, '11': true, '17': 'Freddie', '23': '2027-06', '24': '20', '27': '20000000', '29': '0' },
};

function failure(label: string, err: unknown) {
  if (err instanceof ScenarioError) return NextResponse.json({ error: err.message }, { status: 409 });
  console.error(`proforma new scenario ${label} failed`, err);
  return NextResponse.json({ error: 'The HDFM model couldn’t be reached. Try again in a moment.' }, { status: 502 });
}

export async function GET(req: NextRequest) {
  const denied = await requireSession();
  if (denied) return denied;
  const off = await requireFeature('proforma');
  if (off) return off;
  const code = (req.nextUrl.searchParams.get('code') || '').trim().toUpperCase();
  const from = (req.nextUrl.searchParams.get('from') || '').trim();
  if (!MODEL_CODE.test(code) || !SCENARIO_NAME.test(from)) return badInput('Invalid scenario.');
  if (!sheetsReady()) return NextResponse.json(SAMPLE_FORM);
  try {
    return NextResponse.json(await loadScenarioForm(code, from), { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return failure('form', err);
  }
}

export async function POST(req: NextRequest) {
  const denied = await requireSession();
  if (denied) return denied;
  const off = await requireFeature('proforma');
  if (off) return off;
  const b = await jsonBody(req);
  const code = typeof b?.code === 'string' ? b.code.trim().toUpperCase() : '';
  const values = b?.values;
  if (!MODEL_CODE.test(code) || !values || typeof values !== 'object' || Array.isArray(values)) return badInput('Invalid scenario.');
  if (Object.keys(values).length > 400) return badInput('Too many inputs.');
  try {
    const name = await createScenario(code, values as Record<string, unknown>);
    bust(PROFORMA_CACHE_KEY);
    return NextResponse.json({ ok: true, name });
  } catch (err) {
    return failure('create', err);
  }
}
