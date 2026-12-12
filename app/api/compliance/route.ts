import { NextResponse } from 'next/server';
import { auth } from '@/auth';
import { canManageAccessRole, loadAccessRules, roleFor } from '@/lib/server/access';
import { loadCompliance } from '@/lib/server/compliance';
import { rowsResponse } from '@/lib/server/respond';
import { requireSession } from '@/lib/server/session';

// GET returns every entity registration from the "HG-Hub Compliance" sheet
// (Zoho CRM's LLC Compliance pipeline, refreshed manually), for the
// Compliance master view. Read-only; EINs never leave the sheet.
// Super Admin / Admin only (Samer, Dec 12, 2026), fail-closed: no Access
// row (or the sheet being unreadable) means no access — Samer is Super
// Admin by email, so he always keeps it.
export async function GET() {
  const denied = await requireSession();
  if (denied) return denied;
  const session = await auth();
  const email = (session?.user?.email || '').toLowerCase();
  const { rows: access } = await loadAccessRules().catch(() => ({ rows: [] }));
  if (!canManageAccessRole(roleFor(email, access))) {
    return NextResponse.json({ error: 'forbidden', message: 'Compliance is for Admins only.' }, { status: 403 });
  }
  return rowsResponse('compliance', loadCompliance);
}
