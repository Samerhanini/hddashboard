import { loadSanadTasks } from '@/lib/server/sanad';
import { rowsResponse } from '@/lib/server/respond';
import { requireFeature } from '@/lib/server/features';

// GET: every open task from Sanad (the Google Chat task bot), read-only from
// the Hanini Group Master Sheet. The Agenda filters them to its project.
export async function GET() {
  const off = await requireFeature('agenda');
  if (off) return off;
  return rowsResponse('Sanad tasks', loadSanadTasks);
}
