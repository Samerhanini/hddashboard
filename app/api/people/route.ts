import { listCrmContacts } from '@/lib/server/zohoCrm';
import { rowsResponse } from '@/lib/server/respond';

// GET returns every CRM contact in one of the four People departments
// (Development, Design, Construction, Property Management), live from Zoho.
// Personal contacts and contacts in other departments are never returned.
export async function GET() {
  return rowsResponse('people', listCrmContacts, 'no-store');
}
