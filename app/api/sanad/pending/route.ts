import { userGoogleAccess } from '@/lib/server/userGoogle';
import { NextResponse } from 'next/server';
import { requireFeature } from '@/lib/server/features';
import { readIdentity } from '@/lib/server/preview';
import { loadSanadPending } from '@/lib/server/sanadInbox';

// GET: the Sanad view — project squares and the meeting notes waiting for
// approval in Sanad's Inbox tabs, limited to meetings on the person's own
// Google Calendar (an admin preview has no calendar, so it shows none).
export async function GET() {
  // The project Agenda's Meetings tab (Dec 10, 2026) reads it too.
  const off = await requireFeature('sanad', 'agenda');
  if (off) return off;
  const who = await readIdentity().catch(() => null);
  if (who instanceof NextResponse) return who;
  if (!who) return NextResponse.json({ error: 'Could not load the Sanad view.' }, { status: 502 });
  try {
    const token = (await userGoogleAccess())?.token || null;
    const { raw: _raw, sentRaw: _sentRaw, tabSent: _tabSent, ...data } = await loadSanadPending(who.previewing ? null : token, who.previewing, { email: who.email, name: who.name });
    void _raw;
    void _sentRaw;
    void _tabSent;
    return NextResponse.json(data, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    console.error('sanad pending failed', err);
    return NextResponse.json({ error: 'Could not load the meeting notes from Sanad.' }, { status: 502 });
  }
}
