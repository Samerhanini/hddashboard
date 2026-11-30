import type { NextRequest } from 'next/server';
import { loadProjectAllTasks, loadProjectTasks } from '@/lib/server/zohoProjects';
import { badInput, rowsResponse } from '@/lib/server/respond';
import { isValid } from '@/lib/validate';

export async function GET(req: NextRequest, ctx: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await ctx.params;
  if (!isValid('project_id', projectId)) return badInput('Invalid project id.');
  const all = req.nextUrl.searchParams.get('all');
  return rowsResponse('tasks from Zoho', () => (all === '1' || all === 'true' ? loadProjectAllTasks(projectId) : loadProjectTasks(projectId)));
}
