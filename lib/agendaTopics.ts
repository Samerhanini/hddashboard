// Standing Agenda topics per department (Aldeeri, Dec 8, 2026). Every project in a
// department shows the same topic cards in the same order, even when a topic has
// nothing this week. Zoho tasks land on a topic by their task list name; tasks whose
// name starts with Decide / Confirm / Select / Approve (or says sign-off / freeze) go
// to Decisions. Sanad items are dragged onto a topic by hand (saved in the "Agenda
// Topics" tab, lib/server/agendaTopics.ts). Shared by the browser and the server.

import type { Dept } from './types';

export interface AgendaTopic { code: string; title: string }
export type TopicFamily = 'HD' | 'BS' | 'UC' | 'VN' | 'OTHER';

const FU: AgendaTopic = { code: 'FU', title: 'Follow-ups' };
const DC: AgendaTopic = { code: 'DC', title: 'Decisions' };

export const AGENDA_TOPICS: Record<TopicFamily, AgendaTopic[]> = {
  HD: [FU, { code: 'SA', title: 'Site & acquisition' }, { code: 'AP', title: 'Approvals' }, { code: 'DS', title: 'Design' }, { code: 'CP', title: 'Capital' }, { code: 'IN', title: 'Incentives' }, { code: 'CC', title: 'Cost & construction' }, { code: 'OP', title: 'Operations' }, DC],
  BS: [FU, { code: 'DL', title: 'Deliverables' }, { code: 'CL', title: 'Client & decision makers' }, { code: 'CN', title: 'Consultants' }, { code: 'PM', title: 'PM & fees' }, { code: 'CO', title: 'CA & closeout' }, DC],
  UC: [FU, { code: 'LA', title: 'Two-week look-ahead' }, { code: 'SS', title: 'Site & safety' }, { code: 'SB', title: 'Subs & procurement' }, { code: 'RF', title: 'RFIs & submittals' }, { code: 'CO', title: 'Change orders & billing' }, { code: 'IC', title: 'Inspections & closeout' }, DC],
  VN: [FU, { code: 'DE', title: 'Deals' }, { code: 'CP', title: 'Capital' }, { code: 'LG', title: 'Legal' }, DC],
  OTHER: [FU, DC],
};

/** Task list name -> topic, checked in this order (first match wins). Anything else is a Follow-up. */
const LIST_RULES: Record<TopicFamily, [string, RegExp][]> = {
  HD: [
    ['DS', /schematic|\bdesign(?!ation)|construction doc|\bcds?\b|\bmep\b|structural|feasibility|architect|civil|energy model/i],
    ['IN', /lihtc|historic|\bhtcs?\b|hprp|pilot|abatement|aspire|c-pace|smart move|incentive|subsid|njeda|\beda\b|tax credit|njhmfa/i],
    ['CP', /equity|debt|financ|fund|partnership|corporate|loan|capital|investor|development fee|operator agreement/i],
    ['AP', /planning|landmark|zoning|city|legal|community|\bcba\b|entitle|council|resolution|approval|designation/i],
    ['OP', /property management|lease|leasing|sales|stabili|disposition|operations/i],
    ['SA', /site|psa|\bloi\b|diligence|deposit|phase i\b|oil tank|asbestos|environmental|relocat|acquisition|shortfall|closing|survey|title|underwriting|pre-?development|leads|pipeline/i],
    ['CC', /estimat|schedule|demolition|executing|closeout|construction|budget|cost|inspection|gmp|bid/i],
  ],
  BS: [
    ['CL', /decision|resolution|client|owner/i],
    ['CN', /3rd party|third party|consultant|coordination/i],
    ['PM', /\bpm\b|\bapm\b|weekly|review|project revision|fee|invoice|billing|management|time tracking/i],
    ['CO', /project end|closeout|close-out|construction administration|\bca\b|rfi|bulletin|addend|ifc set|site visit/i],
    ['DL', /\bsd\b|\bdd\b|\bcds?\b|\bent\b|milestone|initiation|deliverable|design|permit|drawing|sheets?\b|\bsets?\b|schematic|\bmeps?\b|electrical|mechanical|plumbing|fire alarm|security|low voltage|\basr|visuali|render|spec|model|revit|\bbim\b|existing condition|code analysis|zoning|planning board|\bpb\b|shpo|landmark|approval|submission|boma|boq|take-?off|markup|elevation|plans\b|envelope|standard|interior|\bph-?\d|phas|\b[a-z]{1,2}-\d{3}|qa\/qc|egc|construction doc|feasib/i],
  ],
  UC: [
    ['RF', /rfi|submittal/i],
    ['CO', /change order|billing|invoice|payment|pay app|requisition/i],
    ['SB', /sub|procure|bid|buyout|purchas/i],
    ['IC', /inspection|closeout|punch|certificate/i],
    ['SS', /site|safety|logistic/i],
    ['LA', /schedule|look|week/i],
  ],
  VN: [
    ['LG', /legal|agreement|contract/i],
    ['CP', /capital|equity|debt|fund|financ/i],
    ['DE', /deal|pipeline|lead|prospect/i],
  ],
  OTHER: [],
};

const DECISION = /^(decide|confirm|select|approve)\b|sign-?off|\bfreeze\b/i;

/** The topic family for a project's department (Opportunities share their parent's topics; HC is VN). */
export function topicFamily(dept: Dept | null): TopicFamily {
  if (dept === 'HD' || dept === 'HDO') return 'HD';
  if (dept === 'BS' || dept === 'BSO') return 'BS';
  if (dept === 'UC') return 'UC';
  if (dept === 'HC' || dept === 'VN') return 'VN';
  return 'OTHER';
}

/** The standing topic a Zoho task belongs to. */
export function topicForTask(family: TopicFamily, tasklist: string, task: string): string {
  if (DECISION.test(task.trim())) return 'DC';
  for (const [code, re] of LIST_RULES[family]) if (re.test(tasklist || '')) return code;
  return 'FU';
}

/** Team template tasks that sit on every project (HD-01 General + Staff Meetings, HD-02 Management). */
export const isTemplateTask = (task: string) => /^(HD|BS|UC|HC)-0\d\b/i.test(task.trim());

/** Stable key for a Sanad item in the Agenda Topics tab: Sanad row numbers shift when rows move, the hub + task text don't. */
export const sanadKey = (hub: string, task: string) => `${hub.trim()}|${task.trim().replace(/\s+/g, ' ').toLowerCase()}`;

/** Days ahead that count as "this week" on the Agenda (Aldeeri's default, Dec 8, 2026). */
export const AGENDA_WINDOW_DAYS = 14;

/** Staff email match: same address, or the same name at hanini.com / brick-studios.com (one person, two domains). */
const GROUP_DOMAINS = ['hanini.com', 'brick-studios.com'];
export function sameStaff(a: string, b: string): boolean {
  const x = a.trim().toLowerCase(), y = b.trim().toLowerCase();
  if (!x || !y) return false;
  if (x === y) return true;
  const [lx, dx] = x.split('@'), [ly, dy] = y.split('@');
  return !!lx && lx === ly && GROUP_DOMAINS.includes(dx) && GROUP_DOMAINS.includes(dy);
}
