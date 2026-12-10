import { NextResponse, type NextRequest } from 'next/server';
import { auth } from '@/auth';
import { canManageAccessRole, loadAccessRules, roleFor } from '@/lib/server/access';
import { loadAgendaSettings, saveAgendaSettings } from '@/lib/server/agendaSettings';
import { logActivity } from '@/lib/server/activityLog';
import { badInput, rowsResponse } from '@/lib/server/respond';
import { requireSession } from '@/lib/server/session';
import { TIER1_CODES } from '@/lib/departments';

// Settings → Agenda: per-department Agenda board settings (Roles Matrix
// "Agenda Settings" tab). Everyone signed in can read them (the board needs
// them); only Super Admins and Admins can change them.

export async function GET() {
  return rowsResponse('agenda settings from Google Sheets', loadAgendaSettings, 'private, max-age=60');
}

const str = (v: unknown, max: number): v is string => typeof v === 'string' && v.length <= max;

export async function POST(req: NextRequest) {
  const denied = await requireSession();
  if (denied) return denied;
  const session = await auth();
  const email = (session?.user?.email || '').toLowerCase();
  let b: Record<string, unknown> | null = null;
  try { const j = await req.json(); b = j && typeof j === 'object' ? j : null; } catch { b = null; }
  const dept = b && typeof b.dept === 'string' ? b.dept.trim().toUpperCase() : '';
  if (!b || !(dept === 'ALL' || (TIER1_CODES as string[]).includes(dept))
    || !str(b.days, 3) || !/^\d*$/.test(b.days.trim()) || !str(b.per_card, 3) || !/^\d*$/.test(b.per_card.trim())
    || !(b.starred_only === '' || b.starred_only === 'yes' || b.starred_only === 'no')
    || !str(b.hide, 1000) || !str(b.first, 1000)) return badInput('Invalid agenda settings.');
  try {
    const { rows } = await loadAccessRules();
    if (!canManageAccessRole(roleFor(email, rows))) {
      return NextResponse.json({ error: 'forbidden', message: 'Only Super Admins and Admins can change agenda settings.' }, { status: 403 });
    }
    const next = {
      dept, days: (b.days as string).trim(), per_card: (b.per_card as string).trim(), starred_only: b.starred_only as string,
      hide: (b.hide as string).trim(), first: (b.first as string).trim(), by: email,
    };
    const old = (await loadAgendaSettings().catch(() => ({ rows: [] }))).rows.find((r) => r.dept === dept);
    await saveAgendaSettings(next);
    // Plain sentences for the Activity log.
    const where = dept === 'ALL' ? 'all agendas' : `${dept} agendas`;
    const was = (k: keyof typeof next) => (old ? String(old[k] || '') : '');
    const entries: string[] = [];
    if (was('days') !== next.days) entries.push(next.days ? `set ${where} to look ${next.days} days ahead` : `set ${where} back to the usual look-ahead`);
    if (was('per_card') !== next.per_card) entries.push(next.per_card ? `set ${where} to show ${next.per_card} unstarred task${next.per_card === "1" ? "" : "s"} on each card` : `set ${where} back to showing only starred tasks on each card`);
    if (was('starred_only') !== next.starred_only) entries.push(next.starred_only === 'yes' ? `made ${where} open on Starred only` : next.starred_only === 'no' ? `made ${where} open showing every task` : `set ${where} back to the usual Starred only`);
    if (was('hide') !== next.hide) entries.push(next.hide ? `hid “${next.hide}” task lists on ${where}` : `stopped hiding task lists on ${where}`);
    if (was('first') !== next.first) entries.push(next.first ? `put “${next.first}” task lists first on ${where}` : `put ${where} back in Zoho’s order`);
    await logActivity(email, 'Agenda', entries.map((change) => ({ target: dept === 'ALL' ? 'All departments' : dept, change })));
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('agenda-settings save failed', err);
    return NextResponse.json({ error: 'failed', message: 'Google Sheets didn’t answer, so the change wasn’t saved. Try again.' }, { status: 502 });
  }
}
