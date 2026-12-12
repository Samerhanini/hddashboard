// Matching and grouping rules ported from reference/ui.js. CLAUDE.md says to keep these exactly,
// so each function notes the original it comes from. Shared by the browser and the API routes.

import { tier1Of } from './departments';
import type { AccessRule, Dept, LegalDocDept, ProjectRow, QbArRow, QbContractRow, QbOwnerContractRow, QbSalesRow } from './types';

/** Series colours (dash.colors in the original; --series-* in globals.css). */
/** Series colors as CSS variables (defined in globals.css), so they follow the light/dark theme. */
export const COLORS = ['var(--series-0)', 'var(--series-1)', 'var(--series-2)', 'var(--series-3)', 'var(--series-4)', 'var(--series-5)'];

/** ptInDept: a project belongs to a department by its name prefix (HD..., UC..., BS...). */
export function inDept(name: string, dept: string): boolean {
  const o = deptOf(name);
  if (o) return o === dept;
  return String(name || '').toUpperCase().startsWith(dept);
}

/** ptBldgOf: building key used to find meeting notes. "HD609BRO-..." -> "609"; "HD12Main-..." -> "12 Main". */
export function bldgOf(name: string): string {
  const seg = String(name || '').slice(2).replace(/^[-\s]+/, '').split('-')[0];
  const m = seg.match(/^(\d+)([A-Za-z]*)/);
  let v: string;
  if (m && m[1].length >= 3) v = m[1];
  else if (m) v = m[1] + ' ' + (m[2].charAt(0).toUpperCase() + m[2].slice(1, 4).toLowerCase());
  else v = seg;
  v = String(v).replace(/[^A-Za-z0-9 ]/g, '').trim().slice(0, 30);
  return v.length >= 2 ? v : 'none';
}

/** Building key of a Sanad project name, in the form bldgOf() gives a Zoho name
 *  ("744 Broad" -> "744", "24 Commerce" -> "24 Comm", "Rust Mall" -> "RUSTMALL"). Client-safe copy of lib/server/sanad.ts sanadBldg. */
export function sanadBldgOf(project: string): string {
  const s = String(project || '').trim();
  if (!s) return '';
  // A Zoho project name ("HD24COMM-Main"), written by the Notes view since Dec 9: same key as bldgOf().
  if (/^[A-Z]{2,3}\d/.test(s) || /^[A-Z]{2}-/.test(s)) return bldgOf(s);
  const m = s.match(/^(\d+)\s*([A-Za-z]*)/);
  if (m && m[1].length >= 3) return m[1];
  if (m) return m[1] + ' ' + (m[2].charAt(0).toUpperCase() + m[2].slice(1, 4).toLowerCase());
  return s.replace(/\([^)]*\)/g, '').replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 30);
}

/** Tile display: project names longer than ~14 characters are shortened with an ellipsis (the full name stays in the tile's hover text). */
export function shortName(name: string, max = 14): string {
  const s = String(name || '');
  return s.length > max ? s.slice(0, max) + '…' : s;
}

/** ptBadge: up to three letters/digits after the department prefix, for the tile badge. */
/** Badge letters for a department: opportunities read HO / BO. */
export function deptBadgeLabel(d: Dept): string {
  if (d === 'HDO') return 'HO';
  if (d === 'BSO') return 'BO';
  return d;
}

/** Opportunities departments render their badges inverted (wireframe). */
export function deptBadgeInverted(d: Dept): boolean {
  return d === 'HDO' || d === 'BSO';
}

export function projectBadge(name: string, dept: string): string {
  // OP tiles show the department letters (SM, HD, UC, ...) instead of "J26".
  if (dept === 'OP') {
    const parts = j26Parts(name);
    if (parts) return parts.dept;
  }
  let s = String(name || '');
  // Override-filed projects (e.g. HD111MAI-SCH under HDO) don't start with
  // the department code, so strip the leading letters instead of slicing.
  if (s.toUpperCase().startsWith(String(dept).toUpperCase())) s = s.slice(dept.length);
  else s = s.replace(/^[A-Za-z]+/, '');
  s = s.replace(/^[-\s]+/, '');
  s = s.replace(/[^A-Za-z0-9]/g, '').slice(0, 3).toUpperCase();
  return s || dept;
}

export type Which = 'visible' | 'hidden' | 'all';

