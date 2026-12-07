import { NextResponse } from 'next/server';
import { loadMyTasks } from '@/lib/server/myTasks';
import { readIdentity } from '@/lib/server/preview';
import { rowsResponse } from '@/lib/server/respond';

// GET returns the signed-in user's open Zoho tasks across every project they
// can see, soonest due first — or, during an admin's Preview as, the previewed
// person's (readIdentity checks the requester is an admin). Never cached in
// the browser; the loader caches server-side for 5 minutes.
export async function GET() {
  const who = await readIdentity().catch(() => null);
  if (who instanceof NextResponse) return who;
  if (!who) return NextResponse.json({ error: 'Could not load your tasks.' }, { status: 502 });
  return rowsResponse('your tasks', () => loadMyTasks(who.email, who.name), 'no-store');
}
