// Row shapes produced by the loaders in reference/data-loaders.js.
// The UI code depends on these exact field names, so keep them in sync with the loaders.

export type Dept = 'HD' | 'HDO' | 'UC' | 'BS' | 'BSO' | 'HC' | 'SK' | 'VN' | 'OP';
export const DEPTS: Dept[] = ['HD', 'HDO', 'UC', 'BS', 'BSO', 'HC', 'SK', 'VN', 'OP'];
export const DEPT_NAMES: Record<Dept, string> = {
  HD: 'HD - Active',
  HDO: 'HD - Opportunities',
  UC: 'UC - Active',
  BS: 'BS - Active',
  BSO: 'BS - Opportunities',
  HC: 'Hanini Consulting',
  SK: 'SK - Properties',
  VN: 'VN - Ventures',
  OP: 'OP',
};

/** Department tab badge colors, by family: Hanini departments blue, Urban Core orange, Brick Studios burgundy, OP green. */
export const DEPT_COLORS: Record<Dept, string> = {
  HD: 'var(--dept-hd)',
  HDO: 'var(--dept-hd)',
  UC: 'var(--dept-uc)',
  BS: 'var(--dept-bs)',
  BSO: 'var(--dept-bs)',
  HC: 'var(--dept-hd)',
  SK: '#800020',
  VN: 'var(--dept-hd)',
  OP: 'var(--dept-op)',
};

/** Project Roles Matrix sheet (holds the roster and the Project tab with per-project overrides). */
export const ROLES_MATRIX_URL = 'https://docs.google.com/spreadsheets/d/1UYTc4oaOUQYIeLAADJpOSRqazCxQoCpqcCXIHG9rFsY/';

/** HDFM master model (holds the Sources & Uses on its Active tab, one project at a time). */
export const HDFM_URL = 'https://docs.google.com/spreadsheets/d/1EwP49TOyXo1Ic5OfBhBWCVbSycX00ZP_Dg1lkd2lB5Y/';

export type View = 'overview' | 'agenda' | 'schedule' | 'finance' | 'proforma' | 'resources' | 'legal' | 'media' | 'meetings';

/** The four views on the Properties (SK) page: Overview, P&L, Leasing, Work Orders. */
export type SkView = 'overview' | 'pnl' | 'leasing' | 'work-orders';
export const VIEWS: View[] = ['overview', 'agenda', 'schedule', 'finance', 'proforma', 'resources', 'legal', 'media', 'meetings'];

/** Views hidden from the T5 bar for Operations (OP/J26) projects (Dec 5, 2026):
 * People, Agenda, Schedule and Proforma don't apply to J26 work, so OP
 * projects only show Finance, Resources and Meetings. */
export const OP_HIDDEN_VIEWS: View[] = ['overview', 'agenda', 'schedule', 'proforma'];

/** Pages behind the sidebar navigation: Home (welcome), Properties (AppFolio),
 *  Projects (the project dashboard), Documents (form documents), Settings
 *  (access, admin only), People (CRM contacts). Home is the landing page. */
export type Page = 'home' | 'properties' | 'main' | 'documents' | 'settings' | 'people' | 'compliance' | 'sanad' | 'timesheets' | 'meetings';

export interface ProjectRow {
  id: string;
  name: string;
  group: string;
  status: string;
  owner: string;
  percent_complete: number;
  open_tasks: number;
  closed_tasks: number;
  start_date: string | null;
  end_date: string | null;
  /**
   * Effective department from the Project tab of the Roles Matrix sheet
   * (the "New Department" column). When absent, the client derives the
   * department from the project name (see rowDept in lib/rules.ts).
   */
  dept?: Dept;
  /** Portfolio from the Project tab of the Roles Matrix sheet (the "Portfolio" column). */
  portfolio?: string;
}

export interface TaskRow {
  id: string;
  project_id: string;
  task: string;
  tasklist: string;
  depth: number;
  owners: string;
  /** Owner emails from Zoho (lower case), used to find a person's own tasks. */
  owner_emails?: string[];
  status: string;
  completion: number;
  start: string | null;
  due: string | null;
  milestone_id: string;
  /** Zoho priority: 'high', 'medium', 'low' or 'none' (High marks a key task on the Agenda). */
  priority?: string;
}