/** Projects filed under a different department than their name prefix (e.g. HD-AlHaffar lives under Hanini Consulting). Keyed by uppercased project name. */
export const DEPT_OVERRIDES: Record<string, Dept> = {
  'HD-ALHAFFAR': 'HC',
  'HD111MAI-SCH': 'HDO',
  'HDRUSTMALL-MAIN': 'HDO',
  // BS - Opportunities: the 7 On Hold Brick Studios projects (Samer, Nov 27, 2026).
  'BS8AHRAM-J01-CDS': 'BSO',
  'BS46WKIN-J03-ENT': 'BSO',
  'BS77UNIV-J03-INT': 'BSO',
  'BS105W55-J01-CDS': 'BSO',
  'BS153HAL-J00-CDS-BASE BUILDING': 'BSO',
  'BS707BRO-J00-CDS-BASE BUILDING': 'BSO',
  'BSTLEBRO-J01-CDS': 'BSO',
};

/** Department a project belongs to: an override first, then the J26 rule (all "-J26-" projects live under OP), else its name prefix. */
export function deptOf(name: string): Dept | null {
  const o = DEPT_OVERRIDES[String(name || '').toUpperCase()];
  if (o) return o;
  if (String(name || '').toUpperCase().includes('-J26-')) return 'OP';
  return null;
}

/** Effective department of a project row: the server-set override (from the Project sheet) wins, else the name rule. */
export function rowDept(p: ProjectRow): Dept | null {
  if (p.dept) return p.dept;
  return deptOf(p.name);
}

/** True when the project is an Opportunity (HDO or BSO department). */
export function isOpportunityProject(p: ProjectRow): boolean {
  const d = rowDept(p);
  return d === 'HDO' || d === 'BSO';
}

/** "SM-J26-Weekly Meeting Agenda" -> { dept: 'SM', label: 'Weekly Meeting Agenda' }; null when the name has no "-J26-". */
export function j26Parts(name: string): { dept: string; label: string } | null {
  const m = String(name || '').match(/^([A-Za-z]+)-J26-(.+)$/i);
  if (!m) return null;
  return { dept: m[1].toUpperCase(), label: m[2].trim() };
}

/** Tile title: OP projects show the text after J26 in full; everything else keeps the 14-character short name. */
export function tileTitle(name: string, dept: string): string {
  if (dept === 'OP') {
    const parts = j26Parts(name);
    if (parts && parts.label) return parts.label;
  }
  return shortName(name);
}

/** Home department of a project ignoring the J26 → OP rule: the department it came from (override, else name prefix; null when it has none). Used to color-code OP tiles. */
export function homeDeptOf(name: string): Dept | null {
  const o = DEPT_OVERRIDES[String(name || '').toUpperCase()];
  if (o) return o;
  const u = String(name || '').toUpperCase();
  for (const d of ['HD', 'UC', 'BS', 'HC'] as Dept[]) if (u.startsWith(d)) return d;
  return null;
}

/** Distinct portfolios present in the rows (non-empty, A–Z). From the Project sheet's Portfolio column. */
/** The four fixed portfolio buttons, and the CRM portfolio values each one matches. BS merges Kirk and JK into one button. */
export const PORTFOLIO_BUTTONS: { key: string; label: string; values: string[] }[] = [
  { key: 'HG', label: 'HG', values: ['HG'] },
  { key: 'AX', label: 'AX', values: ['Axria'] },
  { key: 'HR', label: 'HR', values: ['Halray'] },
];
// BS (Kirk + JK) has no button — those projects show under All (Dec 4, 2026).

/** The portfolio buttons shown on the Properties page (SK section): the values Samer marked on the
 *  Properties tab of the Roles Matrix sheet. Each button matches that exact sheet value. */
export const SK_PORTFOLIO_BUTTONS: { key: string; label: string; values: string[] }[] = [
  { key: 'HG', label: 'HG', values: ['HG'] },
  { key: 'HR', label: 'HR', values: ['HR'] },
  { key: '3D', label: '3D', values: ['3D'] },
];

/** True when the row belongs to the selected portfolio button (null = all portfolios). */
export function portfolioMatches(p: ProjectRow, portfolio: string | null): boolean {
  if (!portfolio) return true;
  const group = PORTFOLIO_BUTTONS.find((b) => b.key === portfolio);
  const values = group ? group.values : [portfolio];
  return values.includes((p.portfolio || '').trim());
}

