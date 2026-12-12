import type { NextRequest } from 'next/server';
import { isQbCompanyKey } from '@/lib/qbCompanies';
import { loadQbOwnerContracts } from '@/lib/server/finance';
import { badInput, rowsResponse } from '@/lib/server/respond';
import { requireFeature } from '@/lib/server/features';

// Owner contracts from QuickBooks invoices. ?company=UC | BS | HD | HG (default UC). Read only.
export async function GET(req: NextRequest) {
  const off = await requireFeature('finance');
  if (off) return off;
  const co = req.nextUrl.searchParams.get('company') || 'UC';
  if (!isQbCompanyKey(co)) return badInput('Unknown company.');
  return rowsResponse('QuickBooks owner contracts', () => loadQbOwnerContracts(co));
}
