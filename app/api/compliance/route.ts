import { loadCompliance } from '@/lib/server/compliance';
import { rowsResponse } from '@/lib/server/respond';

// GET returns every entity registration from the "HG-Hub Compliance" sheet
// (Zoho CRM's LLC Compliance pipeline, refreshed manually), for the
// Compliance master view. Read-only; EINs never leave the sheet.
export async function GET() {
  return rowsResponse('compliance', loadCompliance);
}