/** ptInDept for a project row (honours the sheet override). */
export function rowInDept(p: ProjectRow, dept: string): boolean {
  const o = rowDept(p);
  if (o) return o === dept;
  return String(p.name || '').toUpperCase().startsWith(dept);
}

/** ptDeptProjects: projects of a department, excluding Completed/Cancelled, natural sort by name. */
export function deptProjects(projects: ProjectRow[], dept: Dept, hidden: Set<string>, which: Which = 'visible'): ProjectRow[] {
  return projects
    .filter((p) => rowInDept(p, dept) && p.status !== 'Completed' && p.status !== 'Cancelled' && (which === 'all' ? true : which === 'hidden' ? hidden.has(p.id) : !hidden.has(p.id)))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
}

/** ptFirstProject: first visible project of a department, or the first one at all if every project is hidden. */
export function firstProject(projects: ProjectRow[], dept: Dept, hidden: Set<string>): string | null {
  const vis = deptProjects(projects, dept, hidden, 'visible');
  const list = vis.length ? vis : deptProjects(projects, dept, hidden, 'all');
  return list.length ? list[0].id : null;
}

/** Access tiers (Dec 4, 2026): Tier 1 sections. A section covers one or more
 *  Zoho departments; Dev includes HD's Opportunities and Design includes
 *  BS's. Opps is Operations (the OP / J26 projects). Home is the welcome
 *  screen and Asset is the AppFolio properties page — neither has a Zoho
 *  department. */
export type SectionKey = 'home' | 'dev' | 'design' | 'build' | 'venture' | 'opps' | 'asset';
export const TIER1_SECTIONS: { key: SectionKey; label: string; desc: string; depts: Dept[]; color: string }[] = [
  { key: 'home', label: 'Home', desc: 'Home — your tasks and welcome screen', depts: [], color: '#2f6fbd' },
  { key: 'dev', label: 'HD', desc: 'HD — Development projects and Opportunities', depts: ['HD', 'HDO'], color: 'var(--dept-hd)' },
  { key: 'design', label: 'BS', desc: 'BS — Design projects and Opportunities', depts: ['BS', 'BSO'], color: 'var(--dept-bs)' },
  { key: 'build', label: 'UC', desc: 'UC — Construction projects', depts: ['UC'], color: 'var(--dept-uc)' },
  { key: 'asset', label: 'SK', desc: 'SK — Properties (AppFolio)', depts: [], color: '#800020' },
  { key: 'venture', label: 'VN', desc: 'VN — Ventures (Al Haffar and others)', depts: ['HC'], color: 'var(--dept-hd)' },
  { key: 'opps', label: 'OP', desc: 'OP — Operations (J26 projects)', depts: ['OP'], color: 'var(--dept-op)' },
];

/** The Tier 1 section a Zoho department belongs to. */
export function sectionForDept(d: Dept): SectionKey {
  if (d === 'BS' || d === 'BSO') return 'design';
  if (d === 'UC') return 'build';
  if (d === 'HC') return 'venture';
  if (d === 'OP') return 'opps';
  return 'dev';
}

/** Accent color per Legal department (for the 20px toggle squares). */
export const LEGAL_DEPT_COLORS: Record<LegalDocDept, string> = {
  HD: 'var(--dept-hd)', BS: 'var(--dept-bs)', UC: 'var(--dept-uc)', SK: '#800020', VN: 'var(--dept-hd)', OP: 'var(--dept-op)',
};

/** The primary department of a family: Opportunities fold into their parent (HDO → HD, BSO → BS). */
export function primaryDept(d: Dept): Dept {
  if (d === 'HDO') return 'HD';
  if (d === 'BSO') return 'BS';
  return d;
}

/** The Legal department a project belongs to (Dec 5, 2026): the project's
 * effective department folded to its family, HC → VN (Ventures). Null = no
 * Legal department (a project with no department) — show every document. OP joined Dec 9, 2026. */
export function legalDeptForRowDept(d: Dept | null): LegalDocDept | null {
  if (!d) return null;
  const p = primaryDept(d);
  if (p === 'HD') return 'HD';
  if (p === 'BS') return 'BS';
  if (p === 'UC') return 'UC';
  if (p === 'HC') return 'VN';
  if (p === 'SK') return 'SK';
  if (p === 'OP') return 'OP';
  return null;
}

