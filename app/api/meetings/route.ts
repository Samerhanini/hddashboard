import type { NextRequest } from 'next/server';
import { loadMeetings } from '@/lib/server/google';
import { badInput, rowsResponse } from '@/lib/server/respond';
import { isValid } from '@/lib/validate';
import { requireFeature } from '@/lib/server/features';

export async function GET(req: NextRequest) {
  const off = await requireFeature('agenda', 'meetings');
  if (off) return off;
  const bldg = req.nextUrl.searchParams.get('bldg');
  if (!isValid('bldg', bldg)) return badInput('Invalid building key.');
  return rowsResponse('meeting notes from Google Drive', () => loadMeetings(bldg));
}
