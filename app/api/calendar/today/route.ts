import { loadTodaySchedule } from '@/lib/server/googleCalendar';
import { rowsResponse } from '@/lib/server/respond';

// GET returns the signed-in user's calendar events for today, de-duplicated
// across their calendars. Answers source 'unavailable' (empty rows) when the
// user signed in before the calendar scope was added — the welcome screen then
// says to sign out and sign back in once. Never cached in the browser.
export async function GET() {
  return rowsResponse("today's schedule", loadTodaySchedule, 'no-store');
}
