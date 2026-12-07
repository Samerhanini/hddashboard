import { NextResponse, type NextRequest } from 'next/server';
import { auth } from '@/auth';
import { bust } from '@/lib/server/cache';
import { sheetsReady } from '@/lib/server/googleSheets';
import { liveSnapshot, loadProforma, PROFORMA_CACHE_KEY } from '@/lib/server/proforma';
import { jsonBody, scenarioRef } from '@/lib/server/proformaInput';
import { deleteSnapshot, saveSnapshot, SnapshotError, snapshotKey } from '@/lib/server/proformaSnapshots';
import { badInput } from '@/lib/server/respond';
import { requireSession } from '@/lib/server/session';
import { requireFeature } from '@/lib/server/features';

// POST { code, name }: save the model's live results as that scenario's snapshot.
// The model is re-read first, and the save is refused unless it is still on that
// scenario and has finished recalculating, so a snapshot never holds another
// scenario's numbers. DELETE { code, name, savedAt }: remove a snapshot.
// Snapshots live in the roster spreadsheet; nothing here writes to the HDFM.

const notConnected = () => NextResponse.json({ error: 'The dashboard isn’t connected to Google Sheets, so snapshots can’t be saved.' }, { status: 503 });
const failed = (label: string, err: unknown) => {
  console.error(`proforma snapshot ${label} failed`, err);
  return NextResponse.json({ error: 'Google Sheets didn’t answer. Try again in a moment.' }, { status: 502 });
};

export async function POST(req: NextRequest) {
  const denied = await requireSession();
  if (denied) return denied;
  const off = await requireFeature('proforma');
  if (off) return off;
  const ref = scenarioRef(await jsonBody(req));
  if (!ref) return badInput('Invalid scenario.');
  if (!sheetsReady()) return notConnected();
  try {
    bust(PROFORMA_CACHE_KEY);
    const data = await loadProforma();
    const m = data.proforma;
    if (!m || m.code !== ref.code || !m.scenarioName || snapshotKey(m.code, m.scenarioName) !== snapshotKey(ref.code, ref.name)) {
      return NextResponse.json({ error: `The model isn’t on ${ref.name} any more (it’s on ${m?.project || m?.code || 'another project'}${m?.scenarioName ? `, ${m.scenarioName}` : ''}). Nothing was saved.` }, { status: 409 });
    }
    if (!m.settled) return NextResponse.json({ error: 'The model is still recalculating. Try again in a few seconds.' }, { status: 409 });
    const session = await auth();
    const snap = liveSnapshot(data, session?.user?.email ?? '');
    if (!snap) return NextResponse.json({ error: 'There are no results in the model to save.' }, { status: 409 });
    await saveSnapshot(snap);
    bust(PROFORMA_CACHE_KEY);
    return NextResponse.json({ ok: true, savedAt: snap.savedAt });
  } catch (err) {
    if (err instanceof SnapshotError) return NextResponse.json({ error: err.message }, { status: 409 });
    return failed('save', err);
  }
}

export async function DELETE(req: NextRequest) {
  const denied = await requireSession();
  if (denied) return denied;
  const off = await requireFeature('proforma');
  if (off) return off;
  const b = await jsonBody(req);
  const ref = scenarioRef(b);
  const savedAt = b && typeof b.savedAt === 'string' && b.savedAt.length <= 40 ? b.savedAt : '';
  if (!ref || !savedAt) return badInput('Invalid snapshot.');
  if (!sheetsReady()) return notConnected();
  try {
    const removed = await deleteSnapshot(ref.code, ref.name, savedAt);
    bust(PROFORMA_CACHE_KEY);
    if (!removed) return NextResponse.json({ error: 'That snapshot was changed or removed meanwhile. The list has been reloaded.' }, { status: 409 });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return failed('delete', err);
  }
}
