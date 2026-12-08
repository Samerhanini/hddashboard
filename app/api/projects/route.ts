import { loadProjects } from '@/lib/server/zohoProjects';
import { rowsResponse } from '@/lib/server/respond';
import { filterForGuest, guestInfo } from '@/lib/server/guest';

// Staff get every project (the browser filters by their access row). An
// invited guest gets only the projects their row opens (lib/server/guest.ts).
export async function GET() {
  return rowsResponse('projects from Zoho', async () => {
    const [data, who] = await Promise.all([loadProjects(), guestInfo()]);
    return who.guest ? { ...data, rows: filterForGuest(who, data.rows) } : data;
  });
}