/** One saved choice on the Agenda (the "Agenda Topics" tab): a Sanad item placed on a topic, or a starred task. */
export interface AgendaMarkRow {
  project_id: string;
  /** 'sanad' = a Sanad item placed on a topic; 'star' = a task (Zoho id or Sanad key) starred for the meeting. */
  kind: 'sanad' | 'star';
  /** Zoho task id, or sanadKey(hub, task) for a Sanad item. */
  key: string;
  /** Topic code for 'sanad' rows; '1' for 'star' rows. */
  value: string;
  task: string;
  by: string;
  updated: string;
}

/** One open Zoho task assigned to the signed-in user, for the welcome screen (all projects). */
export interface MyTaskRow extends TaskRow {
  project_name: string;
}

/** One Google Calendar event on the signed-in user's calendar today, for the welcome screen. */
export interface TodayEvent {
  id: string;
  summary: string;
  /** RFC3339 dateTime, or a YYYY-MM-DD date for an all-day event. */
  start: string;
  /** RFC3339 dateTime, or the exclusive end date for an all-day event. */
  end: string;
  allDay: boolean;
  location: string;
  calendar: string;
}

/** An event on the signed-in person's own calendar (the Tier 3 Meetings page, Dec 9, 2026). */
export interface MyMeetingEvent {
  id: string;
  summary: string;
  /** RFC3339 dateTime, or a YYYY-MM-DD date for an all-day event. */
  start: string;
  end: string;
  allDay: boolean;
  location: string;
  /** Google Meet (or other video) link, '' if none. */
  meetUrl: string;
  /** The event in Google Calendar. */
  htmlLink: string;
  /** Number of people invited (you included). */
  attendees: number;
  /** Organizer's name, or the part of their email before @. */
  organizer: string;
  /** Your answer: accepted, tentative, declined, needsAction (not answered), or '' when you organise it or aren't on the list. */
  response: string;
  /** 'ooo' = out of office, 'focus' = focus time, '' = an ordinary event. */
  kind: string;
  /** You organise it (you may edit or delete it). */
  mine: boolean;
  /** You're a guest (you may answer Yes / Maybe / No). */
  invited: boolean;
  description: string;
  /** Other guests' emails, comma-separated. */
  guests: string;
  /** The event's iCal UID (same across calendars), for matching department tags. */
  ical: string;
  /** For one meeting of a repeating series: the series' event id (department ticks apply to the whole series). */
  series: string;
}

/** Department tags on a calendar meeting (the "Meeting Departments" tab). Tier 1 codes only. */
export interface MeetingDeptRow {
  /** Google event id (the series id for a repeating meeting). */
  id: string;
  ical: string;
  depts: string[];
  title: string;
  start: string;
  by: string;
  updated: string;
}

export interface PhaseRow {
  id: string;
  project_id: string;
  phase: string;
  owner: string;
  status: string;
  status_color: string;
  closed: boolean;
  start_date: string | null;
  end_date: string | null;
}

export interface HoursRow {
  project_id: string;
  task_id: string;
  /** Task (or bug / general log) the time was logged against. */
  task?: string;
  person: string;
  /** Email of the person who logged the time (time logs only; used to match their billable rate). */
  email?: string;
  /** Distinct people who logged time on this task (not the task's owners). */
  owners: number;
  task_hours: number;
  hours: number;
  /** How many separate time-log entries make up this row. */
  entries?: number;
}

export interface HoursByPersonRow {
  person: string;
  hours: number;
  share: number;
  tasks: number;
  shared_tasks: number;
  /** Billable rate per hour from Zoho (the project's invoice rate for this person), when known. */
  rate_per_hour?: number;
  /** hours × rate_per_hour, when the rate is known. */
  cost?: number;
}

/**
 * One project user's billable rate from Zoho Projects
 * (GET /projects/{id}/users: `invoice`, falling back to `budget.rate_per_hour`).
 * This is the BILLABLE rate — what the person's hour is billed at — not
 * `budget.cost_per_hour`, the internal staff cost, which is never used here.
 */
/**
 * One day of one person's logged time on one task (Zoho time logs), summed
 * over that day's entries and split by billable / non-billable. Feeds the
 * Timesheets page and the Resources period picker (Dec 8, 2026).
 */
export interface TimeEntryRow {
  project_id: string;
  task_id: string;
  task: string;
  person: string;
  email?: string;
  /** YYYY-MM-DD; '' when Zoho sent no readable date. */
  date: string;
  hours: number;
  billable: boolean;
}

