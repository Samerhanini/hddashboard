import type { RecurringJob } from '../types';

// The Hub's scheduled recurring jobs (Dec 11, 2026, Settings → Recurring).
// The agent jobs are Sina's scheduled jobs, verified against her cron list
// Dec 11, 2026 — keep them in sync when jobs are added or removed.
// Stopped Dec 11, 2026 at Samer's request (#210): the Proforma nightly pull
// (Vercel Cron — its entries were also removed from vercel.json), the Daily
// Gmail summary, the Marathon ballot watch and the Earl Jackson flight watch.
// They stay on the list marked Stopped (Samer, Dec 11) so the tab shows them.
const JOBS: RecurringJob[] = [
  {
    id: 'daily-spending-report',
    name: 'Daily spending report',
    what: 'Yesterday’s spending, line by line, from the bank and card accounts.',
    schedule: 'Weekdays 6:00 AM',
    where: 'Sina — scheduled job, delivered in chat',
    agent: 'Sina',
    lastDone: '',
    lastDetail: '',
  },
  {
    id: 'weekly-spending-report',
    name: 'Weekly spending report',
    what: 'The week’s spending grouped by day, with per-day and weekly totals.',
    schedule: 'Saturdays 6:00 AM',
    where: 'Sina — scheduled job, delivered in chat',
    agent: 'Sina',
    lastDone: '',
    lastDetail: '',
  },
  {
    id: 'zoho-projects-daily-refresh',
    name: 'Zoho Projects daily refresh',
    what: 'Refreshes the Zoho Projects dashboard data.',
    schedule: 'Daily 6:00 AM',
    where: 'Sina — scheduled job',
    agent: 'Sina',
    lastDone: '',
    lastDetail: '',
  },
  {
    id: 'proforma-nightly',
    name: 'Proforma nightly pull',
    what: 'Switches the HDFM model through each “Website Live” scenario in turn and saves its results as that scenario’s snapshot, so Compare stays fresh.',
    schedule: 'Was every hour, midnight–6 AM Eastern',
    where: 'The Hub (Vercel)',
    agent: 'Hub',
    lastDone: '',
    lastDetail: '',
    stopped: true,
  },
  {
    id: 'daily-gmail-summary',
    name: 'Daily Gmail summary',
    what: 'Morning summary of the inbox, with what needs Samer that day.',
    schedule: 'Was daily ~7:23 AM',
    where: 'Sina — scheduled job, delivered in chat',
    agent: 'Sina',
    lastDone: '',
    lastDetail: '',
    stopped: true,
  },
  {
    id: 'marathon-ballot-watch',
    name: 'Marathon ballot watch',
    what: 'Checks whether a World Marathon Majors ballot has opened; alerts only, never applies.',
    schedule: 'Was Mondays ~7:13 AM',
    where: 'Sina — scheduled job, delivered in chat',
    agent: 'Sina',
    lastDone: '',
    lastDetail: '',
    stopped: true,
  },
  {
    id: 'flight-status-earl-jackson',
    name: 'Flight status: Earl Jackson',
    what: 'Hourly flight-status watch for Earl Jackson’s Lisbon–Abu Dhabi–Newark trip, Dec 12–15.',
    schedule: 'Was every hour, until Dec 15',
    where: 'Sina — scheduled job',
    agent: 'Sina',
    lastDone: '',
    lastDetail: '',
    stopped: true,
  },
];

export async function loadRecurringJobs(): Promise<RecurringJob[]> {
  return JOBS;
}
