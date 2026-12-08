import type { NextRequest } from 'next/server';
import { loadProjectPhases } from '@/lib/server/zohoProjects';
import { badInput, rowsResponse } from '@/lib/server/respond';
import { isValid } from '@/lib/validate';
import { guestProjectDenied } from '@/lib/server/guest';

export async function GET(_req: NextRequest, ctx: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await ctx.params;
  if (!isValid('project_id', projectId)) return badInput('Invalid project id.');
  const guestDenied = await guestProjectDenied(projectId);
  if (guestDenied) return guestDenied;
  return rowsResponse('phases from Zoho', () => loadProjectPhases(projectId));
}
