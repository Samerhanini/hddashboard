import { NextResponse, type NextRequest } from 'next/server';
import { auth } from '@/auth';
import { canEditForEmail } from '@/lib/server/access';
import { hdCodeRoot, LEGAL_DOC_KINDS, loadSavedLegalDocs, pruneTrashedRows, repairShiftedRows, saveLegalDoc, type LegalDocKind } from '@/lib/server/legalSaved';
import { DRIVE_SCOPE } from '@/auth';
import { hasScope, userGoogleAccess } from '@/lib/server/userGoogle';
import { badInput } from '@/lib/server/respond';
import { requireSession } from '@/lib/server/session';

// Saved legal documents: the "Legal" tab of the Project Roles
// Matrix sheet, indexed by the project name and/or property string the form
// filed them under. GET filters by exact project and/or property (?project=
// &property=); POST creates the Google Doc + PDF in Drive and indexes them.
// Read-only levels (Associate, Intern) can't save — same rule as the other
// write routes. Reads are never cached, so a save shows on the next load.

export async function GET(req: NextRequest) {
  const denied = await requireSession();
  if (denied) return denied;
  try {
    // Move any row that landed in the wrong columns back to A:K (one sheet read when none did).
    await repairShiftedRows().catch((err) => console.warn('legal saved: shifted-row repair failed', err instanceof Error ? err.message : err));
    const { rows } = await loadSavedLegalDocs();
    const project = (req.nextUrl.searchParams.get('project') || '').trim().toLowerCase();
    const property = (req.nextUrl.searchParams.get('property') || '').trim().toLowerCase();
    let filtered = rows.filter((r) => {
      if (project && r.project.trim().toLowerCase() !== project) return false;
      if (property && r.property.trim().toLowerCase() !== property) return false;
      return true;
    });
    // Rows whose Google Doc is in Drive's trash are cleared and left out (checked
    // with the viewer's own Drive access, then the service account).
    try {
      const google = await userGoogleAccess();
      const userToken = hasScope(google, DRIVE_SCOPE) ? google!.token : undefined;
      const cleared = await pruneTrashedRows(filtered, userToken);
      if (cleared.size) filtered = filtered.filter((r) => !cleared.has(r.id));
    } catch (err) {
      console.warn('legal saved: trashed-row check failed', err instanceof Error ? err.message : err);
    }
    return NextResponse.json({ rows: filtered, source: 'live' }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    console.error('legal saved load failed', err);
    return NextResponse.json({ error: 'failed', message: 'Google Sheets didn’t answer. Try again in a moment.' }, { status: 502 });
  }
}

const str = (v: unknown, max: number): v is string => typeof v === 'string' && v.length <= max;

/** The form's values for connected fields: up to 80 {key,label,value}, bad entries dropped. */
function cleanFields(v: unknown): { key: string; label: string; value: string }[] {
  if (!Array.isArray(v)) return [];
  return v.slice(0, 80).filter((f) => f && str(f.key, 100) && str(f.label, 200) && str(f.value, 2000))
    .map((f) => ({ key: f.key, label: f.label, value: f.value }));
}

export async function POST(req: NextRequest) {
  const denied = await requireSession();
  if (denied) return denied;
  // Read-only levels (Associate, Intern) can't save documents to Drive.
  const session = await auth();
  if (!(await canEditForEmail(session?.user?.email))) {
    return NextResponse.json({ error: 'forbidden', message: 'Your access level is read-only.' }, { status: 403 });
  }
  let b: Record<string, unknown> | null = null;
  try { const j = await req.json(); b = j && typeof j === 'object' ? j : null; } catch { b = null; }
  if (!b || !str(b.kind, 20) || !LEGAL_DOC_KINDS.includes(String(b.kind) as LegalDocKind)
    || !str(b.projectName, 200) || !str(b.property, 300) || !str(b.parties, 500)
    || !str(b.plainText, 50000) || !(b.plainText as string).trim()
    || (b.html !== undefined && !str(b.html, 1_000_000))
    || (!((b.projectName as string) || '').trim() && !((b.property as string) || '').trim())) {
    return badInput('Invalid legal document — fill in Project Name or Property address first.');
  }
  try {
    // Save as the signed-in person when their sign-in granted Drive.
    const google = await userGoogleAccess();
    const userToken = hasScope(google, DRIVE_SCOPE) ? google!.token : undefined;
    const { row, sheetWarning, savedIn, folderUrl } = await saveLegalDoc(
      {
        kind: String(b.kind) as LegalDocKind,
        projectName: (b.projectName as string).trim(),
        property: (b.property as string).trim(),
        plainText: b.plainText as string,
        parties: (b.parties as string).trim(),
        html: typeof b.html === 'string' && b.html.trim() ? b.html : undefined,
        fields: cleanFields(b.fields),
      },
      (session?.user?.email || '').trim(),
      userToken,
    );
    return NextResponse.json({ ok: true, row, sheetWarning, savedIn, folderUrl, driveSignIn: !userToken && !!hdCodeRoot(row.project) });
  } catch (err) {
    console.error('legal saved save failed', err);
    return NextResponse.json({ error: 'failed', message: err instanceof Error ? err.message : 'Google Drive didn’t answer. The document may or may not have been saved; check the “Hanini Hub — Legal Documents” folder before trying again.' }, { status: 502 });
  }
}
