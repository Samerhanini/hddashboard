import { CALENDAR_EVENTS_SCOPE } from '@/auth';
import { hasScope, userGoogleAccess } from './userGoogle';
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
  description?: string;
  iCalUID?: string;
  recurringEventId?: string;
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
 * Mirrors Google Calendar (Dec 9, 2026, Aldeeri): every event shows, declined
 * ones included (the page fades them); only cancelled events and working-location
 * entries are left out.
 * Read with the person's own Google token, like today's schedule.
 */
export async function loadMyMeetings(from: string, days: number): Promise<ApiRows<MyMeetingEvent>> {
  const unavailable: ApiRows<MyMeetingEvent> = { rows: [], source: 'unavailable' as const };
  const access = await userGoogleAccess();
  const token = access?.token;
  if (!token) return unavailable;
  const canWrite = hasScope(access, CALENDAR_EVENTS_SCOPE);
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
      if (e.eventType === 'workingLocation') continue;
      const people = (e.attendees || []).filter((a) => !a.resource);
      const me = people.find((a) => a.self);
      const video = e.hangoutLink || (e.conferenceData?.entryPoints || []).find((p) => p.entryPointType === 'video')?.uri || '';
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
        response: org.self || !me ? '' : String(me.responseStatus || ''),
        kind: e.eventType === 'outOfOffice' ? 'ooo' : e.eventType === 'focusTime' ? 'focus' : '',
        mine: !!org.self,
        invited: !!me && !org.self,
        description: String(e.description || '').slice(0, 2000),
        ical: String(e.iCalUID || ''),
        series: String(e.recurringEventId || ''),
        guests: people.filter((a) => !a.self).map((a) => String(a.email || '')).filter(Boolean).slice(0, 50).join(', '),
      });
    }
    pageToken = body.nextPageToken || '';
    if (!pageToken) break;
  }
  // `available` = the sign-in allows changes (calendar.events scope).
  return { rows, source: 'live' as const, available: canWrite };
}

/** What the Meetings page can send to change an event. Times are RFC3339 with offset. */
export interface MeetingChange {
  summary?: string;
  start?: string;
  end?: string;
  description?: string;
  /** Comma-separated guest emails (create only, or edit on your own events). */
  guests?: string;
  /** RSVP: accepted, tentative or declined. */
  response?: 'accepted' | 'tentative' | 'declined';
}

export class CalendarWriteError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

const EMAIL = /^[^\s@,]+@[^\s@,]+\.[^\s@,]+$/;
const parseGuests = (g: string | undefined) => (g || '').split(/[,;\s]+/).map((x) => x.trim()).filter(Boolean);

/** The person's own token, only if their sign-in allows calendar changes. */
async function writeToken(): Promise<string> {
  const access = await userGoogleAccess();
  if (!access?.token) throw new CalendarWriteError(401, 'Your Google sign-in has ended. Sign out and sign back in.');
  if (!hasScope(access, CALENDAR_EVENTS_SCOPE)) throw new CalendarWriteError(403, 'Sign out and sign back in once to let the dashboard change your calendar.');
  return access.token;
}

