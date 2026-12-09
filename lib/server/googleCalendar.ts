import { userGoogleAccess } from './userGoogle';
import type { ApiRows, MyMeetingEvent, TodayEvent } from '../types';
import { mapLimit } from './zoho';

// The welcome screen's "today's schedule": events on every calendar the
// signed-in user can see, today in America/New_York, de-duplicated (the same
// event often appears on several shared calendars). Reads with the user's own
// Google sign-in token (auth.ts requests the calendar.readonly scope), so each
// person sees their own day. No token yet — signed in before the scope was
// added — answers 'unavailable' and the screen says to sign in again once.

const CAL_API = 'https://www.googleapis.com/calendar/v3';
const TZ = 'America/New_York';

/** UTC offset of America/New_York at the given date, as ±HH:MM. The Calendar
 * API rejects timeMin/timeMax without an offset (400 Bad Request), which left
 * the welcome screen's schedule empty. */
function nyOffset(at: Date): string {
  const name =
    new Intl.DateTimeFormat('en-US', { timeZone: TZ, timeZoneName: 'shortOffset' })
      .formatToParts(at)
      .find((p) => p.type === 'timeZoneName')?.value || 'GMT';
  const m = name.match(/GMT([+-])(\d{1,2})(?::(\d{2}))?/);
  if (!m) return '-05:00';
  return `${m[1]}${m[2].padStart(2, '0')}:${m[3] || '00'}`;
}

/** Today as [midnight, next midnight) in the account timezone, for timeMin/timeMax. */
function todayRange(): { min: string; max: string } {
  const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
  const parts = fmt.formatToParts(new Date());
  const get = (t: string): string => parts.find((p) => p.type === t)?.value || '';
  const y = Number(get('year'));
  const m = Number(get('month'));
  const d = Number(get('day'));
  const pad = (n: number): string => String(n).padStart(2, '0');
  const next = new Date(Date.UTC(y, m - 1, d + 1));
  // Noon UTC sits safely inside each New York date for the offset lookup.
  return {
    min: `${y}-${pad(m)}-${pad(d)}T00:00:00${nyOffset(new Date(Date.UTC(y, m - 1, d, 12)))}`,
    max: `${next.getUTCFullYear()}-${pad(next.getUTCMonth() + 1)}-${pad(next.getUTCDate())}T00:00:00${nyOffset(
      new Date(Date.UTC(y, m - 1, d + 1, 12)),
    )}`,
  };
}

interface CalEvent {
  id?: string;
  summary?: string;
  start?: { dateTime?: string; date?: string };
  end?: { dateTime?: string; date?: string };
  location?: string;
}

