import type { NextRequest } from 'next/server';
import { isQbCompanyKey } from '@/lib/qbCompanies';
import { loadQbSales } from '@/lib/server/finance';
import { badInput, rowsResponse } from '@/lib/server/respond';
import { requireFeature } from '@/lib/server/features';

// ?company=UC | BS | HD | HG (default UC). Read only.
export async function GET(req: NextRequest) {
  const off = await requireFeature('finance');
  if (off) return off;
  const co = req.nextUrl.searchParams.get('company') || 'UC';
  if (!isQbCompanyKey(co)) return badInput('Unknown company.');
  return rowsResponse('QuickBooks sales by customer', () => loadQbSales(co));
}
