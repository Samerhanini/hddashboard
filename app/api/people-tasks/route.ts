import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { loadPeopleOptions, loadPersonTasks } from '@/lib/server/peopleTasks';
import { readIdentity } from '@/lib/server/preview';

// GET: the people Home's "Show tasks for" picker lists (the access list).
// GET ?email=: that person's open tasks, limited by the viewer's access level
// (lib/server/peopleTasks.ts): everything when the viewer outranks them,
// otherwise only shared projects and meetings.
export async function GET(req: NextRequest) {
  const who = await readIdentity().catch(() => null);
  if (who instanceof NextResponse) return who;
  if (!who) return NextResponse.json({ error: 'Could not load people.' }, { status: 502 });
  const email = (req.nextUrl.searchParams.get('email') || '').trim().toLowerCase();
  const headers = { 'Cache-Control': 'no-store' };
  try {
    if (!email) return NextResponse.json({ people: await loadPeopleOptions(who.email) }, { headers });
    const r = await loadPersonTasks(who, email);
    if (!r) return NextResponse.json({ error: 'That person isn’t on the access list.' }, { status: 404, headers });
    return NextResponse.json(r, { headers });
  } catch (err) {
    console.error('people tasks failed', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'Could not load that person’s tasks.' }, { status: 502, headers });
  }
}
