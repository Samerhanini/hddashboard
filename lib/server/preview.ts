import { NextResponse } from 'next/server';
import { headers } from 'next/headers';
import { auth } from '@/auth';
import { canManageAccessRole, loadAccessRules, roleFor } from './access';

// Preview as (Dec 7, 2026): while a Super Admin or Admin previews the
// dashboard as someone on the access list, the browser sends that person's
// email in this header on every read. Routes whose answer depends on who is
// asking (the Home task list, feature checks) answer as that person — but
// only after checking here that the real, signed-in requester is a Super
// Admin or Admin. proxy.ts refuses any write that carries the header, so a
// preview can never change anything.
export const PREVIEW_HEADER = 'x-preview-as';

export type Identity = { email: string; name: string; previewing: boolean };

/**
 * Who a read should answer for: the signed-in user, or — when the preview
 * header is present and the signed-in user is an admin — the previewed
 * person (name from their Access row). A preview header from anyone else is a
 * 403, never a silent fallback.
 */
export async function readIdentity(): Promise<Identity | NextResponse> {
  const session = await auth();
  const email = session?.user?.email || '';
  if (!email) return NextResponse.json({ error: 'Your session has ended. Reload the page to sign in again.' }, { status: 401 });
  const self: Identity = { email, name: session?.user?.name || '', previewing: false };
  const want = ((await headers()).get(PREVIEW_HEADER) || '').trim().toLowerCase();
  if (!want || want === email.toLowerCase()) return self;
  const { rows } = await loadAccessRules();
  if (!canManageAccessRole(roleFor(email, rows))) {
    return NextResponse.json({ error: 'Only Super Admins and Admins can preview as someone else.' }, { status: 403 });
  }
  const row = rows.find((r) => r.email.toLowerCase() === want);
  if (!row) return NextResponse.json({ error: 'That person isn’t on the access list.' }, { status: 404 });
  return { email: row.email, name: row.name || row.email.split('@')[0], previewing: true };
}
