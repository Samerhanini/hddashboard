import { cached, bust } from './cache';
import { mapLimit, portalId, projectsRestBase, zohoGet, zohoPostForm, zohoReady } from './zoho';
import type { ApiRows } from '../types';

// Zoho Projects forums on the Agenda (Dec 10, 2026, Mohammad: "some of our departments
// write weekly updates on projects in forums ... mapped 2 ways"). Reads a project's forum
// posts with their replies, and posts a new update or a reply from the dashboard. He
// allowed these two forum writes (Dec 10); nothing else is written to Zoho here.
// Zoho REST v2 forums API: /restapi/portal/{portal}/projects/{project}/forums/ (+ /comments/,
// /categories/). Needs the ZohoProjects.forums.READ (and .CREATE to post) scopes on the
// refresh token.

/**
 * Posting and replying from the dashboard are off until ZOHO_FORUM_WRITES=on (Dec 10, 2026, Mohammad:
 * "make it read only for now, i think we need samer to adjust that"). Off = the Agenda only shows posts.
 */
export const forumWritesOn = () => /^(on|true|1|yes)$/i.test(String(process.env.ZOHO_FORUM_WRITES || '').trim());

export interface ForumReply { id: string; text: string; by: string; at: string }
export interface ForumPost { id: string; title: string; text: string; by: string; at: string; replies: ForumReply[]; replyCount: number; link?: string }

/** Thrown when Zoho says the dashboard's Zoho login lacks forum permission. */
export class ForumScopeError extends Error {
  status = 409;
  constructor() { super('The dashboard’s Zoho login doesn’t have permission for project forums yet.'); }
}

const RECENT_POSTS = 5;
const isScope = (err: unknown) => /OAUTHSCOPE|scope|6401|\b401\b|refused the request/i.test(String((err as Error)?.message || err));

/** Zoho forum text can be HTML: keep line breaks, drop tags, decode the common entities. */
export function plainText(html: string): string {
  return String(html || '')
    .replace(/<\s*br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h\d)>/gi, '\n')
    .replace(/<li[^>]*>/gi, '• ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** Plain text typed on the dashboard, as Zoho forum HTML. */
const toHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\r?\n/g, '<br>');

const iso = (long: unknown, fallback: unknown) => {
  const n = Number(long);
  if (Number.isFinite(n) && n > 0) return new Date(n).toISOString();
  const t = Date.parse(String(fallback || ''));
  return Number.isFinite(t) ? new Date(t).toISOString() : '';
};

type Raw = Record<string, unknown>;
const str = (v: unknown) => (v == null ? '' : String(v));

function parseReply(c: Raw): ForumReply {
  return { id: str(c.id), text: plainText(str(c.content)), by: str(c.posted_person), at: iso(c.post_date_long, c.post_date_format || c.post_date) };
}

function parsePost(f: Raw): ForumPost {
  const link = f.link as { self?: { url?: string }; web?: { url?: string } } | undefined;
  return {
    id: str(f.id), title: str(f.name), text: plainText(str(f.content)), by: str(f.posted_person),
    at: iso(f.post_date_long, f.post_date_format || f.post_date),
    replies: [], replyCount: Number(f.comment_count) || 0,
    link: link?.web?.url || undefined,
  };
}

const base = (projectId: string) => `${projectsRestBase()}/projects/${projectId}`;

const SAMPLE: ForumPost[] = [
  {
    id: 's1', title: 'Weekly update', by: 'Lubna Yasin', at: new Date(Date.now() - 2 * 864e5).toISOString(), replyCount: 1,
    text: 'Permit set resubmitted to the city on Monday.\nStructural comments closed; MEP comments due Friday.\nNext: GC pricing walk-through Thursday 10 AM.',
    replies: [{ id: 's1r1', text: 'Thanks. Please add the MEP response date to the schedule.', by: 'Samer Hanini', at: new Date(Date.now() - 864e5).toISOString() }],
  },
  { id: 's2', title: 'Weekly update', by: 'Lubna Yasin', at: new Date(Date.now() - 9 * 864e5).toISOString(), replyCount: 0, text: 'Zoning hearing moved to next month. Survey received.', replies: [] },
];

/** The project's newest forum posts (up to 5), newest first, each with its replies. */
export async function loadProjectForums(projectId: string): Promise<ApiRows<ForumPost>> {
  if (!zohoReady()) return { rows: SAMPLE, source: 'sample' };
  return cached(`zoho:${portalId()}:forums:${projectId}`, async () => {
    let ans: { forums?: Raw[] };
    try {
      ans = await zohoGet<{ forums?: Raw[] }>(`${base(projectId)}/forums/`, { index: 1, range: 20 });
    } catch (err) {
      if (isScope(err)) throw new ForumScopeError();
      throw err;
    }
    const posts = (ans.forums || []).map(parsePost).sort((a, b) => (b.at > a.at ? 1 : -1)).slice(0, RECENT_POSTS);
    await mapLimit(posts, 3, async (p) => {
      if (!p.replyCount) return;
      const c = await zohoGet<{ comments?: Raw[] }>(`${base(projectId)}/forums/${p.id}/comments/`, { index: 1, range: 50 }).catch(() => ({ comments: [] }));
      p.replies = (c.comments || []).map(parseReply).sort((a, b) => (a.at > b.at ? 1 : -1));
    });
    return { rows: posts, source: 'live' as const };
  }, 5 * 60_000);
}

/** The forum category new updates go into: one whose name says "update", else the first, else a new "Weekly updates". */
async function categoryFor(projectId: string): Promise<string> {
  const ans = await zohoGet<{ categories?: Raw[] }>(`${base(projectId)}/categories/`);
  const cats = (ans.categories || []).map((c) => ({ id: str(c.id), name: str(c.name) })).filter((c) => c.id);
  const hit = cats.find((c) => /update|weekly/i.test(c.name)) || cats[0];
  if (hit) return hit.id;
  const made = await zohoPostForm<{ categories?: Raw[] }>(`${base(projectId)}/categories/`, { name: 'Weekly updates' });
  const id = str(made.categories?.[0]?.id);
  if (!id) throw new Error('Zoho didn’t create the forum category.');
  return id;
}

const signed = (text: string, byName: string) => `${toHtml(text.trim())}<br><br>— ${toHtml(byName)} (from Hanini Hub)`;

/** Post a new forum update on a project. */
export async function postForumUpdate(projectId: string, title: string, text: string, byName: string): Promise<void> {
  if (!zohoReady()) throw Object.assign(new Error('Zoho isn’t connected, so nothing was posted.'), { status: 503 });
  try {
    const category_id = await categoryFor(projectId);
    await zohoPostForm(`${base(projectId)}/forums/`, { name: title.trim(), content: signed(text, byName), category_id });
  } catch (err) {
    if (isScope(err)) throw new ForumScopeError();
    throw err;
  } finally {
    bust(`zoho:${portalId()}:forums:${projectId}`);
  }
}

/** Reply to a forum post. */
export async function replyToForum(projectId: string, forumId: string, text: string, byName: string): Promise<void> {
  if (!zohoReady()) throw Object.assign(new Error('Zoho isn’t connected, so nothing was posted.'), { status: 503 });
  try {
    await zohoPostForm(`${base(projectId)}/forums/${forumId}/comments/`, { content: signed(text, byName) });
  } catch (err) {
    if (isScope(err)) throw new ForumScopeError();
    throw err;
  } finally {
    bust(`zoho:${portalId()}:forums:${projectId}`);
  }
}
