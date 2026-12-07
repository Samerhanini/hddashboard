import { NextResponse, type NextRequest } from 'next/server';
import { inPullWindow, runNightlyPull } from '@/lib/server/proformaNightly';

// Vercel Cron calls this every hour from 04:00 to 09:00 UTC (vercel.json), which covers
// midnight US Eastern in both summer (04:00 UTC) and winter (05:00 UTC); the handler only
// works between midnight and 6 AM Eastern. Vercel signs each call with the CRON_SECRET
// environment variable as a bearer token. Without CRON_SECRET set, nothing runs.
export const maxDuration = 300;
export const dynamic = 'force-dynamic';

/** Leave room under maxDuration for the last save and the answer. */
const BUDGET_MS = 270_000;

function cronAuthorized(req: Request): boolean {
  const secret = (process.env.CRON_SECRET || '').trim();
  return !!secret && req.headers.get('authorization') === `Bearer ${secret}`;
}

export async function GET(req: NextRequest) {
  if (!cronAuthorized(req)) return NextResponse.json({ error: 'Not allowed.' }, { status: 401 });
  if (!inPullWindow()) return NextResponse.json({ ok: true, skipped: 'outside midnight-6 AM US Eastern' });
  try {
    const result = await runNightlyPull(BUDGET_MS);
    // More scenarios left: start the next round now rather than waiting for the next hourly entry.
    // The request only needs to be sent; the next invocation runs on its own.
    if (result.remaining > 0) {
      const ctl = new AbortController();
      setTimeout(() => ctl.abort(), 3_000);
      await fetch(new URL(req.nextUrl.pathname, req.nextUrl.origin), {
        headers: { authorization: req.headers.get('authorization') ?? '' }, signal: ctl.signal, cache: 'no-store',
      }).catch(() => undefined);
    }
    console.log('proforma nightly pull', JSON.stringify(result));
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    console.error('proforma nightly pull failed', err);
    return NextResponse.json({ error: 'The nightly pull failed. See the function logs.' }, { status: 500 });
  }
}
