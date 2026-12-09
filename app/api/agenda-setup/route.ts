import { loadAgendaSetup } from '@/lib/server/agendaSetup';
import { requireFeature } from '@/lib/server/features';
import { rowsResponse } from '@/lib/server/respond';

// The Agenda's topic cards per department, from the "Agenda Setup" tab of the
// Project Roles Matrix sheet (lib/server/agendaSetup.ts). Read-only here: the
// topics are edited on the sheet.
export async function GET() {
  const off = await requireFeature('agenda');
  if (off) return off;
  return rowsResponse('agenda setup from Google Sheets', () => loadAgendaSetup(), 'private, max-age=60');
}