/** The Legal department of a project row. rowDept is null for ordinary
 * projects (no sheet override, no DEPT_OVERRIDES entry), so fall back to the
 * name prefix — the same fallback rowInDept uses everywhere else. Without
 * this the project Legal tab never filtered at all (Dec 5, 2026). */
export function legalDeptForProject(p: ProjectRow | null): LegalDocDept | null {
  if (!p) return null;
  const d = rowDept(p);
  if (d) return legalDeptForRowDept(d);
  const n = String(p.name || '').toUpperCase();
  if (n.startsWith('HD')) return 'HD';
  if (n.startsWith('BS')) return 'BS';
  if (n.startsWith('UC')) return 'UC';
  if (n.startsWith('HC')) return 'VN';
  if (n.startsWith('SK')) return 'SK';
  return null;
}

/** Departments shown together under one Tier 1 section. */
export function deptFamily(dept: Dept): Dept[] {
  if (dept === 'HD') return ['HD', 'HDO'];
  if (dept === 'BS') return ['BS', 'BSO'];
  return [dept];
}

/** deptProjects over a department family (HD includes HDO, BS includes BSO). */
export function deptFamilyProjects(projects: ProjectRow[], dept: Dept, hidden: Set<string>, which: Which = 'visible'): ProjectRow[] {
  const fam = deptFamily(dept);
  return projects
    .filter((p) => fam.some((d) => rowInDept(p, d)) && p.status !== 'Completed' && p.status !== 'Cancelled' && (which === 'all' ? true : which === 'hidden' ? hidden.has(p.id) : !hidden.has(p.id)))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
}

/** First visible project of a department family, or the first one at all if every project is hidden. */
export function firstFamilyProject(projects: ProjectRow[], dept: Dept, hidden: Set<string>): string | null {
  const vis = deptFamilyProjects(projects, dept, hidden, 'visible');
  const list = vis.length ? vis : deptFamilyProjects(projects, dept, hidden, 'all');
  return list.length ? list[0].id : null;
}

/** Access rules (Settings page): whether a project is visible to a user with this rule.
 * No rule means everything is visible (fail open). A rule lists Tier 1 departments (all
 * their projects are visible: HD includes HD Opportunities, BS includes BS Opportunities,
 * VN opens the HC (Ventures) projects) plus extra projects by name or Zoho ID; "All" in
 * either list means everything; SK is the Properties page and is checked by
 * canSeeProperties below, not here (no Zoho project carries department SK). */
export function projectVisible(p: ProjectRow, rule: AccessRule | null): boolean {
  if (!rule) return true;
  // Access level decides what the row's restrictions mean (Dec 5, 2026).
  if (rule.role === 'super-admin' || rule.role === 'admin') return true;
  const split = (s: string) => String(s || '').split(',').map((x) => x.trim()).filter(Boolean);
  const projs = split(rule.projects).map((x) => x.toUpperCase());
  // Interns see only their listed projects — ticked departments open nothing.
  if (rule.role === 'intern') {
    if (projs.includes('ALL')) return true;
    const name = String(p.name || '').toUpperCase();
    return projs.includes(name) || projs.includes(String(p.id || '').toUpperCase());
  }
  const depts = split(rule.departments).map((d) => d.toUpperCase());
  if (depts.includes('ALL') || projs.includes('ALL')) return true;
  // Ticks are Tier 1 departments (lib/departments.ts); older rows may still hold
  // HDO / BSO / HC, which count as HD / BS / VN. A project's department is its
  // override, else its name prefix (rowDept alone is null for ordinary projects,
  // so before Dec 9, 2026 a department tick opened only overridden projects).
  const ticked = new Set(depts.map((d) => tier1Of(d) || d));
  const d = tier1Of(rowDept(p) || homeDeptOf(p.name));
  if (d && ticked.has(d)) return true;
  const name = String(p.name || '').toUpperCase();
  if (projs.includes(name) || projs.includes(String(p.id || '').toUpperCase())) return true;
  return false;
}

/** Whether a user with this access rule may open the Properties (SK) page.
 * No rule means yes (fail open); Super Admin / Admin always yes; otherwise
 * only when the SK department is ticked (or "All"). The Properties page is
 * not a project list, so an SK tick opens it at every level, Interns included. */
