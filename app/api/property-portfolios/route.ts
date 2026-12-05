import { loadPropertyPortfolios } from '@/lib/server/propertyPortfolios';
import { rowsResponse } from '@/lib/server/respond';

export async function GET() {
  return rowsResponse('Property portfolios', loadPropertyPortfolios);
}
