import type { NextRequest } from 'next/server';
import { bust } from '@/lib/server/cache';
import { loadProforma } from '@/lib/server/google';
import { PROFORMA_CACHE_KEY } from '@/lib/server/proforma';
import { rowsResponse } from '@/lib/server/respond';
import { requireFeature } from '@/lib/server/features';

// ?fresh=1 (the tab's Refresh button) re-reads the model instead of the 60-second cache.
// rowsResponse checks the session before anything is loaded.
export async function GET(req: NextRequest) {
  const off = await requireFeature('proforma');
  if (off) return off;
  const fresh = req.nextUrl.searchParams.get('fresh') === '1';
  return rowsResponse('proforma from the HDFM master model', async () => {
    if (fresh) bust(PROFORMA_CACHE_KEY);
    return loadProforma();
  }, 'private, no-cache');
}
