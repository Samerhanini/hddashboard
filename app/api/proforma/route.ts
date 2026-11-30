import { loadProforma } from '@/lib/server/google';
import { rowsResponse } from '@/lib/server/respond';

export async function GET() {
  return rowsResponse('proforma from the HDFM master model', loadProforma);
}