/** A time entry as the Timesheets page gets it: with its project, and (admins only) its billable value. */
export interface TimesheetEntry extends TimeEntryRow {
  project: string;
  /** Department family code for the Timesheets department row: HD, BS, UC, VN, OP, SK or Other. */
  dept: string;
  /** Logged by the viewer (email match, sister-company addresses count). */
  mine: boolean;
  /** Hours × the person's billable rate on that project. Super Admins and Admins only. */
  value?: number;
}

/** /api/timesheets answer. */
export interface TimesheetAnswer {
  entries: TimesheetEntry[];
  /** all = every project; projects = the viewer's own departments and projects; own = only the viewer's own hours. */
  scope: 'all' | 'projects' | 'own';
  /** Whether billable values are included (Super Admins and Admins). */
  showValue: boolean;
  source: 'sample' | 'live';
  /** Projects whose time logs couldn't be read. */
  failed: string[];
  from: string;
  to: string;
}

export interface ProjectRateRow {
  person: string;
  email: string;
  rate_per_hour: number;
}

export interface QbSalesRow {
  customer: string;
  /** "Parent:Job" path in QuickBooks (live rows only). */
  full_name?: string;
  /** QuickBooks customer id (live rows only). */
  id?: string;
  is_total: boolean;
  total_sales: number;
}

export interface QbArRow {
  customer: string;
  full_name?: string;
  id?: string;
  is_total: boolean;
  current: number;
  d1_30: number;
  d31_60: number;
  d61_90: number;
  d91_plus: number;
  total: number;
}

/** One subcontract, built from QuickBooks bills coded like UC153HAL-S21AIR1-R01
 * (building 153 HAL, job 21, vendor). Read only. */
export interface QbContractRow {
  /** building + job + vendor id */
  key: string;
  /** Building number and street letters from the bill number, e.g. "153" + "HAL". */
  bldg: string;
  street: string;
  /** Job number without leading zeros ("4" for S04), or null when the bill number has none. */
  job: string | null;
  vendor: string;
  /** Contract code as written on the first bill, e.g. "S21AIR1". */
  code: string;
  /** Sum of matching QuickBooks purchase orders, or null when none is recorded. */
  amount: number | null;
  billed: number;
  paid: number;
  bills: number;
  last_bill: string;
}

/** One owner contract: a QuickBooks customer (job) we invoice. Read only. */
export interface QbOwnerContractRow {
  /** QuickBooks customer id */
  id: string;
  customer: string;
  /** "Parent:Job" path in QuickBooks. */
  full_name: string;
  is_total: false;
  /** Income budget for the customer in QuickBooks (its contract value), or null when none is set. */
  amount: number | null;
  billed: number;
  paid: number;
  invoices: number;
  last_invoice: string;
}

export interface MeetingRow {
  id: string;
  meeting: string;
  date: string | null;
  summary: string;
  next_steps: string;
  /** Topic-section lines from the note ("Topic: sentence"), for matching notes to tasks. */
  topics?: string;
  url: string;
  owner: string;
}

export interface RosterRow {
  id: string;
  sheet_row: number;
  project: string;
  tier1: string;
  tier2: string;
  role: string;
  firm: string;
  level: string;
  contact: string;
  contact_email: string;
  crm_id: string;
  phone: string;
  /** JSON column-letter map, e.g. {"_n":11,"row_id":"A","project":"B",...} */
  colmap: string;
}

export interface CrmContactRow {
  id: string;
  name: string;
  company: string;
  title: string;
  email: string;
  mobile: string;
  /** Mailing street, and city/state/ZIP on one line ("" when the CRM has none). */
  street?: string;
  cityStateZip?: string;
  /** People list only: the CRM Category picklist value ("" when unset). */
  category?: string;
  /** People list only: the raw "Department new" multi-select value from the CRM. */
  deptNew?: string;
  /** People list only: the standard Department free-text value from the CRM. */
  dept?: string;
  /** People list only: which of the four People departments this contact is in. */
  section?: PeopleSection;
}

/** The four People departments (top-level sections of the People page). */
export const PEOPLE_SECTIONS = ['Development', 'Design', 'Construction', 'Property Management'] as const;
export type PeopleSection = (typeof PEOPLE_SECTIONS)[number];

/** One recent email with a contact, from the signed-in user's own Gmail. */
export interface ContactEmailItem {
  from: string;
  subject: string;
  date: string;
  snippet?: string;
}

/** Issue-task status; dots reuse the Agenda colors (Open green, In Progress yellow, In Review red). */
export type ContactIssueStatus = 'Open' | 'In Progress' | 'In Review';

export interface ContactIssueTask {
  title: string;
  status: ContactIssueStatus;
}