export function canSeeProperties(rule: AccessRule | null): boolean {
  if (!rule) return true;
  if (rule.role === 'super-admin' || rule.role === 'admin') return true;
  const split = (s: string) => String(s || '').split(',').map((x) => x.trim().toUpperCase()).filter(Boolean);
  const depts = split(rule.departments);
  const projs = split(rule.projects);
  return depts.includes('ALL') || projs.includes('ALL') || depts.includes('SK');
}

/**
 * qbMatch: the QuickBooks customer row for a project. Projects are named like UC153HAL-J04-CON
 * (building 153, street HAL…, job J04). In UrbanCore's QuickBooks (checked Dec 11, 2026) jobs are
 * projects under the building's LLC: "153 Halsey Street LLC" → "153 Halsey J04 (3rd&4th Floors)";
 * buildings without jobs are a single customer ("77 University Urban Renewal LLC").
 * - With a job: the job row whose name has the building number and the job (J4 = J04).
 * - Otherwise, or when QuickBooks has no jobs at all under that building: the building's customer
 *   (building number + first 3 letters of the street), its "Total …" row when it has jobs.
 * A building that has jobs, but not this one, gives no match (its total would be other jobs' money).
 */
export function qbMatch<T extends QbSalesRow | QbArRow>(rows: T[] | null | undefined, p: ProjectRow | null | undefined): T | null {
  if (!rows || !p) return null;
  const n = String(p.name || '').toUpperCase();
  const m1 = n.match(/^[A-Z]{2}(\d+)([A-Z]*)/);
  if (!m1) return null;
  const num = m1[1], street = m1[2].slice(0, 3);
  const jm = n.match(/-J0*(\d+)\b/);
  const job = jm ? jm[1] : null;
  const numRe = new RegExp('^' + num + '\\b');
  const strip = (x: string) => x.replace(/^Total(\s+for)?\s+/i, '').trim();
  const segs = (r: T) => String(r.full_name || r.customer || '').split(':').map(strip);
  const isJob = (x: string) => /\bJ\d+\b/i.test(x);
  if (job) {
    const jobRe = new RegExp('\\bJ0*' + job + '\\b', 'i');
    const hit = rows.find((r) => !r.is_total && segs(r).some((x) => numRe.test(x)) && jobRe.test(r.customer));
    if (hit) return hit;
  }
  if (!street) return null;
  const streetRe = new RegExp('^' + num + '\\s+' + street, 'i');
  const building = rows.filter((r) => { const s = segs(r); return streetRe.test(s[0]) && s.length === 1 && !isJob(s[0]); });
  const hasJobs = rows.some((r) => { const s = segs(r); return streetRe.test(s[0]) && s.slice(1).some(isJob); });
  if (job && hasJobs) return null;
  return building.find((r) => r.is_total) || building[0] || null;
}

/** Building number, street letters (3) and job number of a project name: UC153HAL-J04-CON → 153, HAL, 4. */
export function projectBuildingJob(p: ProjectRow | null | undefined): { num: string; street: string; job: string | null } | null {
  const n = String(p?.name || '').toUpperCase();
  const m = n.match(/^[A-Z]{2}(\d+)([A-Z]{3})/);
  if (!m) return null;
  const jm = n.match(/-J0*(\d+)\b/);
  return { num: m[1], street: m[2], job: jm ? jm[1] : null };
}

/** Subcontracts of a project: same building, and the same job when the project has one (S21 ↔ J21);
 * bills with no job number count for every job at the building. When no bill carries the project's job
 * (15 State bills say S01, its project is J02), the whole building is shown. */
export function subcontractsForProject(rows: QbContractRow[] | null | undefined, p: ProjectRow | null | undefined): QbContractRow[] {
  const k = projectBuildingJob(p);
  if (!k || !rows) return [];
  const building = rows.filter((r) => r.bldg === k.num && r.street === k.street);
  if (!k.job || !building.some((r) => r.job === k.job)) return building;
  return building.filter((r) => r.job === k.job || r.job === null);
}

