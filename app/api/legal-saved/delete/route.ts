import { NextResponse, type NextRequest } from 'next/server';
import { auth, DRIVE_SCOPE } from '@/auth';
import { canEditForEmail } from '@/lib/server/access';
import { deleteLegalDoc } from '@/lib/server/legalSaved';
import { badInput } from '@/lib/server/respond';
import { requireSession } from '@/lib/server/session';
import { hasScope, userGoogleAccess } from '@/lib/server/userGoogle';

// Delete a saved legal document (Dec 8, 2026): its Doc and PDF go to Drive's
// trash and its Legal tab row is cleared. Body: { id: <Legal tab row>, docId }.
// Read-only levels can't delete, same as saving.

export async function POST(req: NextRequest) {
  const denied = await requireSession();
  if (denied) return denied;
  const session = await auth();
  if (!(await canEditForEmail(session?.user?.email))) {
    return NextResponse.json({ error: 'forbidden', message: 'Your access level is read-only.' }, { status: 403 });
  }
  let b: Record<string, unknown> | null = null;
  try { const j = await req.json(); b = j && typeof j === 'object' ? j : null; } catch { b = null; }
  if (!b || typeof b.id !== 'string' || !/^\d+$/.test(b.id) || typeof b.docId !== 'string' || !b.docId.trim() || b.docId.length > 200) {
    return badInput('Unknown saved document.');
  }
  try {
    const google = await userGoogleAccess();
    const userToken = hasScope(google, DRIVE_SCOPE) ? google!.token : undefined;
    const result = await deleteLegalDoc(b.id, b.docId, userToken);
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    console.error('legal doc delete failed', err);
    return NextResponse.json({ error: 'failed', message: err instanceof Error ? err.message : 'Google didn’t answer. Try again.' }, { status: 502 });
  }
}