/** One issue on a contact card, with the tasks attached to it. */
export interface ContactIssue {
  title: string;
  tasks: ContactIssueTask[];
}

/** Recent activity for one People contact (GET /api/contact-activity). */
export interface ContactActivity {
  email: string;
  emails: ContactEmailItem[];
  /** Calls are always [] for now: no calls are logged in Zoho for any contact. */
  calls: [];
  issues: ContactIssue[];
  /** 'live' once Gmail answered, 'unavailable' when the sign-in has no Gmail token yet. */
  source: 'live' | 'unavailable';
}

export interface AgendaNoteRow {
  id: string;
  project: string;
  week: string;
  section: string;
  item: string;
  last_week: string;
  this_week: string;
  upcoming: string;
  source: string;
}

/** One manual task note (the "Task Notes" tab of the Project Roles Matrix sheet). */
export interface ManualTaskNote {
  id: string;
  project_id: string;
  task_id: string;
  task: string;
  note: string;
  updated: string;
}

/** One open task from Sanad (the Google Chat task bot), read from the Hanini Group Master Sheet. Read-only. */
/** A project square on the Sanad view: one row of a hub's Projects tab. */
export interface SanadProject {
  /** `${prefix}|${name}` — unique across hubs. */
  key: string;
  hub: string;
  /** The hub's tab prefix ('' for Development, 'JT ', 'BS ' …). */
  prefix: string;
  name: string;
  /** Dec 10, 2026: a department task with no project (key `dept:HD`): its Tier 1 code. */
  dept?: string;
}

/** One meeting next step waiting in a hub's Inbox tab (Action still blank). */
export interface SanadPendingItem {
  /** `${prefix}|${sheet row}` */
  id: string;
  hub: string;
  task: string;
  owner: string;
  /** YYYY-MM-DD or null. */
  due: string | null;
  source: string;
  /** Best-guess project square key (`${prefix}|${name}`), '' when unsure. */
  project: string;
  /** Tier 1 departments ticked on its meeting (Meetings page), [] when none. */
  depts?: string[];
  /** A current task this looks like a repeat of (same meeting or project, mostly the same words): offer "Update" instead of a new task. */
  match?: { id: string; task: string; projectName: string; owner: string; due: string | null };
}

/** A meeting's notes waiting for approval on the Sanad view. */
export interface SanadMeeting {
  key: string;
  title: string;
  /** YYYY-MM-DD or null (items that didn't come from a meeting). */
  date: string | null;
  /** The Gemini notes doc. */
  link: string;
  items: SanadPendingItem[];
  /** Tier 1 departments ticked on its calendar meeting (Meetings page). */
  depts?: string[];
  /** Only the departments ticked on its calendar meeting (Meeting Departments tab), to show and untick the boxes. */
  ticked?: string[];
  /** Its event on the person's calendar, null when none was found (then it can't be tagged from here). */
  event?: { id: string; ical: string; title: string; start: string } | null;
}

/** An open task already on a hub's Tasks tab (sent to a project), for the project filter. */
export interface SanadSentItem {
  /** `${prefix}|${sheet row}` on the hub's Tasks tab. */
  id: string;
  hub: string;
  /** Project square key (`${prefix}|${name}`); '' when the row has no project (or one not on the hub's Projects tab). */
  project: string;
  /** The row's Project cell as written ('' when blank). */
  projectName: string;
  task: string;
  owner: string;
  due: string | null;
  status: string;
  source: string;
  /** Tier 1 departments ticked on the meeting it came from (Meetings page), [] when none. */
  depts?: string[];
}

export interface SanadPending {
  projects: SanadProject[];
  /** Open tasks already on the hubs' Tasks tabs (not limited to your meetings). */
  sent: SanadSentItem[];
  /** The names you go by on Sanad's Team tabs (for "My tasks only"). */
  myNames: string[];
  /** Team names per hub (from each hub's Team tab), for the owner picker. */
  people: { hub: string; name: string }[];
  meetings: SanadMeeting[];
  /** ok: filtered by your calendar; unavailable: no calendar access yet (sign in again); preview: an admin preview has no calendar. */
  calendar: 'ok' | 'unavailable' | 'preview' | 'sample';
  /** Why the calendar is unavailable: 'no-token' or Google's short reason (e.g. SERVICE_DISABLED, ACCESS_TOKEN_SCOPE_INSUFFICIENT, HTTP_401). */
  calendarReason?: string;
}