async function calFetch(token: string, path: string, init: RequestInit): Promise<Record<string, unknown>> {
  const res = await fetch(`${CAL_API}/calendars/primary/events${path}`, { ...init, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' } });
  if (res.status === 204) return {};
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown> & { error?: { message?: string } };
  if (!res.ok) {
    if (res.status === 401 || res.status === 403) throw new CalendarWriteError(403, 'Google refused the change. Sign out and sign back in once, then try again.');
    if (res.status === 404 || res.status === 410) throw new CalendarWriteError(404, 'That event is no longer on your calendar.');
    throw new CalendarWriteError(502, `Google Calendar couldn’t save it (${res.status}).`);
  }
  return body;
}

function checkTimes(c: MeetingChange) {
  if (c.start === undefined && c.end === undefined) return;
  const a = Date.parse(c.start || '');
  const b = Date.parse(c.end || '');
  if (!Number.isFinite(a) || !Number.isFinite(b) || b <= a) throw new CalendarWriteError(400, 'The end must be after the start.');
  if (b - a > 14 * 864e5) throw new CalendarWriteError(400, 'Keep an event under two weeks.');
}

/** Create an event on the person's own calendar; guests get Google's invitation email. */
export async function createMyMeeting(c: MeetingChange): Promise<string> {
  const summary = String(c.summary || '').trim().slice(0, 300);
  if (!summary) throw new CalendarWriteError(400, 'Give the meeting a title.');
  if (!c.start || !c.end) throw new CalendarWriteError(400, 'Pick a start and end time.');
  checkTimes(c);
  const guests = parseGuests(c.guests);
  if (guests.length > 50 || guests.some((g) => !EMAIL.test(g))) throw new CalendarWriteError(400, 'Check the guest emails (comma-separated, at most 50).');
  const token = await writeToken();
  const body = {
    summary,
    description: String(c.description || '').slice(0, 2000) || undefined,
    start: { dateTime: c.start },
    end: { dateTime: c.end },
    attendees: guests.length ? guests.map((email) => ({ email })) : undefined,
  };
  const out = await calFetch(token, `?sendUpdates=${guests.length ? 'all' : 'none'}`, { method: 'POST', body: JSON.stringify(body) });
  return String(out.id || '');
}

/** Change an event: title/time/notes/guests on your own events, RSVP on events you're invited to. */
export async function updateMyMeeting(id: string, c: MeetingChange): Promise<void> {
  checkTimes(c);
  const token = await writeToken();
  const path = `/${encodeURIComponent(id)}`;
  const ev = (await calFetch(token, path, { method: 'GET' })) as CalMeeting & { attendees?: CalAttendee[] };
  const mine = !!ev.organizer?.self;
  const patch: Record<string, unknown> = {};
  if (c.response) {
    if (!['accepted', 'tentative', 'declined'].includes(c.response)) throw new CalendarWriteError(400, 'Pick Yes, Maybe or No.');
    const list = ev.attendees || [];
    if (!list.some((a) => a.self)) throw new CalendarWriteError(400, 'You’re not on this event’s guest list.');
    patch.attendees = list.map((a) => (a.self ? { ...a, responseStatus: c.response } : a));
  }
  const wantsEdit = c.summary !== undefined || c.start !== undefined || c.description !== undefined || c.guests !== undefined;
  if (wantsEdit) {
    if (!mine) throw new CalendarWriteError(403, 'Only the organizer can change this event. You can still answer Yes, Maybe or No.');
    if (c.summary !== undefined) {
      const t = String(c.summary).trim().slice(0, 300);
      if (!t) throw new CalendarWriteError(400, 'Give the meeting a title.');
      patch.summary = t;
    }
    if (c.description !== undefined) patch.description = String(c.description).slice(0, 2000);
    if (c.start !== undefined) {
      patch.start = { dateTime: c.start };
      patch.end = { dateTime: c.end };
    }
    if (c.guests !== undefined) {
      const guests = parseGuests(c.guests);
      if (guests.length > 50 || guests.some((g) => !EMAIL.test(g))) throw new CalendarWriteError(400, 'Check the guest emails (comma-separated, at most 50).');
      const keep = (ev.attendees || []).filter((a) => a.self || a.resource || guests.some((g) => g.toLowerCase() === (a.email || '').toLowerCase()));
      const add = guests.filter((g) => !keep.some((a) => (a.email || '').toLowerCase() === g.toLowerCase())).map((email) => ({ email }));
      patch.attendees = [...keep, ...add];
    }
  }
  if (!Object.keys(patch).length) return;
  const hasGuests = (ev.attendees || []).length > 1 || Array.isArray(patch.attendees);
  await calFetch(token, `${path}?sendUpdates=${hasGuests ? 'all' : 'none'}`, { method: 'PATCH', body: JSON.stringify(patch) });
}

/** Delete one of your own events (guests are told it's cancelled). */
export async function deleteMyMeeting(id: string): Promise<void> {
  const token = await writeToken();
  const path = `/${encodeURIComponent(id)}`;
  const ev = (await calFetch(token, path, { method: 'GET' })) as CalMeeting;
  if (!ev.organizer?.self) throw new CalendarWriteError(403, 'Only the organizer can delete this event. Answer No to decline it instead.');
  await calFetch(token, `${path}?sendUpdates=all`, { method: 'DELETE' });
}