export async function loadTodaySchedule(): Promise<ApiRows<TodayEvent>> {
  const unavailable: ApiRows<TodayEvent> = { rows: [], source: 'unavailable' as const };
  try {
    const token = (await userGoogleAccess())?.token;
    if (!token) return unavailable;
    const headers = { Authorization: `Bearer ${token}` };
    const { min, max } = todayRange();
    const listRes = await fetch(`${CAL_API}/users/me/calendarList?maxResults=100`, { headers });
    if (!listRes.ok) return unavailable;
    const list = (await listRes.json().catch(() => ({}))) as { items?: { id?: string; summary?: string }[] };
    const cals = (list.items || []).filter((c) => c.id);
    const per = await mapLimit(cals, 6, async (c) => {
      const q = new URLSearchParams({
        timeMin: min,
        timeMax: max,
        timeZone: TZ,
        singleEvents: 'true',
        orderBy: 'startTime',
        maxResults: '50',
      });
      const res = await fetch(
        `${CAL_API}/calendars/${encodeURIComponent(c.id as string)}/events?${q.toString()}`,
        { headers },
      );
      if (!res.ok) return [] as TodayEvent[];
      const body = (await res.json().catch(() => ({}))) as { items?: CalEvent[] };
      return (body.items || []).map((e): TodayEvent => {
        const allDay = typeof e.start?.date === 'string';
        return {
          id: String(e.id || `${c.id}:${e.summary}:${e.start?.dateTime || e.start?.date || ''}`),
          summary: String(e.summary || '(no title)'),
          start: String(e.start?.dateTime || e.start?.date || ''),
          end: String(e.end?.dateTime || e.end?.date || ''),
          allDay,
          location: String(e.location || ''),
          calendar: String(c.summary || ''),
        };
      });
    });
    // De-duplicate the same event seen on several calendars; all-day first, then by start.
    const seen = new Set<string>();
    const rows = per
      .flat()
      .filter((e) => {
        if (!e.start) return false;
        const key = `${e.summary}|${e.start}|${e.end}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .sort((a, b) => Number(b.allDay) - Number(a.allDay) || a.start.localeCompare(b.start));
    return { rows, source: 'live' as const };
  } catch {
    return unavailable;
  }
}

interface CalAttendee { email?: string; displayName?: string; self?: boolean; organizer?: boolean; resource?: boolean; responseStatus?: string }
interface CalMeeting extends CalEvent {
  status?: string;
  eventType?: string;
  htmlLink?: string;
  hangoutLink?: string;
  conferenceData?: { entryPoints?: { entryPointType?: string; uri?: string }[] };
  attendees?: CalAttendee[];
  organizer?: { email?: string; displayName?: string; self?: boolean };
}

/**
 * The Tier 3 Meetings page (Dec 9, 2026): meetings on the signed-in person's own
 * (primary) calendar for `days` days from `from` (YYYY-MM-DD, New York days).
 * A meeting is an event with other people invited or a video link; declined,
 * cancelled, working-location, out-of-office and focus-time entries are left out.
 * Read with the person's own Google token, like today's schedule.
 */
export async function loadMyMeetings(from: string, days: number): Promise<ApiRows<MyMeetingEvent>> {
  const unavailable: ApiRows<MyMeetingEvent> = { rows: [], source: 'unavailable' as const };
  const token = (await userGoogleAccess())?.token;
  if (!token) return unavailable;
  const [y, m, d] = from.split('-').map(Number);
  const pad = (n: number): string => String(n).padStart(2, '0');
  const at = (dd: Date) => `${dd.getUTCFullYear()}-${pad(dd.getUTCMonth() + 1)}-${pad(dd.getUTCDate())}T00:00:00${nyOffset(new Date(Date.UTC(dd.getUTCFullYear(), dd.getUTCMonth(), dd.getUTCDate(), 12)))}`;
  const min = at(new Date(Date.UTC(y, m - 1, d)));
  const max = at(new Date(Date.UTC(y, m - 1, d + days)));
  const rows: MyMeetingEvent[] = [];
  let pageToken = '';
  for (let page = 0; page < 5; page++) {
    const q = new URLSearchParams({ timeMin: min, timeMax: max, timeZone: TZ, singleEvents: 'true', orderBy: 'startTime', maxResults: '250' });
    if (pageToken) q.set('pageToken', pageToken);
    const res = await fetch(`${CAL_API}/calendars/primary/events?${q.toString()}`, { headers: { Authorization: `Bearer ${token}` } });
    if (res.status === 401 || res.status === 403) return unavailable;
    if (!res.ok) throw new Error(`Calendar answered ${res.status}`);
    const body = (await res.json().catch(() => ({}))) as { items?: CalMeeting[]; nextPageToken?: string };
    for (const e of body.items || []) {
      if (e.status === 'cancelled') continue;
      if (e.eventType && e.eventType !== 'default' && e.eventType !== 'fromGmail') continue;
      const people = (e.attendees || []).filter((a) => !a.resource);
      const me = people.find((a) => a.self);
      if (me && me.responseStatus === 'declined') continue;
      const video = e.hangoutLink || (e.conferenceData?.entryPoints || []).find((p) => p.entryPointType === 'video')?.uri || '';
      if (people.length < 2 && !video) continue;
      const start = String(e.start?.dateTime || e.start?.date || '');
      if (!start) continue;
      const org = e.organizer || {};
      rows.push({
        id: String(e.id || `${e.summary}:${start}`),
        summary: String(e.summary || '(no title)'),
        start,
        end: String(e.end?.dateTime || e.end?.date || ''),
        allDay: typeof e.start?.date === 'string',
        location: String(e.location || ''),
        meetUrl: /^https:\/\//.test(video) ? video : '',
        htmlLink: /^https:\/\/(www\.)?google\.com\/calendar\//.test(e.htmlLink || '') ? String(e.htmlLink) : '',
        attendees: Math.max(people.length, 1),
        organizer: org.self ? 'You' : String(org.displayName || (org.email || '').split('@')[0] || ''),
        response: org.self ? '' : String(me?.responseStatus || ''),
      });
    }
    pageToken = body.nextPageToken || '';
    if (!pageToken) break;
  }
  return { rows, source: 'live' as const };
}