export interface SanadTaskRow {
  id: string;
  /** Sanad department hub: Development, HD + BS Joint, Brick Studios, Urban Core, AI, Marketing, Accounting, Property Management. */
  hub: string;
  /** Zoho department codes the hub's projects belong to (HD, BS, UC); empty for hubs with no Zoho projects. */
  depts: string[];
  /** Sanad's project name ("744 Broad"); '' when the task has no project. */
  project: string;
  /** Building key in the same form as bldgOf() for Zoho names ("744", "24 Comm"); '' when none. */
  bldg: string;
  task: string;
  owner: string;
  /** The owner's email from the hub's Team tab, '' when unknown. */
  owner_email: string;
  /** YYYY-MM-DD, or null. */
  due: string | null;
  status: string;
  priority: string;
  /** Where the task came from: "Chat: added by …" or "Meeting: <title>, <date>". */
  source: string;
  added: string;
}

/** The dashboard owner: always sees everything, and is the only one who can edit access rules. */
export const ADMIN_EMAIL = 'samer@hanini.com';

/** One access rule (the "Access" tab of the Project Roles Matrix sheet). */
export interface AccessRule {
  id: string;
  email: string;
  name: string;
  /** Comma-separated department codes, e.g. "HD, UC". "All" means every department. */
  departments: string;
  /** Comma-separated project names (as on the tiles), e.g. "HD24COMM-Main". "All" means every project. */
  projects: string;
  /** Access level (Dec 5, 2026). Blank in the sheet reads as "manager". */
  role: AccessLevel;
}

/** Access levels for the Settings page (Dec 5, 2026). */
export type AccessLevel = 'super-admin' | 'admin' | 'manager' | 'associate' | 'intern';

/** Legal page departments: the five 20px toggles on each document card (Dec 5, 2026). */
/** Legal document departments: the Tier 1 departments (lib/departments.ts). */
export type LegalDocDept = 'HD' | 'BS' | 'UC' | 'SK' | 'VN' | 'OP';
export const LEGAL_DOC_DEPTS: LegalDocDept[] = ['HD', 'BS', 'UC', 'SK', 'VN', 'OP'];

/** Legal document ids (master Legal page cards + project Legal tab). */
export type LegalDocId = 'nda' | 'psa' | 'jv' | 'lease' | 'dev';

/** One legal document's departments (the "Legal Docs" tab of the Project Roles Matrix sheet). */
export interface LegalDocRow {
  doc: string;
  departments: Record<LegalDocDept, boolean>;
}

/**
 * One legal document saved to Google Drive (the "Legal" tab of the
 * Project Roles Matrix sheet, Dec 6, 2026). The Drive files are the record;
 * the sheet is the index the project and property Legal views read.
 */
export interface SavedLegalDocRow {
  id: string;
  /** YYYY-MM-DD, the day it was saved. */
  date: string;
  /** Matched Zoho project name ('' when filed under a property only). */
  project: string;
  /** Property address as typed on the form ('' when filed under a project only). */
  property: string;
  /** 'NDA' or one of the LOI card titles ('Purchase LOI', …). */
  document: string;
  /** All parties — each party's company (or contact name when there is no company), joined with '; '. */
  parties: string;
  docUrl: string;
  pdfUrl: string;
  docId: string;
  pdfId: string;
  /** Email of whoever pressed Save to Drive. */
  savedBy: string;
  /** Connected fields tagged in the Doc (key, label, current value); [] for older saves. */
  fields?: { key: string; label: string; value: string }[];
}

export const ACCESS_LEVELS: { value: AccessLevel; label: string; description: string }[] = [
  { value: 'super-admin', label: 'Super Admin', description: 'Sees everything and manages access for everyone.' },
  { value: 'admin', label: 'Admin', description: 'Sees everything and manages access — but can’t change the Super Admin or add new Admins.' },
  { value: 'manager', label: 'Manager', description: 'Sees only their departments and projects, and can edit within them.' },
  { value: 'associate', label: 'Associate', description: 'Sees only their departments and projects, read-only.' },
  { value: 'intern', label: 'Intern', description: 'Sees only their listed projects, read-only.' },
];

/**
 * Feature access (Dec 7, 2026): each project view can be rolled out on its own
 * from the Settings page. The feature ids are the View ids, so the T5 bar,
 * the Meetings button (inside Agenda) and the Resources button (inside
 * Finance) all check the same switch. Super Admins and Admins always see
 * every feature; a feature with no setting is on for everyone.
 */
