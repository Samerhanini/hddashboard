import type { AccessLevel, AccessRule, ApiRows } from '../types';
import { ADMIN_EMAIL, canEditRole, canManageAccessRole, guestRole, normalizeRole } from '../types';
import { isStaffEmail } from '../staff';
import { matrixValuesAppend, matrixValuesGet, matrixValuesUpdate, sheetsReady } from './googleSheets';

// Access rules for the Settings page, stored in the "Access" tab of the Project
// Roles Matrix sheet (the service account is an Editor on the sheet).
// Columns (header-driven, case-insensitive): Email, Name, Departments, Projects, Role.
// One row per person. Departments is a comma-separated list of department codes
// (HD, HDO, UC, BS, BSO, HC, OP); Projects is a comma-separated list of project
// names as shown on the tiles. A person with no row sees everything (fail open);
// a row restricts them to the listed departments plus the listed projects.
// Role is one of Super Admin / Admin / Manager / Associate / Intern (blank
// reads as Manager); it decides what the row's restrictions mean — see
// ACCESS_LEVELS in lib/types.ts and projectVisible in lib/rules.ts.
// Invited guests (emails outside the staff domain, Dec 8, 2026): a row is what
// lets them sign in at all, and their Role reads through guestRole — blank is
// Intern, never Admin/Super Admin (see lib/staff.ts, lib/server/guest.ts).

const TAB = 'Access';
const HEADER = ['Email', 'Name', 'Departments', 'Projects', 'Role'];

export async function loadAccessRules(): Promise<ApiRows<AccessRule>> {
  if (!sheetsReady()) throw new Error('GOOGLE_SERVICE_ACCOUNT_JSON is not set.');
  const values = await matrixValuesGet(`${TAB}!A1:E500`);
  if (!values.length) return { rows: [], source: 'live' as const };
  const head = values[0].map((h) => String(h ?? '').trim().toLowerCase());
  const col = (name: string) => head.indexOf(name);
  const pick = (r: unknown[], name: string): string => {
    const i = col(name);
    return i >= 0 && r[i] != null ? String(r[i]).trim() : '';
  };
  const rows: AccessRule[] = [];
  for (const [n, row] of values.slice(1).entries()) {
    const r = Array.isArray(row) ? row : [];
    const email = pick(r, 'email');
    if (!email) continue;
    rows.push({
      id: String(n + 2),
      email,
      name: pick(r, 'name'),
      departments: pick(r, 'departments'),
      projects: pick(r, 'projects'),
      role: isStaffEmail(email) ? normalizeRole(pick(r, 'role')) : guestRole(pick(r, 'role')),
    });
  }
  return { rows, source: 'live' as const };
}

/** Save (upsert by email, case-insensitive) one person's access rule. */
export async function saveAccessRule(email: string, name: string, departments: string, projects: string, role: AccessLevel): Promise<void> {
  if (!sheetsReady()) throw new Error('GOOGLE_SERVICE_ACCOUNT_JSON is not set.');
  const values = await matrixValuesGet(`${TAB}!A1:E500`);
  if (!values.length) {
    await matrixValuesUpdate(`${TAB}!A1:E1`, [HEADER]);
  }
  const head = (values.length ? values[0] : HEADER).map((h) => String(h ?? '').trim().toLowerCase());
  const col = (name: string) => head.indexOf(name);
  // Self-heal: an Access tab created before the Role column (Dec 5, 2026) has
  // no Role header, so the loader would never see the saved roles. Rewrite
  // the header row with the full set when Role is missing.
  if (col('role') < 0) {
    await matrixValuesUpdate(`${TAB}!A1:E1`, [HEADER]);
  }
  const pick = (r: unknown[], name: string): string => {
    const i = col(name);
    return i >= 0 && r[i] != null ? String(r[i]).trim() : '';
  };
  const want = email.trim().toLowerCase();
  for (const [n, row] of values.slice(1).entries()) {
    const r = Array.isArray(row) ? row : [];
    if (pick(r, 'email').toLowerCase() !== want) continue;
    const sheetRow = n + 2;
    await matrixValuesUpdate(`${TAB}!A${sheetRow}:E${sheetRow}`, [[email.trim(), name, departments, projects, role]]);
    return;
  }
  await matrixValuesAppend(`${TAB}!A1:E1`, [[email.trim(), name, departments, projects, role]]);
}

/** The requester's access level: Samer is Super Admin by email; anyone else by their row. Null = no row (fail open). */
export function roleFor(email: string | undefined | null, rows: AccessRule[]): AccessLevel | null {
  if ((email || '').toLowerCase() === ADMIN_EMAIL) return 'super-admin';
  const mine = rows.find((r) => r.email.toLowerCase() === (email || '').toLowerCase());
  return mine ? mine.role : null;
}

// canEditRole / canManageAccessRole live in lib/types.ts (pure, so the client
// can use them too); this module re-exports them for the API routes.
export { canEditRole, canManageAccessRole };

/** Server-side edit check for the write routes: loads the requester's rule. */
export async function canEditForEmail(email: string | undefined | null): Promise<boolean> {
  const { rows } = await loadAccessRules().catch(() => ({ rows: [] as AccessRule[] }));
  return canEditRole(roleFor(email, rows));
}

/**
 * Can the requester save this rule? The Super Admin can save anything. An Admin
 * can save anything except the Super Admin's row, and can't promote anyone to
 * Admin (or Super Admin) — promoting means the new role is admin/super-admin
 * while the row's current role isn't already that level.
 */
export function canSaveAccessRule(requesterRole: AccessLevel | null, targetRole: AccessLevel | null, newRole: AccessLevel): { ok: true } | { ok: false; message: string } {
  if (requesterRole === 'super-admin') return { ok: true };
  if (requesterRole !== 'admin') return { ok: false, message: 'Only Super Admins and Admins can change access.' };
  if (targetRole === 'super-admin') return { ok: false, message: 'Admins can’t change the Super Admin.' };
  if ((newRole === 'admin' && targetRole !== 'admin') || newRole === 'super-admin') {
    return { ok: false, message: 'Admins can’t add new Admins.' };
  }
  return { ok: true };
}
