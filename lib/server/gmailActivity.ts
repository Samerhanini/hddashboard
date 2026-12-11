import { userGoogleAccess } from './userGoogle';
import { mapLimit } from './zoho';
import type { ContactEmailItem } from '../types';

// Recent emails with one contact, from the signed-in user's own Gmail
// (Dec 10, 2026, People contact cards). Same pattern as the calendar
// (lib/server/googleCalendar.ts): the token comes from the session cookie,
// so each person sees their own mailbox. Read-only: nothing is sent, labelled
// or changed. No Gmail token yet — signed in before the gmail.readonly scope
// was added — answers 'unavailable' and the card says to sign in again once.

const GMAIL_API = 'https://gmail.googleapis.com/gmail/v1';

interface GmailMessageRef {
  id?: string;
}

interface GmailMessage {
  snippet?: string;
  payload?: { headers?: { name?: string; value?: string }[] };
}

function header(m: GmailMessage, name: string): string {
  const h = (m.payload?.headers || []).find((x) => (x.name || '').toLowerCase() === name.toLowerCase());
  return String(h?.value || '');
}

/** Latest 5 emails where `email` is the sender or a recipient, most recent first. */
export async function loadContactEmails(email: string): Promise<{ emails: ContactEmailItem[]; source: 'live' | 'unavailable' }> {
  const unavailable = { emails: [], source: 'unavailable' as const };
  try {
    const token = (await userGoogleAccess())?.token;
    if (!token) return unavailable;
    const headers = { Authorization: `Bearer ${token}` };
    const q = new URLSearchParams({
      q: `{from:${email} to:${email}}`,
      maxResults: '5',
    });
    const listRes = await fetch(`${GMAIL_API}/users/me/messages?${q.toString()}`, { headers });
    if (!listRes.ok) return unavailable;
    const list = (await listRes.json().catch(() => ({}))) as { messages?: GmailMessageRef[] };
    const refs = (list.messages || []).filter((m) => m.id).slice(0, 5);
    const rows = await mapLimit(refs, 5, async (m) => {
      const res = await fetch(
        `${GMAIL_API}/users/me/messages/${encodeURIComponent(m.id as string)}?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date`,
        { headers },
      );
      if (!res.ok) return null;
      const body = (await res.json().catch(() => ({}))) as GmailMessage;
      return {
        from: header(body, 'From'),
        subject: header(body, 'Subject') || '(no subject)',
        date: header(body, 'Date'),
        snippet: String(body.snippet || ''),
      } as ContactEmailItem;
    });
    return { emails: rows.filter((r): r is ContactEmailItem => r !== null), source: 'live' as const };
  } catch {
    return unavailable;
  }
}