export type Feature = View | 'sanad' | 'timesheets' | 'dept-meetings';
export type FeatureAccess = 'everyone' | 'selected' | 'admins';

export const FEATURES: { value: Feature; label: string; note?: string; /** Access when the Features tab has no row for it (Everyone if unset). */ defaultAccess?: FeatureAccess }[] = [
  { value: 'overview', label: 'Team' },
  { value: 'agenda', label: 'Agenda' },
  { value: 'meetings', label: 'Meetings', note: 'button inside Agenda' },
  { value: 'schedule', label: 'Schedule' },
  { value: 'finance', label: 'Finance' },
  { value: 'resources', label: 'Resources', note: 'button inside Finance' },
  { value: 'proforma', label: 'Proforma' },
  { value: 'legal', label: 'Documents' },
  { value: 'media', label: 'Media' },
  { value: 'sanad', label: 'Meetings page', note: 'Tier 3 page: Sanad meeting notes + your calendar', defaultAccess: 'admins' },
  { value: 'timesheets', label: 'Timesheets', note: 'Tier 3 page: hours by week or month', defaultAccess: 'admins' },
  { value: 'dept-meetings', label: 'Department agenda', note: 'Tier 3 page: the department’s project agendas', defaultAccess: 'admins' },
];

export const FEATURE_ACCESS: { value: FeatureAccess; label: string }[] = [
  { value: 'everyone', label: 'Everyone' },
  { value: 'selected', label: 'Selected people' },
  { value: 'admins', label: 'Admins only' },
];

/** One feature's rollout setting (the "Features" tab of the Project Roles Matrix sheet). */
export interface FeatureRule {
  feature: Feature;
  access: FeatureAccess;
  /** Comma-separated emails for 'selected'. Only Super Admins and Admins receive it; '' for everyone else. */
  people: string;
  /** Whether the requester can use this feature. */
  allowed: boolean;
}

/** Read a Feature cell (id or label, any case) as a Feature id. */
export function normalizeFeature(v: string | null | undefined): Feature | null {
  const s = String(v || '').trim().toLowerCase();
  const f = FEATURES.find((x) => x.value === s || x.label.toLowerCase() === s);
  return f ? f.value : null;
}

/** Read an Access cell; blank or unknown reads as Everyone (fail open). */
export function normalizeFeatureAccess(v: string | null | undefined): FeatureAccess {
  const s = String(v || '').trim().toLowerCase();
  if (s === 'selected' || s === 'selected people') return 'selected';
  if (s === 'admins' || s === 'admins only' || s === 'admin' || s === 'off') return 'admins';
  return 'everyone';
}

/** Split a People cell into lower-case emails. */
export const featurePeople = (v: string): string[] =>
  String(v || '').split(/[,;\s]+/).map((e) => e.trim().toLowerCase()).filter((e) => e.includes('@'));

/** Can this person use a feature with this setting? Super Admins and Admins always can. */
export function featureAllowed(access: FeatureAccess, people: string, email: string | null | undefined, role: AccessLevel | null): boolean {
  if (role === 'super-admin' || role === 'admin') return true;
  if (access === 'everyone') return true;
  if (access === 'admins') return false;
  return featurePeople(people).includes(String(email || '').trim().toLowerCase());
}

/** Settings → Preview as (Dec 7, 2026): who an admin is viewing the dashboard as. View-only, client-side. */
export type PreviewAs = { kind: 'person'; email: string; name: string } | { kind: 'role'; role: AccessLevel };

/** Normalize a Role cell value to an AccessLevel; blank or unknown reads as Manager. */
export function normalizeRole(v: string | null | undefined): AccessLevel {
  const s = String(v || '').trim().toLowerCase().replace(/[\s_]+/g, '-');
  if (s === 'super-admin' || s === 'superadmin') return 'super-admin';
  if (s === 'admin') return 'admin';
  if (s === 'manager') return 'manager';
  if (s === 'associate') return 'associate';
  if (s === 'intern') return 'intern';
  return 'manager';
}

/** Can this level edit dashboard content (People, Agenda notes)? No row = yes (today's behaviour). */
export function canEditRole(role: AccessLevel | null): boolean {
  return role === null || role === 'super-admin' || role === 'admin' || role === 'manager';
}

/** Can this level open Settings and change access? */
export function canManageAccessRole(role: AccessLevel | null): boolean {
  return role === 'super-admin' || role === 'admin';
}

