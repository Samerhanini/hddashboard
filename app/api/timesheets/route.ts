import { NextResponse, type NextRequest } from 'next/server';
import { requireFeature } from '@/lib/server/features';
import { readIdentity } from '@/lib/server/preview';
import { loadTimesheet } from '@/lib/server/timesheets';

// GET ?from=YYYY-MM-DD&to=YYYY-MM-DD: logged hours by day across the projects
// the viewer may see (lib/server/timesheets.ts decides the scope).
const YMD = /^\d{4}-\d{2}-\d{2}$/;

export async function GET(req: NextRequest) {
  const denied = await requireFeature('timesheets');
  if (denied) return denied;
  const who = await readIdentity().catch(() => null);
  if (who instanceof NextResponse) return who;
  if (!who) return NextResponse.json({ error: 'Could not load timesheets.' }, { status: 502 });
  const from = req.nextUrl.searchParams.get('from') || '';
  const to = req.nextUrl.searchParams.get('to') || '';
  if (!YMD.test(from) || !YMD.test(to) || from > to) return NextResponse.json({ error: 'Pick a valid date range.' }, { status: 400 });
  if (Date.parse(to) - Date.parse(from) > 400 * 864e5) return NextResponse.json({ error: 'Pick a range of a year or less.' }, { status: 400 });
  try {
    return NextResponse.json(await loadTimesheet(who, from, to), { headers: { 'Cache-Control': 'private, max-age=300' } });
  } catch (err) {
    console.error('timesheets failed', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'Could not load timesheets from Zoho.' }, { status: 502 });
  }
}
