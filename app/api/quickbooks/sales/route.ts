import { loadQbSales } from '@/lib/server/finance';
import { rowsResponse } from '@/lib/server/respond';
import { requireFeature } from '@/lib/server/features';

export async function GET() {
  const off = await requireFeature('finance');
  if (off) return off;
  return rowsResponse('QuickBooks sales by customer', loadQbSales);
}
