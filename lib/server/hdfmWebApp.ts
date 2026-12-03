import { hasEnv } from './env';

// Calls the HDFM master model's own Apps Script web app (its doPost JSON API),
// so new scenarios go through the model's own save: it inserts the column next
// to the project's others, starts from Base, links assumption rows to Base,
// re-applies the summary formula and checks the loan / incentive rules, exactly
// as the HDFM website does. Needs the script published as a web app and a
// shared key (Script Property WEBAPP_KEY in the HDFM, HDFM_WEBAPP_KEY here).

export const hdfmWebAppReady = () => hasEnv('HDFM_WEBAPP_URL') && hasEnv('HDFM_WEBAPP_KEY');

export class HdfmWebAppError extends Error {}

/** One field of the model's Client Input form (getFormSetup). */
export interface HdfmField {
  rowIndex: number;
  category: string;
  label: string;
  type: 'text' | 'dropdown' | 'yesno' | 'currency' | 'percentage' | 'number' | 'monthyear' | string;
  min: number | null;
  max: number | null;
  isAssumption: boolean;
  location?: string;
  options?: string[] | null;
  hidden?: boolean;
}

export async function callHdfm<T>(action: string, params: Record<string, unknown>, timeoutMs = 55_000): Promise<T> {
  const url = (process.env.HDFM_WEBAPP_URL || '').trim();
  const key = (process.env.HDFM_WEBAPP_KEY || '').trim();
  if (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(url) || !key) {
    throw new HdfmWebAppError('The HDFM web app isn’t set up for the dashboard yet.');
  }
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    // Apps Script answers a POST with a redirect to the result; fetch follows it.
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action, params, key }),
      redirect: 'follow',
      signal: ctrl.signal,
    });
    const text = await res.text();
    let body: { ok?: boolean; result?: T; error?: string };
    try { body = JSON.parse(text); } catch { throw new Error(`HDFM web app answered ${res.status} without JSON.`); }
    if (!body.ok) throw new HdfmWebAppError(body.error || 'The HDFM model refused the request.');
    return body.result as T;
  } finally {
    clearTimeout(timer);
  }
}
