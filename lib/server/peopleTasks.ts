import { ADMIN_EMAIL, type AccessLevel, type MyTaskRow, type SanadTaskRow } from '../types';
import { loadAccessRules, roleFor } from './access';
import { loadMyTasks } from './myTasks';
import { loadMySanadTasks } from './sanad';

// Home "show tasks for" picker (Dec 8, 2026). Anyone can pick a person on the
// access list and see that person's open tasks (Zoho + Sanad), but only:
// - all of them, when the viewer's access level is higher than theirs (e.g. an
//   Admin looking at a Manager), or when it is the viewer themself;
// - otherwise, only the ones in projects and meetings the two share: Zoho
//   projects where the viewer has open tasks too, and Sanad projects or
//   meetings (same Source) where the viewer has tasks too.
// So a lower level never sees a higher level's tasks beyond what they share.
// Enforced here on the server; the browser only gets the filtered list.

const RANK: Record<AccessLevel, number> = { 'super-admin': 4, admin: 3, manager: 2, associate: 1, intern: 0 };
/** No Access row reads as Manager, the same as a blank role. */
const rankOf = (email: string, rows: Parameters<typeof roleFor>[1]) => RANK[roleFor(email, rows) || 'manager'];

export type PersonOption = { email: string; name: string };

export async function loadPeopleOptions(viewerEmail: string): Promise<PersonOption[]> {
  const { rows } = await loadAccessRules();
  const me = viewerEmail.toLowerCase();
  const out = rows
    .filter((r) => r.email && r.email.toLowerCase() !== me)
    .map((r) => ({ email: r.email.toLowerCase(), name: r.name || r.email.split('@')[0] }));
  if (me !== ADMIN_EMAIL && !out.some((p) => p.email === ADMIN_EMAIL)) out.push({ email: ADMIN_EMAIL, name: 'Samer Hanini' });
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

export async function loadPersonTasks(
  viewer: { email: string; name: string },
  targetEmail: string,
): Promise<{ name: string; scope: 'all' | 'shared'; zoho: MyTaskRow[]; sanad: SanadTaskRow[] } | null> {
  const { rows } = await loadAccessRules();
  const t = targetEmail.trim().toLowerCase();
  const row = rows.find((r) => r.email.toLowerCase() === t);
  if (!row && t !== ADMIN_EMAIL) return null;
  const name = row?.name || (t === ADMIN_EMAIL ? 'Samer Hanini' : t.split('@')[0]);
  const self = t === viewer.email.toLowerCase();
  const all = self || rankOf(viewer.email, rows) > rankOf(t, rows);

  const [zoho, sanad] = await Promise.all([
    loadMyTasks(t, name).then((r) => r.rows),
    loadMySanadTasks(t, name).then((r) => r.rows).catch(() => [] as SanadTaskRow[]),
  ]);
  if (all) return { name, scope: 'all', zoho, sanad };

  const [vz, vs] = await Promise.all([
    loadMyTasks(viewer.email, viewer.name).then((r) => r.rows).catch(() => [] as MyTaskRow[]),
    loadMySanadTasks(viewer.email, viewer.name).then((r) => r.rows).catch(() => [] as SanadTaskRow[]),
  ]);
  const zProjects = new Set(vz.map((x) => x.project_id));
  const sProjects = new Set(vs.filter((x) => x.project).map((x) => `${x.hub}|${x.project}`.toLowerCase()));
  const meetings = new Set(vs.map((x) => x.source.trim().toLowerCase()).filter((s) => s.startsWith('meeting:')));
  return {
    name,
    scope: 'shared',
    zoho: zoho.filter((x) => zProjects.has(x.project_id)),
    sanad: sanad.filter(
      (x) => (x.project && sProjects.has(`${x.hub}|${x.project}`.toLowerCase())) || meetings.has(x.source.trim().toLowerCase()),
    ),
  };
}
