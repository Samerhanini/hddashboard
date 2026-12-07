import type { ApiRows, ProformaScenario, ProformaSection } from '../types';
import { bust } from './cache';
import { sheetsAddTab, sheetsReady, sheetsValuesGet, sheetsValuesUpdateRaw } from './googleSheets';
import { liveSnapshot, loadProforma, PROFORMA_CACHE_KEY } from './proforma';
import { activateScenario } from './proformaSwitch';
import { saveSnapshot } from './proformaSnapshots';

// The nightly pull (Aldeeri, Dec 7 2026): every night from midnight US Eastern, switch the
// HDFM model to each "Website Live" scenario in turn, wait for it to recalculate, and save its
// results as that scenario's snapshot (Compare reads the snapshots). When every scenario is
// saved, the model goes back to the scenario it was on before the pull. One invocation runs
// for at most ~4.5 minutes; the next one (a follow-up call, or the next hourly cron entry)
// carries on with the scenarios not yet saved tonight. State lives in a small tab of the
// roster sheet: the night's date and the scenario to put back at the end.

const STATE_TAB = 'Nightly Pull';
const ET = 'America/New_York';
/** Stop starting new scenarios when less than this is left of the invocation. */
const PER_SCENARIO_MS = 75_000;
const POLL_MS = 3_000;
const SETTLE_MAX_MS = 60_000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The date and hour on the US Eastern clock. */
export function easternNow(now = new Date()): { date: string; hour: number } {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: ET, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23',
  }).formatToParts(now).map((p) => [p.type, p.value]));
  return { date: `${parts.year}-${parts.month}-${parts.day}`, hour: Number(parts.hour) };
}

/** The pull runs between midnight and 6 AM Eastern (Vercel cron is in UTC, so the schedule lists both DST offsets). */
export const inPullWindow = (now = new Date()) => easternNow(now).hour < 6;

/** When tonight's pull began (midnight Eastern today), as an ISO time: snapshots saved after it are done. */
function midnightEastern(now = new Date()): number {
  const { hour } = easternNow(now);
  const t = new Date(now);
  t.setUTCMinutes(0, 0, 0);
  return t.getTime() - hour * 3_600_000;
}

const tabRange = (a1: string) => `'${STATE_TAB}'!${a1}`;

async function readState(): Promise<{ date: string; code: string; name: string; done: string } | null> {
  try {
    const v = await sheetsValuesGet(tabRange('A2:D2'));
    const r = v[0] ?? [];
    return { date: String(r[0] ?? ''), code: String(r[1] ?? ''), name: String(r[2] ?? ''), done: String(r[3] ?? '') };
  } catch (err) {
    if (/unable to parse range/i.test(err instanceof Error ? err.message : '')) return null;
    throw err;
  }
}

async function writeState(date: string, code: string, name: string, done: string) {
  await sheetsValuesUpdateRaw(tabRange('A1:D2'), [['Night (US Eastern)', 'Restore code', 'Restore scenario', 'Finished at'], [date, code, name, done]]);
}

async function fresh(): Promise<ApiRows<ProformaSection>> {
  bust(PROFORMA_CACHE_KEY);
  return loadProforma();
}

/** Switch to one scenario and wait until the model reports it, has recalculated, and two reads in a row agree. */
async function settleOn(code: string, name: string): Promise<ApiRows<ProformaSection> | null> {
  await activateScenario(code, name);
  const until = Date.now() + SETTLE_MAX_MS;
  let last = '';
  await sleep(POLL_MS);
  while (Date.now() < until) {
    const d = await fresh();
    const m = d.proforma;
    if (m && m.code === code && m.scenarioName?.toLowerCase() === name.toLowerCase() && m.settled) {
      const key = JSON.stringify([d.rows, m.metrics, m.timeline]);
      if (key === last) return d;
      last = key;
    }
    await sleep(POLL_MS);
  }
  return null;
}

export interface PullResult { saved: string[]; failed: string[]; remaining: number; restored: boolean; skipped?: string }

/** Run (or continue) tonight's pull for up to `budgetMs`. */
export async function runNightlyPull(budgetMs: number, now = new Date()): Promise<PullResult> {
  const out: PullResult = { saved: [], failed: [], remaining: 0, restored: false };
  if (!sheetsReady()) return { ...out, skipped: 'not connected to Google Sheets' };
  if (!inPullWindow(now)) return { ...out, skipped: 'outside midnight-6 AM US Eastern' };
  const start = Date.now();
  const night = easternNow(now).date;
  const since = midnightEastern(now);

  const first = await fresh();
  const meta = first.proforma;
  if (!meta) return { ...out, skipped: 'no model data' };
  let state = await readState();
  if (state?.date === night && state.done) return { ...out, skipped: 'already finished tonight' };
  if (!state || state.date !== night) {
    if (state === null) await sheetsAddTab(STATE_TAB).catch((e) => { if (!/already exists/i.test(e instanceof Error ? e.message : '')) throw e; });
    await writeState(night, meta.code ?? '', meta.scenarioName ?? '', '');
    state = { date: night, code: meta.code ?? '', name: meta.scenarioName ?? '', done: '' };
  }

  const savedTonight = (s: ProformaScenario) => (meta.snapshots ?? []).some((x) =>
    x.code === s.code && x.name.toLowerCase() === s.name.toLowerCase() && Date.parse(x.savedAt) >= since);
  // Website Live scenarios not yet saved tonight, the one the model is on first, then project by project.
  const todo = (meta.scenarios ?? [])
    .filter((s) => !s.name.startsWith('__') && s.websiteLive !== false && !savedTonight(s))
    .sort((a, b) => Number(b.code === meta.code) - Number(a.code === meta.code) || a.code.localeCompare(b.code));

  let i = 0;
  for (; i < todo.length && budgetMs - (Date.now() - start) > PER_SCENARIO_MS; i++) {
    const s = todo[i];
    const label = `${s.code} ${s.name}`;
    try {
      const d = await settleOn(s.code, s.name);
      const snap = d && liveSnapshot(d, 'Nightly pull');
      if (snap) { await saveSnapshot(snap); out.saved.push(label); } else out.failed.push(label);
    } catch (err) {
      console.error('nightly pull failed for', label, err);
      out.failed.push(label);
    }
  }
  out.remaining = todo.length - i;

  // Everything tried: put the model back where it was and mark the night finished.
  if (out.remaining === 0) {
    if (state.code && state.name) {
      try { await activateScenario(state.code, state.name); out.restored = true; } catch (err) { console.error('nightly pull restore failed', err); }
    }
    await writeState(night, state.code, state.name, new Date().toISOString());
    bust(PROFORMA_CACHE_KEY);
  }
  return out;
}
