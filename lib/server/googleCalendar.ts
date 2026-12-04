import { auth } from '@/auth';
import type { ApiRows, TodayEvent } from '../types';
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
    const session = await auth();
    const token = (session as { accessToken?: string } | null)?.accessToken;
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
