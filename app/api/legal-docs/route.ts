import { NextResponse, type NextRequest } from 'next/server';
import { auth } from '@/auth';
import { canManageAccessRole, loadAccessRules, roleFor } from '@/lib/server/access';
import { LEGAL_DOC_IDS, loadLegalDocs, saveLegalDoc } from '@/lib/server/legalDocs';
import { badInput } from '@/lib/server/respond';
import { requireSession } from '@/lib/server/session';
import { LEGAL_DOC_DEPTS, type LegalDocDept } from '@/lib/types';

// Which departments each legal document shows in, from the "Legal Docs" tab
// of the Project Roles Matrix sheet. GET returns every row to any signed-in
// user (the ticks decide what the Legal page shows them). POST is Super Admin /
// Admin only. The ticks are never cached.
export async function GET() {
  const denied = await requireSession();
  if (denied) return denied;
  try {
    const { rows } = await loadLegalDocs();
    return NextResponse.json({ rows, source: 'live' }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    console.error('legal docs load failed', err);
    return NextResponse.json({ error: 'failed', message: 'Google Sheets didn’t answer. Try again in a moment.' }, { status: 502 });
  }
}

const str = (v: unknown, max: number): v is string => typeof v === 'string' && v.length <= max;

export async function POST(req: NextRequest) {
  const denied = await requireSession();
  if (denied) return denied;
  const session = await auth();
  const requester = (session?.user?.email || '').toLowerCase();
  let b: Record<string, unknown> | null = null;
  try { const j = await req.json(); b = j && typeof j === 'object' ? j : null; } catch { b = null; }
  if (!b || !str(b.doc, 20) || !LEGAL_DOC_IDS.includes(String(b.doc)) || typeof b.departments !== 'object' || !b.departments) {
    return badInput('Invalid legal document.');
  }
  const departments = b.departments as Record<string, unknown>;
  for (const d of LEGAL_DOC_DEPTS) {
    if (typeof departments[d] !== 'boolean') return badInput('Invalid legal document.');
  }
  try {
    const { rows } = await loadAccessRules();
    const requesterRole = roleFor(requester, rows);
    if (!canManageAccessRole(requesterRole)) {
      return NextResponse.json({ error: 'forbidden', message: 'Only Super Admins and Admins can change legal documents.' }, { status: 403 });
    }
    await saveLegalDoc(String(b.doc), departments as Record<LegalDocDept, boolean>);
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('legal docs save failed', err);
    return NextResponse.json({ error: 'failed', message: 'Google Sheets didn’t answer. The tick may or may not have been saved; check the sheet before trying again.' }, { status: 502 });
  }
}
