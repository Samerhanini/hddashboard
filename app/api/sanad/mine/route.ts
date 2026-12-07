import { NextResponse } from 'next/server';
import { loadMySanadTasks } from '@/lib/server/sanad';
import { readIdentity } from '@/lib/server/preview';
import { rowsResponse } from '@/lib/server/respond';

// GET: the signed-in user's open Sanad tasks (Home's task list), read-only —
// or, during an admin's Preview as, the previewed person's (same rule as /api/my-tasks).
export async function GET() {
  const who = await readIdentity().catch(() => null);
  if (who instanceof NextResponse) return who;
  if (!who) return NextResponse.json({ error: 'Could not load your Sanad tasks.' }, { status: 502 });
  return rowsResponse('your Sanad tasks', () => loadMySanadTasks(who.email, who.name), 'no-store');
}
