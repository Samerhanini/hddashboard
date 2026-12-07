import { NextResponse, type NextRequest } from 'next/server';
import { bust } from '@/lib/server/cache';
import { sheetsReady } from '@/lib/server/googleSheets';
import { PROFORMA_CACHE_KEY } from '@/lib/server/proforma';
import { jsonBody, scenarioRef } from '@/lib/server/proformaInput';
import { activateScenario, SwitchError } from '@/lib/server/proformaSwitch';
import { badInput } from '@/lib/server/respond';
import { requireSession } from '@/lib/server/session';
import { requireFeature } from '@/lib/server/features';

// POST { code, name }: make that scenario the HDFM model's active one (ticks
// "Active in model" on Client Input, unticks the previous one). This changes the
// model for everyone using it; the tab asks for confirmation first. The answer
// comes back as soon as the tick is written; the tab then polls /api/proforma
// until the model has recalculated.
export async function POST(req: NextRequest) {
  const denied = await requireSession();
  if (denied) return denied;
  const off = await requireFeature('proforma');
  if (off) return off;
  const ref = scenarioRef(await jsonBody(req));
  if (!ref) return badInput('Invalid scenario.');
  if (!sheetsReady()) return NextResponse.json({ error: 'The dashboard isn’t connected to Google Sheets, so it can’t switch the model.' }, { status: 503 });
  try {
    const changed = await activateScenario(ref.code, ref.name);
    bust(PROFORMA_CACHE_KEY);
    return NextResponse.json({ ok: true, changed });
  } catch (err) {
    if (err instanceof SwitchError) return NextResponse.json({ error: err.message }, { status: 409 });
    const msg = err instanceof Error ? err.message : '';
    console.error('proforma scenario switch failed', err);
    if (/permission/i.test(msg)) {
      return NextResponse.json({ error: 'The dashboard can only read the HDFM model. Its Google service account needs Editor access to switch scenarios.' }, { status: 403 });
    }
    return NextResponse.json({ error: 'Google Sheets didn’t answer. Check the HDFM before trying again.' }, { status: 502 });
  }
}
