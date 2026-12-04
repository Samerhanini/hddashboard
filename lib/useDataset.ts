'use client';

import useSWR from 'swr';
import type { ApiRows } from './types';

/** Mirrors dash.data(id) from the original: { status, data, message, truncated }. */
export interface DatasetState<T> {
  status: 'idle' | 'loading' | 'ok' | 'error';
  data: T[];
  message?: string;
  truncated?: boolean;
  source?: ApiRows<T>['source'];
  asOf?: string;
  /** Hours only: true when rows are exact time-log records, false when estimated. */
  exact?: boolean;
  /** Rates only: false when Zoho answered but the billable rates aren't available (missing scope). */
  available?: boolean;
  /** Roster only: Tier 1 section order from the Project Roles Matrix sheet. */
  tiers?: string[];
  /** Proforma only: which project the HDFM model is currently set to. */
  proforma?: ApiRows<T>['proforma'];
  /** People only: how many CRM contacts have no People department section. */
  unsectioned?: number;
  /** True while a background re-fetch runs (the previous data stays on screen). */
  validating?: boolean;
  refresh: () => void;
}

export interface DatasetOptions {
  /** Re-fetch every N ms while the page is visible (0 = never). */
  refreshInterval?: number;
  /** Keep showing the previous answer while a new key loads. */
  keepPreviousData?: boolean;
}

async function fetcher<T>(url: string): Promise<ApiRows<T>> {
  const res = await fetch(url, { credentials: 'same-origin' });
  if (res.status === 401) {
    // Session ended (e.g. signed out in another tab): go to sign-in and come back here afterwards.
    window.location.href = '/signin?callbackUrl=' + encodeURIComponent(window.location.pathname + window.location.hash);
    throw new Error('Signed out');
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((body && body.error) || `Request failed (${res.status})`);
  return body as ApiRows<T>;
}

/** Fetch one dataset from our own /api route. Pass null to skip (e.g. no project selected yet). */
export function useDataset<T>(url: string | null, opts: DatasetOptions = {}): DatasetState<T> {
  const { data, error, mutate, isValidating } = useSWR<ApiRows<T>>(url, fetcher, {
    revalidateOnFocus: false,
    keepPreviousData: opts.keepPreviousData ?? false,
    refreshInterval: opts.refreshInterval ?? 0,
  });
  const refresh = () => { void mutate(); };
  if (!url) return { status: 'idle', data: [], refresh };
  // With keepPreviousData, a failed background refresh keeps the last good answer on
  // screen (status 'ok', message set); other datasets show the error as before.
  const errText = error ? (error instanceof Error ? error.message : String(error)) : undefined;
  if (error && !(opts.keepPreviousData && data)) return { status: 'error', data: [], message: errText, refresh };
  if (!data) return { status: 'loading', data: [], refresh };
  return { status: 'ok', message: errText, data: data.rows, truncated: data.truncated, source: data.source, asOf: data.asOf, exact: data.exact, available: data.available, tiers: data.tiers, proforma: data.proforma, unsectioned: data.unsectioned, validating: isValidating, refresh };
}
