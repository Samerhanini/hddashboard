import { NextResponse } from 'next/server';
import { auth } from '@/auth';
import { canManageAccessRole, loadAccessRules, roleFor } from '@/lib/server/access';
import { afNum, afStr, runAfReport, type AfReportOptions, type AfRow } from '@/lib/server/appfolio';
import { loadAfLoans, loadAfSpend } from '@/lib/server/finance';
import { requireSession } from '@/lib/server/session';

// TEMPORARY — REMOVE AFTER MAPPING (added Dec 11, 2026).
// Round 1 verified every report's column keys; round 2 settled income statement
// (no headline totals — Samer decides), lease expirations (derived from rent
// roll), and work orders (open only — Samer decides). Leasing is live.
// Round 3 (this version): why is SK Overview (spend) still on its snapshot?
// All-time Bill Detail is the only report past AppFolio's 5,000-row page
// (~8,300 bills at the Nov 26, 2026 snapshot) and spend is the only loader
// still falling back, so following next_page_url is the prime suspect; the
// loader now asks for ?paginate_results=false instead. These probes compare
// both ways, check a YTD-only window as a fallback, summarize loans/spend
// mapping, and report each loader's live-vs-snapshot outcome. Super Admin /
// Admin only, read only, never returns credentials or headers. Delete this
// route once every dataset is verified live.

const isoDay = (d: Date) => d.toISOString().slice(0, 10);

interface Probe {
  label: string;
  resource: string;
  filters: Record<string, unknown>;
  opts?: AfReportOptions;
  summarize: (rows: AfRow[]) => Record<string, unknown>;
}

function billSummary(rows: AfRow[]): Record<string, unknown> {
  const txns = new Set<string>();
  const byProperty = new Map<string, number>();
  for (const row of rows) {
    const txn = afStr(row, 'txn_id');
    if (txn) txns.add(txn);
    const name = afStr(row, 'property_name');
    if (name) byProperty.set(name, (byProperty.get(name) || 0) + (afNum(row, 'paid') ?? 0) + (afNum(row, 'unpaid') ?? 0));
  }
  const ranked = [...byProperty.entries()].sort((a, b) => b[1] - a[1]);
  return {
    distinctTxnIds: txns.size,
    propertiesWithBills: byProperty.size,
    propertiesNonZero: ranked.filter(([, total]) => total !== 0).length,
    topProperty: ranked[0] ? { property: ranked[0][0], spent: Math.round(ranked[0][1] * 100) / 100 } : null,
    propertyNamesSample: ranked.slice(0, 5).map(([name]) => name),
  };
}

function probes(): Probe[] {
  const now = new Date();
  const allTime = { occurred_on_from: '2000-01-01', occurred_on_to: isoDay(now) };
  return [
    // The old loader way vs the new loader way, same window.
    { label: 'bill_detail all-time paginated (old loader way)', resource: 'bill_detail', filters: allTime, summarize: billSummary },
    { label: 'bill_detail all-time paginate_results=false (new loader way)', resource: 'bill_detail', filters: allTime, opts: { paginateResults: false, timeoutSec: 180 }, summarize: billSummary },
    // If all-time is simply too big/slow, would a YTD window work?
    { label: 'bill_detail YTD paginate_results=false', resource: 'bill_detail', filters: { occurred_on_from: `${now.getFullYear()}-01-01`, occurred_on_to: isoDay(now) }, opts: { paginateResults: false, timeoutSec: 180 }, summarize: billSummary },
    {
      label: 'loans mapped summary',
      resource: 'loans',
      filters: {},
      summarize: (rows) => ({
        nonZeroBalances: rows.filter((r) => afNum(r, 'ending_balance')).length,
        lendersPresent: rows.filter((r) => afStr(r, 'vendor')).length,
        lenderSample: [...new Set(rows.map((r) => afStr(r, 'vendor')).filter(Boolean))].slice(0, 5),
        totalBalance: Math.round(rows.reduce((sum, r) => sum + (afNum(r, 'ending_balance') ?? 0), 0) * 100) / 100,
      }),
    },
  ];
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
    for (const { label, resource, filters, opts, summarize } of probes()) {
      if (results.length) await new Promise((resolve) => setTimeout(resolve, 2200));
      const started = Date.now();
      try {
        const r = await runAfReport(resource, filters, opts);
        results.push({ label, resource, filters, opts: opts ?? null, rowCount: r.rows.length, asOf: r.asOf, elapsedMs: Date.now() - started, ...summarize(r.rows) });
      } catch (err) {
        results.push({ label, resource, filters, opts: opts ?? null, elapsedMs: Date.now() - started, error: err instanceof Error ? err.message : 'failed' });
      }
    }
    // What the views actually get right now. afLive swallows the live error
    // (console only), so source/asOf here plus the probe errors above are the
    // diagnosis. Spend retrying live is expected: failures are never cached.
    await new Promise((resolve) => setTimeout(resolve, 2200));
    const spend = await loadAfSpend();
    const loans = await loadAfLoans();
    const loaders = {
      spend: {
        source: spend.source,
        asOf: spend.asOf,
        rowCount: spend.rows.length,
        propertiesNonZero: spend.rows.filter((r) => r.spent_to_date !== 0 || r.spend_ytd !== 0).length,
        topProperty: [...spend.rows].sort((a, b) => b.spent_to_date - a.spent_to_date)[0] ?? null,
      },
      loans: {
        source: loans.source,
        asOf: loans.asOf,
        rowCount: loans.rows.length,
        nonZeroBalances: loans.rows.filter((r) => r.balance).length,
        lendersPresent: loans.rows.filter((r) => r.lender).length,
      },
    };
    return NextResponse.json(
      { note: 'Temporary AppFolio mapping debug — remove after mapping.', generatedAt: new Date().toISOString(), reports: results, loaders },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (err) {
    console.error('appfolio debug failed', err);
    return NextResponse.json({ error: 'failed', message: 'Couldn’t run the AppFolio debug report. Try again in a moment.' }, { status: 502 });
  }
}
