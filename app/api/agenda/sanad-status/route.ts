import { NextResponse, type NextRequest } from 'next/server';
import { auth } from '@/auth';
import { canEditForEmail } from '@/lib/server/access';
import { requireFeature } from '@/lib/server/features';
import { badInput } from '@/lib/server/respond';
import { requireSession } from '@/lib/server/session';
import { setAgendaSanadStatus } from '@/lib/server/sanadInbox';

// Agenda: complete or delete a Sanad task (Dec 10, 2026). POST { action: 'done' | 'delete' | 'undo',
// items: [{ id, task, status? }] }. Writes only the Status cell on Sanad's sheet; nothing goes to Zoho.
export async function POST(req: NextRequest) {
  const denied = await requireSession();
  if (denied) return denied;
  const off = await requireFeature('agenda');
  if (off) return off;
  const session = await auth();
  const email = session?.user?.email || '';
  if (!(await canEditForEmail(email))) {
    return NextResponse.json({ error: 'forbidden', message: 'Your access level is read-only.' }, { status: 403 });
  }
  const b = (await req.json().catch(() => null)) as { action?: unknown; items?: unknown } | null;
  const action = b?.action === 'done' || b?.action === 'delete' || b?.action === 'undo' ? b.action : null;
  const items = Array.isArray(b?.items)
    ? (b!.items as { id?: unknown; task?: unknown; status?: unknown }[])
      .filter((x) => typeof x?.id === 'string' && typeof x?.task === 'string' && x.id.length <= 20 && x.task.length <= 500)
      .slice(0, 20)
      .map((x) => ({ id: x.id as string, task: x.task as string, status: typeof x.status === 'string' ? x.status : undefined }))
    : [];
  if (!action || !items.length) return badInput('That change couldn’t be saved. Reload the page and try again.');
  try {
    return NextResponse.json(await setAgendaSanadStatus({ items, action }));
  } catch (err) {
    const status = (err as { status?: number }).status || 502;
    const msg = err instanceof Error ? err.message : '';
    console.error('agenda sanad status failed', msg);
    return NextResponse.json({ error: 'failed', message: status === 502 ? 'Sanad’s sheet didn’t answer, so nothing was changed. Try again.' : msg }, { status });
  }
}
