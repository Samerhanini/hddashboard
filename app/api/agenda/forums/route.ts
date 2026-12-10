import { NextResponse, type NextRequest } from 'next/server';
import { auth } from '@/auth';
import { canEditForEmail } from '@/lib/server/access';
import { requireFeature } from '@/lib/server/features';
import { badInput } from '@/lib/server/respond';
import { requireSession } from '@/lib/server/session';
import { ForumScopeError, forumWritesOn, loadProjectForums, postForumUpdate, replyToForum } from '@/lib/server/zohoForums';

// Agenda: a project's Zoho forum updates (Dec 10, 2026, Mohammad).
// GET ?project=<Zoho project id> -> the newest posts with their replies.
// POST { project, text, title? } posts a new update; { project, text, replyTo } replies to a post.
// Posting needs edit rights (Manager and up) and ZOHO_FORUM_WRITES=on (off for now: read only, Mohammad Dec 10).
// Only these two forum writes go to Zoho. Without forum permission on the Zoho login the GET answers an empty list.

const ID = /^\d{5,25}$/;
const NO_SCOPE = 'The dashboard’s Zoho login doesn’t have permission for project forums yet. An admin needs to renew it with forum access.';

export async function GET(req: NextRequest) {
  const denied = await requireSession();
  if (denied) return denied;
  const off = await requireFeature('agenda');
  if (off) return off;
  const project = req.nextUrl.searchParams.get('project') || '';
  if (!ID.test(project) && project !== 'sample' && !/^[\w-]{1,40}$/.test(project)) return badInput('Pick a project first.');
  try {
    return NextResponse.json({ ...(await loadProjectForums(project)), canPost: forumWritesOn() }, { headers: { 'Cache-Control': 'private, max-age=60' } });
  } catch (err) {
    // No forum permission on the Zoho login yet: show nothing on the Agenda rather than an error.
    if (err instanceof ForumScopeError) return NextResponse.json({ rows: [], source: 'live', canPost: false, noPermission: true }, { headers: { 'Cache-Control': 'private, max-age=300' } });
    console.error('forum read failed', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'failed', message: 'Zoho didn’t answer, so the forum updates couldn’t load. Try again.' }, { status: 502 });
  }
}

export async function POST(req: NextRequest) {
  const denied = await requireSession();
  if (denied) return denied;
  const off = await requireFeature('agenda');
  if (off) return off;
  if (!forumWritesOn()) {
    return NextResponse.json({ error: 'off', message: 'Posting to Zoho forums from the dashboard is turned off for now.' }, { status: 403 });
  }
  const session = await auth();
  const email = session?.user?.email || '';
  const name = session?.user?.name || email.split('@')[0];
  if (!(await canEditForEmail(email))) {
    return NextResponse.json({ error: 'forbidden', message: 'Your access level is read-only, so you can’t post.' }, { status: 403 });
  }
  const b = (await req.json().catch(() => null)) as { project?: unknown; text?: unknown; title?: unknown; replyTo?: unknown } | null;
  const project = typeof b?.project === 'string' ? b.project : '';
  const text = typeof b?.text === 'string' ? b.text.trim() : '';
  const title = typeof b?.title === 'string' ? b.title.trim() : '';
  const replyTo = typeof b?.replyTo === 'string' ? b.replyTo : '';
  if (!ID.test(project) || !text || text.length > 10000 || title.length > 200 || (replyTo && !ID.test(replyTo))) {
    return badInput('That couldn’t be posted. Write something first, then try again.');
  }
  try {
    if (replyTo) await replyToForum(project, replyTo, text, name);
    else await postForumUpdate(project, title || defaultTitle(), text, name);
    return NextResponse.json({ ok: true });
  } catch (err) {
    if (err instanceof ForumScopeError) return NextResponse.json({ error: 'no-permission', message: NO_SCOPE }, { status: 409 });
    const status = (err as { status?: number }).status || 502;
    console.error('forum post failed', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'failed', message: status === 502 ? 'Zoho didn’t answer, so nothing was posted. Try again.' : (err as Error).message }, { status });
  }
}

/** "Weekly update · Dec 10" */
function defaultTitle(): string {
  return `Weekly update · ${new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'America/New_York' })}`;
}
