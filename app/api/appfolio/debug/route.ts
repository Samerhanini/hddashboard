import { NextResponse } from 'next/server';
import { auth } from '@/auth';
import { canManageAccessRole, loadAccessRules, roleFor } from '@/lib/server/access';
import { runAfReport, type AfRow } from '@/lib/server/appfolio';
import { requireSession } from '@/lib/server/session';

// TEMPORARY — REMOVE AFTER MAPPING (added Dec 11, 2026).
// Round 1 verified every report's column keys and the loaders now map them exactly.
// Round 2 (this version) probes the three open questions from that run:
//   1. income_statement returned 177 flat rows with no level column — does it carry
//      the headline totals (Total Operating Income / NOI / Net Income), and does an
//      income_statement_date_range variant return the snapshot's hierarchy instead?
//   2. lease_expiration_detail_by_month answered 400 unfiltered — which filters
//      does it require? (Leases are derived from the rent roll meanwhile.)
//   3. work_order unfiltered returned only 69 open/recent rows — which filter
//      returns completed history (snapshot: 2,646 rows)?
// Unknown filters may be ignored rather than rejected, so each probe reports its
// row count and a status/name summary to tell "worked" from "ignored". Super Admin
// / Admin only, read only, never returns credentials or headers. Delete this route
// once every dataset is verified live.

const isoDay = (d: Date) => d.toISOString().slice(0, 10);

interface Probe { label: string; resource: string; filters: Record<string, unknown> }

function probes(): Probe[] {
  const now = new Date();
  const year = now.getFullYear();
  const month = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  return [
    // 1. Income statement: headline totals present? Date Range variant hierarchy?
    { label: 'income_statement (loader filters)', resource: 'income_statement', filters: { accounting_basis: 'Cash', period_from: `${year}-01`, period_to: month(now) } },
    { label: 'income_statement_date_range period dates', resource: 'income_statement_date_range', filters: { accounting_basis: 'Cash', period_from: `${year}-01-01`, period_to: isoDay(now) } },
    { label: 'income_statement_date_range occurred_on', resource: 'income_statement_date_range', filters: { accounting_basis: 'Cash', occurred_on_from: `${year}-01-01`, occurred_on_to: isoDay(now) } },
    // 2. Lease expirations: required filters?
    { label: 'lease_expiration period months', resource: 'lease_expiration_detail_by_month', filters: { period_from: `${year}-01`, period_to: `${year}-12` } },
    { label: 'lease_expiration lease_expiration dates', resource: 'lease_expiration_detail_by_month', filters: { lease_expiration_from: `${year}-01-01`, lease_expiration_to: `${year}-12-31` } },
    { label: 'lease_expiration from_date/to_date', resource: 'lease_expiration_detail_by_month', filters: { from_date: `${year}-01-01`, to_date: `${year}-12-31` } },
    // 3. Work orders: completed history?
    { label: 'work_order status Completed', resource: 'work_order', filters: { status: 'Completed' } },
    { label: 'work_order statuses array', resource: 'work_order', filters: { statuses: ['Completed', 'Completed No Need To Bill'] } },
    { label: 'work_order completed_on range', resource: 'work_order', filters: { completed_on_from: '2000-01-01', completed_on_to: isoDay(now) } },
    { label: 'work_order created_at range', resource: 'work_order', filters: { created_at_from: '2000-01-01', created_at_to: isoDay(now) } },
  ];
}

/** Per-probe summary that distinguishes "filter worked" from "filter ignored". */
function summarize(resource: string, rows: AfRow[]): Record<string, unknown> {
  if (resource.startsWith('income_statement')) {
    const names = rows.map((r) => String(r.account_name ?? '')).filter(Boolean);
    const byFirstDigit: Record<string, number> = {};
    for (const r of rows) {
      const digit = String(r.account_number ?? '').charAt(0) || '?';
      byFirstDigit[digit] = Math.round(((byFirstDigit[digit] || 0) + (Number(r.year_to_date) || 0)) * 100) / 100;
    }
    return { accountNames: names, yearToDateByAccountFirstDigit: byFirstDigit };
  }
  if (resource === 'work_order') {
    const statusCounts: Record<string, number> = {};
    for (const r of rows) statusCounts[String(r.status ?? '')] = (statusCounts[String(r.status ?? '')] || 0) + 1;
    return { statusCounts };
  }
  return {};
}

/** First-row values for eyeballing which column holds what; long values truncated. */
function sampleRow(row: AfRow | undefined): Record<string, unknown> | null {
  if (!row) return null;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(row)) {
    if (value === null || typeof value === 'number' || typeof value === 'boolean') {
      out[key] = value;
    } else {
      const text = typeof value === 'string' ? value : JSON.stringify(value);
      out[key] = text.length > 80 ? `${text.slice(0, 80)}…` : text;
    }
  }
  return out;
}

export async function GET() {
  const denied = await requireSession();
  if (denied) return denied;
  try {
    const session = await auth();
    const email = (session?.user?.email || '').toLowerCase();
    const { rows: access } = await loadAccessRules().catch(() => ({ rows: [] }));
    if (!canManageAccessRole(roleFor(email, access))) {
      return NextResponse.json({ error: 'forbidden', message: 'Only Super Admins and Admins can see the AppFolio debug report.' }, { status: 403 });
    }
    // Sequential with a pause: the Reports API allows 7 requests per 15 seconds,
    // and the SK loaders may be calling it at the same time.
    const results = [];
    for (const { label, resource, filters } of probes()) {
      if (results.length) await new Promise((resolve) => setTimeout(resolve, 2200));
      try {
        const r = await runAfReport(resource, filters);
        const keys = [...new Set(r.rows.slice(0, 50).flatMap((row) => Object.keys(row)))].sort();
        results.push({ label, resource, filters, rowCount: r.rows.length, asOf: r.asOf, keys, ...summarize(resource, r.rows), firstRow: sampleRow(r.rows[0]) });
      } catch (err) {
        results.push({ label, resource, filters, error: err instanceof Error ? err.message : 'failed' });
      }
    }
    return NextResponse.json(
      { note: 'Temporary AppFolio mapping debug — remove after mapping.', generatedAt: new Date().toISOString(), reports: results },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (err) {
    console.error('appfolio debug failed', err);
    return NextResponse.json({ error: 'failed', message: 'Couldn’t run the AppFolio debug report. Try again in a moment.' }, { status: 502 });
  }
}