export interface AppfolioSpendRow {
  property_id: string;
  property: string;
  street: string;
  city: string;
  bldg_num: string | number;
  street_abbr: string;
  bills_to_date: number;
  spent_to_date: number;
  bills_ytd: number;
  spend_ytd: number;
}

export interface AppfolioLoanRow {
  loan_id: string;
  lender: string;
  street: string;
  bldg_num: string | number;
  street_abbr: string;
  balance: number | null;
  interest_rate: number | null;
  monthly_payment: number | null;
  maturity_date: string | null;
}

/** One row of the "Properties" tab of the Project Roles Matrix sheet: the portfolio Samer marked for a property. */
export interface PropertyPortfolioRow {
  property: string;
  portfolio: string;
}

/**
 * One row of the "HG-Hub Compliance" sheet (Dec 12, 2026): one entity
 * registration from Zoho CRM's LLC Compliance pipeline, with its annual due
 * date and filing history by year. Zoho stays the source of truth; the sheet
 * is refreshed manually and feeds this view. EINs stay on the sheet only —
 * they are stripped server-side and never sent to the browser.
 */
export interface ComplianceRow {
  entity: string;
  registration: string;
  deal_name: string;
  category: string;
  agency: string;
  jurisdiction: string;
  jurisdiction_id: string;
  entity_type: string;
  registered_agent: string;
  filing_date: string;
  standing: string;
  /** Annual due month/day as written on the sheet, e.g. "Sep 1". */
  annual_due: string;
  /** Next due date, YYYY-MM-DD when known. */
  next_due: string;
  /** Overdue / Due within 30 days / Scheduled / No tasks in Zoho / Dissolve Needed / Dissolved. */
  status: string;
  /** Filing history by year: "Filed YYYY-MM-DD" or "Due YYYY-MM-DD" per year
   * column. doc_url/doc_name are set when the filing document is in the
   * HG-Hub "Compliance" Drive folder (Dec 12, 2026) — the year cell then
   * links to it. */
  years: { year: string; value: string; doc_url?: string; doc_name?: string }[];
  /** False when the Compliance Drive folder could not be read, so the view
   * does not paint every filed year red on a Drive hiccup. */
  docs_checked?: boolean;
}

/** One row of the AppFolio Income Statement (Date Range) snapshot: the P&L.
 * The statement is consolidated across all properties + corporate entities,
 * YTD. level is the hierarchy depth (leading spaces / 4); rows with a null
 * amount are section headers; is_total marks subtotal / headline rows. */
export interface AppfolioIncomeStatementRow {
  name: string;
  amount: number | null;
  level: number;
  is_total: boolean;
}

/** One unit row of the AppFolio Rent Roll snapshot. */
export interface AppfolioRentRollRow {
  property: string;
  unit: string;
  beds_baths: string;
  tenant: string;
  status: string;
  sqft: string;
  rent: number | null;
  deposit: number | null;
  lease_from: string;
  lease_to: string;
  move_in: string;
  move_out: string;
  past_due: number | null;
}

/** One row of the AppFolio Lease Expiration Detail snapshot. */
export interface AppfolioLeaseExpirationRow {
  property: string;
  unit: string;
  tenant: string;
  move_in: string;
  lease_expires: string;
  rent: number | null;
}

/** One row of the AppFolio Work Order snapshot. */
export interface AppfolioWorkOrderRow {
  property: string;
  priority: string;
  job: string;
  status: string;
  unit: string;
  created_at: string;
  scheduled_start: string;
  scheduled_end: string;
  completed_on: string;
}

/** One scheduled recurring job of the Hub (Settings → Recurring, Dec 11, 2026). */
export interface RecurringJob {
  id: string;
  name: string;
  /** What it does, in one line. */
  what: string;
  /** Human schedule, e.g. 'Every hour, midnight–6 AM Eastern'. */
  schedule: string;
  /** Where it runs, e.g. the Vercel cron path. */
  where: string;
  /** Who runs it: 'Hub' (Vercel Cron), 'Sina', 'Claude'. */
  agent: string;
  /** Last completed run, ISO time, '' when it hasn't finished one yet. */
  lastDone: string;
  /** What it last worked on, e.g. the scenario name for the nightly pull. */
  lastDetail: string;
}

