import { NextResponse, type NextRequest } from 'next/server';
import { auth } from '@/auth';
import { canManageAccessRole, loadAccessRules, roleFor } from '@/lib/server/access';
import { loadAgendaSettings, saveAgendaSettings } from '@/lib/server/agendaSettings';
import { logActivity } from '@/lib/server/activityLog';
import { badInput, rowsResponse } from '@/lib/server/respond';
import { requireSession } from '@/lib/server/session';
import { TIER1_CODES } from '@/lib/departments';
import { formatLinks, formatTopics, listKey, parseAgendaMap, type AgendaSettingsRow } from '@/lib/agendaSettings';

// Settings → Agenda: each department's topics and which Zoho task list goes
// under which topic (Roles Matrix "Agenda Topic Map" tab). Everyone signed in can read them (the board needs
// them); only Super Admins and Admins can change them. Also the per-department
// "weekly forum updates" switch ({ dept, forum: true | false }).

export async function GET() {
  return rowsResponse('agenda settings from Google Sheets', loadAgendaSettings, 'private, max-age=60');
}

const name = (v: unknown, max: number): v is string =>
  typeof v === 'string' && v.trim().length > 0 && v.length <= max && !/[\u0000-\u001f\u007f→]/.test(v);
const quote = (xs: string[]) => xs.map((x) => `“${x}”`).join(', ').replace(/, ([^,]*)$/, ' and $1');

export async function POST(req: NextRequest) {
  const denied = await requireSession();
  if (denied) return denied;
  const session = await auth();
  const email = (session?.user?.email || '').toLowerCase();
  let b: Record<string, unknown> | null = null;
  try { const j = await req.json(); b = j && typeof j === 'object' ? j : null; } catch { b = null; }
  const dept = b && typeof b.dept === 'string' ? b.dept.trim().toUpperCase() : '';
  // The forum switch saves on its own: { dept, forum: true | false }.
  if (b && typeof b.forum === 'boolean' && (TIER1_CODES as string[]).includes(dept)) {
    try {
      const { rows } = await loadAccessRules();
      if (!canManageAccessRole(roleFor(email, rows))) {
        return NextResponse.json({ error: 'forbidden', message: 'Only Super Admins and Admins can change agenda settings.' }, { status: 403 });
      }
      await saveAgendaSettings({ dept, forum: b.forum ? 'On' : '', by: email });
      await logActivity(email, 'Agenda', [{ target: dept, change: `${b.forum ? 'turned on' : 'turned off'} weekly forum updates on ${dept} agendas` }]);
      return NextResponse.json({ ok: true });
    } catch (err) {
      console.error('agenda forum switch save failed', err);
      return NextResponse.json({ error: 'failed', message: 'Google Sheets didn’t answer, so the change wasn’t saved. Try again.' }, { status: 502 });
    }
  }
  const topics = b && Array.isArray(b.topics) ? b.topics : null;
  const links = b && Array.isArray(b.links) ? b.links : null;
  if (!b || !(TIER1_CODES as string[]).includes(dept) || !topics || !links || topics.length > 40 || links.length > 500
    || !topics.every((t) => name(t, 80))
    || !links.every((l) => Array.isArray(l) && l.length === 2 && name(l[0], 200) && name(l[1], 80)
      && (topics as string[]).some((t) => listKey(t) === listKey(l[1] as string)))) {
    return badInput('Those topics couldn’t be saved. Check that every topic has a name.');
  }
  try {
    const { rows } = await loadAccessRules();
    if (!canManageAccessRole(roleFor(email, rows))) {
      return NextResponse.json({ error: 'forbidden', message: 'Only Super Admins and Admins can change the agenda topics.' }, { status: 403 });
    }
    const next = parseAgendaMap({ dept, topics: formatTopics((topics as string[]).map((t) => t.trim())), links: formatLinks((links as [string, string][]).map(([l, t]) => [l.trim(), t.trim()])) });
    const old = parseAgendaMap((await loadAgendaSettings().catch(() => ({ rows: [] as AgendaSettingsRow[] }))).rows.find((r) => r.dept === dept));
    await saveAgendaSettings({ dept, topics: formatTopics(next.topics), links: formatLinks(next.links), by: email });
    // Plain sentences for the Activity log.
    const has = (xs: string[], x: string) => xs.some((y) => listKey(y) === listKey(x));
    const entries: string[] = [];
    const added = next.topics.filter((t) => !has(old.topics, t));
    const gone = old.topics.filter((t) => !has(next.topics, t));
    if (added.length) entries.push(`added the topic${added.length > 1 ? 's' : ''} ${quote(added)} to ${dept} agendas`);
    if (gone.length) entries.push(`removed the topic${gone.length > 1 ? 's' : ''} ${quote(gone)} from ${dept} agendas`);
    const topicOf = (m: typeof next, l: string) => m.links.find(([x]) => listKey(x) === listKey(l))?.[1] || '';
    const byTopic = new Map<string, string[]>();
    const cut: string[] = [];
    for (const [l, t] of next.links) if (listKey(topicOf(old, l)) !== listKey(t)) byTopic.set(t, [...(byTopic.get(t) || []), l]);
    for (const [l] of old.links) if (!topicOf(next, l) && !has(gone, topicOf(old, l))) cut.push(l);
    for (const [t, ls] of byTopic) entries.push(`put the ${quote(ls)} task list${ls.length > 1 ? 's' : ''} under “${t}” on ${dept} agendas`);
    if (cut.length) entries.push(`stopped showing the ${quote(cut)} task list${cut.length > 1 ? 's' : ''} on ${dept} agendas`);
    if (!added.length && !gone.length && !byTopic.size && !cut.length && next.topics.join('\n') !== old.topics.join('\n')) entries.push(`changed the order of the topics on ${dept} agendas`);
    await logActivity(email, 'Agenda', entries.map((change) => ({ target: dept, change })));
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('agenda-settings save failed', err);
    return NextResponse.json({ error: 'failed', message: 'Google Sheets didn’t answer, so the change wasn’t saved. Try again.' }, { status: 502 });
  }
}
