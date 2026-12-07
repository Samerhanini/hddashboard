import { auth } from '@/auth';
import { loadMySanadTasks } from '@/lib/server/sanad';
import { rowsResponse } from '@/lib/server/respond';

// GET: the signed-in user's open Sanad tasks (Home's task list). Read-only.
export async function GET() {
  const session = await auth();
  const email = session?.user?.email || '';
  const name = session?.user?.name || '';
  return rowsResponse('your Sanad tasks', () => loadMySanadTasks(email, name), 'no-store');
}
