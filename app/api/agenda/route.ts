import { loadAgendaNotes } from '@/lib/server/google';
import { rowsResponse } from '@/lib/server/respond';
import { requireFeature } from '@/lib/server/features';

export async function GET() {
  const off = await requireFeature('agenda');
  if (off) return off;
  return rowsResponse('agenda notes from Google Sheets', loadAgendaNotes);
}
