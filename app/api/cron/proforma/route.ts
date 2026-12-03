import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { bust } from '@/lib/server/cache';
import { loadProforma } from '@/lib/server/google';
import { PROFORMA_CACHE_KEY } from '@/lib/server/proforma';
import { cronAuthorized } from '@/lib/server/session';

// Vercel Cron (vercel.json) calls this every few minutes, so the HDFM's active scenario is
// saved to the Proforma Snapshots tab even when nobody has the dashboard open. It reads the
// model fresh and lets loadProforma save the snapshot; it never writes to the model.
// Vercel sends "Authorization: Bearer $CRON_SECRET"; without that secret set, nothing gets in.
export async function GET(req: NextRequest) {
  if (!cronAuthorized(req)) return NextResponse.json({ error: 'Not allowed.' }, { status: 401 });
  try {
    bust(PROFORMA_CACHE_KEY);
    const pf = await loadProforma();
    const meta = pf.proforma;
    return NextResponse.json(
      { ok: true, source: pf.source, code: meta?.code ?? '', scenario: meta?.scenarioName ?? '', asOf: pf.asOf },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (err) {
    console.error('proforma cron failed', err);
    return NextResponse.json({ error: 'Could not read the HDFM model.' }, { status: 502 });
  }
}
