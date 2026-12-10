import { type NextRequest } from 'next/server';
import { requireFeature } from '@/lib/server/features';
import { badInput, rowsResponse } from '@/lib/server/respond';
import { loadProjectPeople } from '@/lib/server/zohoTaskWrite';
import { isValid } from '@/lib/validate';

// The people on a Zoho project, for the Agenda's "change owner" picker (Dec 10, 2026). Names and emails only.
export async function GET(req: NextRequest, ctx: { params: Promise<{ projectId: string }> }) {
  const off = await requireFeature('agenda');
  if (off) return off;
  const { projectId } = await ctx.params;
  if (!isValid('project_id', projectId)) return badInput('Invalid project id.');
  return rowsResponse('the project’s people from Zoho', async () => ({ rows: await loadProjectPeople(projectId), source: 'live' as const }));
}