/** What every /api/* read route returns. */
export interface ApiRows<T> {
  rows: T[];
  truncated?: boolean;
  /** 'sample' while credentials aren't set, 'live' once they are, 'snapshot' for static files,
   * 'unavailable' when the data needs something the user hasn't granted yet (e.g. the welcome
   * screen's calendar before the next sign-in). */
  source: 'sample' | 'live' | 'snapshot' | 'unavailable';
  asOf?: string;
  /**
   * Hours only: true when rows come from Zoho time logs (each person's own
   * logged hours), false when they are the old estimate (a task's total hours
   * split evenly between its owners). Undefined for other datasets.
   */
  exact?: boolean;
  /**
   * Rates only: false when Zoho answered but the data isn't available — the
   * token lacks the ZohoProjects.users.READ scope — so the UI shows hours
   * without costs instead of an error. Absent (treated as true) otherwise.
   */
  available?: boolean;
  /**
   * Roster only: Tier 1 section order from the Group column of the
   * Project Roles Matrix sheet. Absent when the sheet couldn't be read.
   */
  tiers?: string[];
  /**
   * Proforma only: which project the HDFM master model is currently set to
   * (project name, model code, scenario summary), whether its workbook feed
   * is live, and the rest of the model's summary (headline metrics,
   * building facts, timeline, every project's scenarios). Absent for other
   * datasets.
   */
  proforma?: ProformaMeta;
  /**
   * People only: how many CRM contacts have no People department section
   * (personal contacts, LS, HG Team, To Sort) and so are never returned.
   */
  unsectioned?: number;
}

/** One line of the HDFM Sources & Uses (display strings, as shown in the sheet). */
export interface ProformaLine {
  label: string;
  pct: string;
  perGsf: string;
  perUnit: string;
  amount: string;
  isTotal?: boolean;
}

/** A labelled display value from the HDFM model (a metric or a building fact). */
export interface ProformaFact {
  label: string;
  value: string;
}

/** One row of the HDFM timeline (Active tab): "Construction Start", "Month 1", "Jul-2027". */
export interface ProformaMilestone {
  label: string;
  month: string;
  date: string;
}

/** One scenario column of the HDFM Client Input tab. Inputs only: the model
    computes results for its active project alone. */
export interface ProformaScenario {
  /** Model code, e.g. "744BRO". */
  code: string;
  name: string;
  /** The sheet's "Summary (auto)" row. */
  summary: string;
  /** The sheet's "Active in model" flag for this column. */
  selected: boolean;
  /** Key inputs by label (see ProformaMeta.inputLabels for the order). */
  inputs: Record<string, string>;
  /** The sheet's "Website Live" row (row 5): only these scenarios show on the Proforma tab. Absent = shown. */
  websiteLive?: boolean;
  /** Project facts from the rows below "Assumptions" (address, type, units, areas…), already formatted. */
  details?: ProformaFact[];
}

export interface ProformaMeta {
  project: string;
  code: string;
  scenario: string;
  /** Name of the active project's ticked scenario column ("Freddie (Merchants)"), when one is ticked. */
  scenarioName?: string;
  feedLive: boolean;
  /** The project workbook's own active project (Workbooks tab), which lags the model just after a switch. */
  workbookProject?: string;
  /** True once the workbook feed has caught up with the active project, so the numbers are final. */
  settled?: boolean;
  /** Performance metrics of the active project (IRR, MOIC, Profit, …), in sheet order. */
  metrics?: ProformaFact[];
  /** Building overview of the active project (Address, Units, Gross Buildable Area, …). */
  building?: ProformaFact[];
  timeline?: ProformaMilestone[];
  /** Every scenario column for every project in the model. */
  scenarios?: ProformaScenario[];
  /** Row order of ProformaScenario.inputs. */
  inputLabels?: string[];
  /** Snapshots saved with the tab's Save snapshot button, every project, newest first. */
  snapshots?: ProformaSnapshot[];
}

/** A scenario's results saved with the Save snapshot button while it was the
    model's active scenario, so it can be viewed and compared after the model
    moves on. One per project code + scenario name; saving again replaces it. */
export interface ProformaSnapshot {
  code: string;
  /** Scenario name (Client Input row 2). */
  name: string;
  project: string;
  /** Scenario summary (Client Input row 3) at the time of the save. */
  scenario: string;
  /** ISO time the numbers were read from the model. */
  savedAt: string;
  /** Email of whoever pressed Save snapshot. */
  savedBy?: string;
  sections: ProformaSection[];
  metrics?: ProformaFact[];
  building?: ProformaFact[];
  timeline?: ProformaMilestone[];
}

/** One Sources & Uses section (Uses, Construction Sources, Perm Sources). */
export interface ProformaSection {
  title: string;
  lines: ProformaLine[];
}
