import { type NextRequest } from 'next/server';
import { requireFeature } from '@/lib/server/features';
import { loadProjectTimeEntries } from '@/lib/server/zohoProjects';
import { badInput, rowsResponse } from '@/lib/server/respond';
import { isValid } from '@/lib/validate';

// A project's logged hours by day (date, task, person, billable), for the
// Resources period picker. Same Zoho read as /hours.
export async function GET(_req: NextRequest, ctx: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await ctx.params;
  if (!isValid('project_id', projectId)) return badInput('Invalid project id.');
  const denied = await requireFeature('resources', 'timesheets');
  if (denied) return denied;
  return rowsResponse('time entries from Zoho', () => loadProjectTimeEntries(projectId));
}
