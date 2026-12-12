import { NextResponse } from 'next/server';
import { auth } from '@/auth';
import { canManageAccessRole, loadAccessRules, roleFor } from '@/lib/server/access';
import { runAfReport, type AfRow } from '@/lib/server/appfolio';
import { requireSession } from '@/lib/server/session';

// TEMPORARY — REMOVE AFTER MAPPING (added Dec 11, 2026).
// The AppFolio live loaders in lib/server/finance.ts map report columns by guessed
// snake_case names; the income statement amount guess missed on first deploy. This
// endpoint shows each report's real column keys (union across the first 50 rows)
// plus its first row, so the mappings can be corrected against fact. Super Admin /
// Admin only, read only, never returns credentials or headers. Delete this route
// once every dataset is verified live.

const isoDay = (d: Date) => d.toISOString().slice(0, 10);

/** Same reports and filters the finance loaders use (bill_detail narrowed to 30 days). */
function reports(): { resource: string; filters: Record<string, unknown> }[] {
  const now = new Date();
  const month = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  return [
    { resource: 'property_directory', filters: { property_visibility: 'active' } },
    { resource: 'income_statement', filters: { accounting_basis: 'Cash', period_from: `${now.getFullYear()}-01`, period_to: month(now) } },
    { resource: 'rent_roll', filters: { property_visibility: 'active' } },
    { resource: 'lease_expiration_detail_by_month', filters: {} },
    { resource: 'work_order', filters: {} },
    { resource: 'bill_detail', filters: { occurred_on_from: isoDay(new Date(Date.now() - 30 * 24 * 60 * 60 * 1000)), occurred_on_to: isoDay(now) } },
    { resource: 'loans', filters: {} },
  ];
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
    // Sequential: the Reports API allows 7 requests per 15 seconds, and the SK
    // loaders may be calling it at the same time.
    const results = [];
    for (const { resource, filters } of reports()) {
      try {
        const r = await runAfReport(resource, filters);
        const keys = [...new Set(r.rows.slice(0, 50).flatMap((row) => Object.keys(row)))].sort();
        results.push({ resource, filters, rowCount: r.rows.length, asOf: r.asOf, keys, firstRow: sampleRow(r.rows[0]) });
      } catch (err) {
        results.push({ resource, filters, error: err instanceof Error ? err.message : 'failed' });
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
