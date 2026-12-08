import { NextResponse } from 'next/server';
import { auth } from '@/auth';
import type { AccessRule } from '../types';
import { GUEST_DENIED_MESSAGE, isStaffEmail } from '../staff';
import { projectVisible } from '../rules';
import { loadAccessRules } from './access';
import { loadProjects } from './zohoProjects';

// Invited guests (Dec 8, 2026): people outside the staff domain whom an admin
// put on the Settings access list. Staff keep today's behaviour (the project
// list is filtered in the browser). For guests the server enforces it too:
//  - proxy.ts lets a guest reach only the read routes in GUEST_API (lib/staff.ts);
//    every other API route and every write answers 403.
//  - those routes call guestProjects / guestProjectDenied, which re-read the
//    Access tab on every request, so removing a guest's row cuts them off
//    within 30 seconds, even though their sign-in cookie lasts 30 days. No row, or a sheet
//    that doesn't answer, means nothing (fail closed — unlike staff, whose
//    missing row still means everything).

// Guests re-read the Access tab at most every 30 seconds per server instance,
// to spare the Sheets quota. A failed read is not cached and counts as no row.
let rowsCache: { at: number; rows: AccessRule[] } | null = null;
async function guestRows(): Promise<AccessRule[]> {
  if (rowsCache && Date.now() - rowsCache.at < 30_000) return rowsCache.rows;
  try {
    const { rows } = await loadAccessRules();
    rowsCache = { at: Date.now(), rows };
    return rows;
  } catch {
    return [];
  }
}

type Who = { guest: false } | { guest: true; email: string; rule: AccessRule | null };

/** Is the signed-in user a guest, and if so, their Access row (null = none, or the sheet failed). */
export async function guestInfo(): Promise<Who> {
  const session = await auth();
  const email = String(session?.user?.email || '').toLowerCase();
  if (!email || isStaffEmail(email)) return { guest: false };
  const rows = await guestRows();
  return { guest: true, email, rule: rows.find((r) => r.email.toLowerCase() === email) || null };
}

const denied = () => NextResponse.json({ error: 'forbidden', message: GUEST_DENIED_MESSAGE }, { status: 403 });

/** For a project-scoped route: 403 when the requester is a guest who can't see this project. */
export async function guestProjectDenied(projectId: string): Promise<NextResponse | null> {
  const who = await guestInfo();
  if (!who.guest) return null;
  if (!who.rule) return denied();
  // Fail closed: if the project list can't load, the guest is refused.
  const rows = await loadProjects().then((r) => r.rows).catch(() => null);
  if (!rows) return denied();
  const p = rows.find((x) => x.id === projectId);
  return p && projectVisible(p, who.rule) ? null : denied();
}

/** For the project list: a guest gets only their visible projects (none without a row). */
export function filterForGuest<T extends Parameters<typeof projectVisible>[0]>(who: Who, rows: T[]): T[] {
  if (!who.guest) return rows;
  if (!who.rule) return [];
  return rows.filter((p) => projectVisible(p, who.rule));
}
