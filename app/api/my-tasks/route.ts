import { auth } from '@/auth';
import { loadMyTasks } from '@/lib/server/myTasks';
import { rowsResponse } from '@/lib/server/respond';

// GET returns the signed-in user's open Zoho tasks across every project they
// can see, soonest due first. Never cached in the browser; the loader caches
// server-side for 5 minutes.
export async function GET() {
  const session = await auth();
  const email = session?.user?.email || '';
  const name = session?.user?.name || '';
  return rowsResponse('your tasks', () => loadMyTasks(email, name), 'no-store');
}
