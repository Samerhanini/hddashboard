import type { RecurringJob } from '../types';
import { sheetsValuesGet } from './googleSheets';

// The Hub's scheduled recurring jobs (Dec 11, 2026, Settings → Recurring).
// The Hub job mirrors vercel.json (Vercel Cron); the agent jobs are Sina's
// scheduled jobs, verified against her cron list Dec 11, 2026 — keep them in
// sync when jobs are added or removed. The nightly pull's last run comes
// from the 'Nightly Pull' state tab on the roster sheet, written by
// lib/server/proformaNightly.ts (A2:D2 = date, code, name, done ISO time).
const JOBS: Omit<RecurringJob, 'lastDone' | 'lastDetail'>[] = [
  {
    id: 'proforma-nightly',
    name: 'Proforma nightly pull',
    what: 'Switches the HDFM model through each “Website Live” scenario in turn and saves its results as that scenario’s snapshot, so Compare stays fresh.',
    schedule: 'Every hour, midnight–6 AM Eastern (4:00–9:00 AM UTC)',
    where: 'Vercel Cron → /api/cron/proforma-nightly',
    agent: 'Hub',
  },
  {
    id: 'daily-gmail-summary',
    name: 'Daily Gmail summary',
    what: 'Morning summary of the inbox, with what needs Samer that day.',
    schedule: 'Daily ~7:23 AM',
    where: 'Sina — scheduled job, delivered in chat',
    agent: 'Sina',
  },
  {
    id: 'daily-spending-report',
    name: 'Daily spending report',
    what: 'Yesterday’s spending, line by line, from the bank and card accounts.',
    schedule: 'Weekdays 6:00 AM',
    where: 'Sina — scheduled job, delivered in chat',
    agent: 'Sina',
  },
  {
    id: 'weekly-spending-report',
    name: 'Weekly spending report',
    what: 'The week’s spending grouped by day, with per-day and weekly totals.',
    schedule: 'Saturdays 6:00 AM',
    where: 'Sina — scheduled job, delivered in chat',
    agent: 'Sina',
  },
  {
    id: 'marathon-ballot-watch',
    name: 'Marathon ballot watch',
    what: 'Checks whether a World Marathon Majors ballot has opened; alerts only, never applies.',
    schedule: 'Mondays ~7:13 AM',
    where: 'Sina — scheduled job, delivered in chat',
    agent: 'Sina',
  },
  {
    id: 'zoho-projects-daily-refresh',
    name: 'Zoho Projects daily refresh',
    what: 'Refreshes the Zoho Projects dashboard data.',
    schedule: 'Daily 6:00 AM',
    where: 'Sina — scheduled job',
    agent: 'Sina',
  },
  {
    id: 'flight-status-earl-jackson',
    name: 'Flight status: Earl Jackson',
    what: 'Hourly flight-status watch for Earl Jackson’s Lisbon–Abu Dhabi–Newark trip, Dec 12–15.',
    schedule: 'Every hour, until Dec 15',
    where: 'Sina — scheduled job',
    agent: 'Sina',
  },
];

export async function loadRecurringJobs(): Promise<RecurringJob[]> {
  let lastDone = '';
  let lastDetail = '';
  try {
    const v = await sheetsValuesGet(`'Nightly Pull'!A2:D2`);
    const r = v[0] ?? [];
    lastDone = String(r[3] ?? '');
    const name = String(r[2] ?? '');
    const code = String(r[1] ?? '');
    lastDetail = name || code ? `${name}${code ? ` (${code})` : ''}` : '';
  } catch {
    // No state yet — the job just hasn't finished a run.
  }
  // The last run belongs to the nightly pull only — the agent jobs don't
  // report one, so theirs stays blank rather than showing the pull's run.
  return JOBS.map((j) =>
    j.id === 'proforma-nightly' ? { ...j, lastDone, lastDetail } : { ...j, lastDone: '', lastDetail: '' },
  );
}