/** Owner contracts of a project: QuickBooks customers at the building ("153 Halsey …"), and the job when the project has one. */
export function ownerContractsForProject(rows: QbOwnerContractRow[] | null | undefined, p: ProjectRow | null | undefined): QbOwnerContractRow[] {
  const k = projectBuildingJob(p);
  if (!k || !rows) return [];
  const bRe = new RegExp('^' + k.num + '\\s+' + k.street, 'i');
  const jRe = k.job ? new RegExp('\\bJ0*' + k.job + '\\b', 'i') : null;
  return rows.filter((r) => r.full_name.split(':').some((x) => bRe.test(x.trim())) && (!jRe || jRe.test(r.customer)));
}

/** ptAfKey: "HD609BRO-..." -> { num: '609', abbr: 'BRO' }. */
export function afKey(name: string): { num: string; abbr: string } | null {
  const seg = String(name || '').slice(2).replace(/^[-\s]+/, '').split('-')[0];
  const m = seg.match(/^(\d+)([A-Za-z]{3})/);
  return m ? { num: m[1], abbr: m[2].toUpperCase() } : null;
}

/** ptAfMatch: AppFolio rows whose bldg_num and street_abbr match the project. */
export function afMatch<T extends { bldg_num: string | number; street_abbr: string }>(rows: T[] | null | undefined, p: ProjectRow | null | undefined): T[] {
  const k = afKey(p ? p.name : '');
  if (!k || !rows) return [];
  return rows.filter((r) => String(r.bldg_num) === k.num && String(r.street_abbr).toUpperCase() === k.abbr);
}

/** ptIsoWeek: ISO week number of a date. */
export function isoWeek(d: Date): number {
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const day = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - day);
  const y0 = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
  return Math.ceil(((t.getTime() - y0.getTime()) / 864e5 + 1) / 7);
}

/** ptWeekKey: "2026-W48" for this week (back = 0) or a previous week (back = 1, 2, ...). */
export function weekKey(d: Date, back = 0): string {
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate() - 7 * back));
  const day = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - day);
  const y = t.getUTCFullYear();
  const w = Math.ceil(((t.getTime() - Date.UTC(y, 0, 1)) / 864e5 + 1) / 7);
  return y + '-W' + String(w).padStart(2, '0');
}

/** Task dots (Aldeeri, Dec 7 2026): one colour per source, status on hover. Sanad = Chat and meeting action items. */
export const SANAD_DOT = '#7b4fd6';

/**
 * Short tag for a Sanad hub on task lines: Sanad's PM hub is SK, its JT hub is
 * HD+BS (it shows under both HD and BS; see SANAD_HUB_DEPTS in lib/departments.ts).
 * AI, MK and AC are support teams with no Tier 1 department and keep their codes.
 * Keyed by hub name; Sanad's own sheet is unchanged.
 */
export const SANAD_HUB_CODE: Record<string, string> = {
  Development: 'HD',
  'HD + BS Joint': 'HD+BS',
  'Brick Studios': 'BS',
  'Urban Core': 'UC',
  'Property Management': 'SK',
  AI: 'AI',
  Marketing: 'MK',
  Accounting: 'AC',
};
export const sanadHubCode = (hub: string): string => SANAD_HUB_CODE[hub] || hub;
export const ZOHO_DOT = '#1e9e50';

/** A Sanad task belongs to a Zoho project when the building matches (bldgOf) and
    the task's hub covers the project's department (HD also covers HDO, BS covers BSO). */
export function sanadInProject(t: { bldg: string; depts: string[]; project?: string }, project: ProjectRow): boolean {
  // Sent from the Notes view to this very Zoho project (its name is written as the Project).
  if (t.project && t.project.trim().toLowerCase() === String(project.name || '').trim().toLowerCase()) return true;
  const b = bldgOf(project.name).toLowerCase();
  if (!t.bldg || !b || b === 'none' || t.bldg.toLowerCase() !== b) return false;
  return t.depts.some((d) => rowInDept(project, d) || rowInDept(project, d + 'O'));
}

/** The project's effective Zoho department (sheet override, DEPT_OVERRIDES, else name prefix): rowDept alone is null for ordinary projects. */
export function projectDept(p: ProjectRow | null): Dept | null {
  if (!p) return null;
  for (const d of ['OP', 'HDO', 'BSO', 'HD', 'BS', 'UC', 'HC', 'SK'] as Dept[]) if (rowInDept(p, d)) return d;
  return null;
}
