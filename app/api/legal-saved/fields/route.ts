import { NextResponse, type NextRequest } from 'next/server';
import { auth, DRIVE_SCOPE } from '@/auth';
import { canEditForEmail } from '@/lib/server/access';
import { editLegalDocFields } from '@/lib/server/legalSaved';
import { badInput } from '@/lib/server/respond';
import { requireSession } from '@/lib/server/session';
import { hasScope, userGoogleAccess } from '@/lib/server/userGoogle';

// Edit a saved legal document's connected fields (Dec 8, 2026): every tagged
// copy of each changed value in the Google Doc is replaced, and the PDF is
// re-exported. Body: { id: <Legal tab row>, changes: [{ key, value }] }.
// Read-only levels can't edit, same as saving.

export async function POST(req: NextRequest) {
  const denied = await requireSession();
  if (denied) return denied;
  const session = await auth();
  if (!(await canEditForEmail(session?.user?.email))) {
    return NextResponse.json({ error: 'forbidden', message: 'Your access level is read-only.' }, { status: 403 });
  }
  let b: Record<string, unknown> | null = null;
  try { const j = await req.json(); b = j && typeof j === 'object' ? j : null; } catch { b = null; }
  const changes = Array.isArray(b?.changes)
    ? (b!.changes as unknown[]).slice(0, 80).filter((c): c is { key: string; value: string } =>
      !!c && typeof (c as { key?: unknown }).key === 'string' && typeof (c as { value?: unknown }).value === 'string'
      && (c as { value: string }).value.length <= 2000)
    : [];
  if (!b || typeof b.id !== 'string' || !/^\d+$/.test(b.id) || !changes.length) return badInput('Nothing to change.');
  try {
    const google = await userGoogleAccess();
    const userToken = hasScope(google, DRIVE_SCOPE) ? google!.token : undefined;
    const result = await editLegalDocFields(b.id, changes, userToken);
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    console.error('legal fields edit failed', err);
    return NextResponse.json({ error: 'failed', message: err instanceof Error ? err.message : 'Google didn’t answer. Try again.' }, { status: 502 });
  }
}
