import type { RecurringJob } from '../types';

// The Hub's scheduled recurring jobs (Dec 11, 2026, Settings → Recurring).
// The agent jobs are Sina's scheduled jobs, verified against her cron list
// Dec 11, 2026 — keep them in sync when jobs are added or removed.
// Stopped Dec 11, 2026 at Samer's request (and removed from this list):
// the Proforma nightly pull (Vercel Cron — its entries were also removed
// from vercel.json), the Daily Gmail summary, the Marathon ballot watch,
// and the Earl Jackson flight watch.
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
];

export async function loadRecurringJobs(): Promise<RecurringJob[]> {
  return JOBS;
}
