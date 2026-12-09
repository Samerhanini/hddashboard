// Standing Agenda topics per department (Aldeeri, Dec 8, 2026). Every project in a
// department shows the same topic cards in the same order, even when a topic has
// nothing this week. Zoho tasks land on a topic by their task list name; tasks whose
// name starts with Decide / Confirm / Select / Approve (or says sign-off / freeze) go
// to Decisions. Sanad items are dragged onto a topic by hand (saved in the "Agenda
// Topics" tab, lib/server/agendaTopics.ts). Shared by the browser and the server.
//
// Dec 9, 2026 (Aldeeri): the topics and their words are set on the "Agenda Setup" tab
// of the Roles Matrix sheet (lib/server/agendaSetup.ts), one row per topic, for all six
// Tier 1 departments: Dept | Topic (2-letter code) | Title | Task list words | Task name
// words | Check order. Rows are in card order. Words are comma-separated and match
// anywhere in the name, any case; an entry written /like this/ is a regular expression.
// Task name words are checked first, then task list words, topic by topic in Check order
// (lowest first; blank = after the numbered ones, in row order), and the first match
// wins; anything else goes to Follow-ups (FU). A seventh column, Phase words (Dec 9),
// matches the task's Zoho phase (milestone) name; it is checked between task name words
// and task list words (HD's cards follow its phases, BS's its task lists). The defaults below seed the tab and stand in for a department that
// has no rows there.

import { TIER1_CODES, tier1Of, type Tier1Code } from './departments';
import type { Dept } from './types';

export interface AgendaTopic { code: string; title: string }
/** One row of the Agenda Setup tab. */
export interface AgendaSetupRow { dept: string; topic: string; title: string; list_words: string; task_words: string; check: string; phase_words?: string }

const FU: AgendaTopic = { code: 'FU', title: 'Follow-ups' };
const DC: AgendaTopic = { code: 'DC', title: 'Decisions' };

const DEFAULT_TOPICS: Record<Tier1Code, AgendaTopic[]> = {
  HD: [FU, { code: 'SA', title: 'Site & acquisition' }, { code: 'AP', title: 'Approvals' }, { code: 'DS', title: 'Design' }, { code: 'CP', title: 'Capital' }, { code: 'IN', title: 'Incentives' }, { code: 'CC', title: 'Cost & construction' }, { code: 'OP', title: 'Operations' }, DC],
  BS: [FU, { code: 'DL', title: 'Deliverables' }, { code: 'CL', title: 'Client & decision makers' }, { code: 'CN', title: 'Consultants' }, { code: 'PM', title: 'PM & fees' }, { code: 'CO', title: 'CA & closeout' }, DC],
  UC: [FU, { code: 'LA', title: 'Two-week look-ahead' }, { code: 'SS', title: 'Site & safety' }, { code: 'SB', title: 'Subs & procurement' }, { code: 'RF', title: 'RFIs & submittals' }, { code: 'CO', title: 'Change orders & billing' }, { code: 'IC', title: 'Inspections & closeout' }, DC],
  VN: [FU, { code: 'DE', title: 'Deals' }, { code: 'CP', title: 'Capital' }, { code: 'LG', title: 'Legal' }, DC],
  SK: [FU, DC],
  OP: [FU, DC],
};

/** Task list name -> topic, checked in this order (first match wins). Anything else is a Follow-up. */
const DEFAULT_LIST_RULES: Record<Tier1Code, [string, RegExp][]> = {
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
  SK: [],
  OP: [],
};

const DECISION_WORDS = '/^(decide|confirm|select|approve)\\b/, sign-off, signoff, sign off, /\\bfreeze\\b/';

/** A regex source split into Agenda Setup words: plain words as they are, anything with regex syntax as /…/. */
function wordsOf(re: RegExp): string {
  return re.source.split('|').map((alt) => (/^[a-z0-9 &'.-]+$/i.test(alt) ? alt : `/${alt}/`)).join(', ');
}

/** The rows the Agenda Setup tab starts with (today's built-in topics and words). */
export function defaultSetupRows(): AgendaSetupRow[] {
  const out: AgendaSetupRow[] = [];
  for (const dept of TIER1_CODES) {
    const rules = DEFAULT_LIST_RULES[dept];
    for (const t of DEFAULT_TOPICS[dept]) {
      const at = rules.findIndex(([c]) => c === t.code);
      out.push({
        dept, topic: t.code, title: t.title,
        list_words: rules.filter(([c]) => c === t.code).map(([, re]) => wordsOf(re)).join(', '),
        task_words: t.code === 'DC' ? DECISION_WORDS : '',
        // The built-in rules' own order (Decisions first by task name; Follow-ups is the fallback).
        check: t.code === 'DC' ? '1' : at >= 0 ? String(at + 2) : '',
      });
    }
  }
  return out;
}

/** Split a words cell on commas, keeping /regex/ entries whole (they may hold commas). */
export function splitWords(cell: string): string[] {
  const out: string[] = [];
  let i = 0;
  const s = cell || '';
  while (i < s.length) {
    while (i < s.length && /[\s,]/.test(s[i])) i++;
    if (i >= s.length) break;
    if (s[i] === '/') {
      let j = i + 1;
      while (j < s.length && !(s[j] === '/' && s[j - 1] !== '\\' && /^\s*(,|$)/.test(s.slice(j + 1)))) j++;
      out.push(s.slice(i, j + 1).trim());
      i = j + 1;
    } else {
      const j = s.indexOf(',', i);
      out.push(s.slice(i, j < 0 ? s.length : j).trim());
      i = j < 0 ? s.length : j + 1;
    }
  }
  return out.filter(Boolean);
}

function compileWords(cell: string): RegExp[] {
  const out: RegExp[] = [];
  for (const w of splitWords(cell)) {
    try {
      if (w.length > 2 && w.startsWith('/') && w.endsWith('/')) out.push(new RegExp(w.slice(1, -1), 'i'));
      else out.push(new RegExp(w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'));
    } catch { /* a broken /regex/ on the sheet is skipped */ }
  }
  return out;
}

export interface SetupTopic extends AgendaTopic { list: RegExp[]; name: RegExp[]; phase: RegExp[]; check: number }
export type AgendaSetup = Record<Tier1Code, SetupTopic[]>;

/** Build the topics per department from the tab's rows; a department with no rows keeps the defaults. */
export function compileSetup(rows: AgendaSetupRow[] | null | undefined): AgendaSetup {
  const out = {} as AgendaSetup;
  const all = rows && rows.length ? rows : [];
  const defaults = defaultSetupRows();
  for (const dept of TIER1_CODES) {
    const mine = all.filter((r) => tier1Of(r.dept) === dept);
    const src = mine.length ? mine : defaults.filter((r) => r.dept === dept);
    const seen = new Set<string>();
    out[dept] = [];
    for (const r of src) {
      const code = r.topic.trim().toUpperCase();
      if (!/^[A-Z]{2}$/.test(code) || seen.has(code)) continue;
      seen.add(code);
      const n = Number.parseFloat(r.check);
      out[dept].push({ code, title: r.title.trim() || code, list: compileWords(r.list_words), name: compileWords(r.task_words), phase: compileWords(r.phase_words || ''), check: Number.isFinite(n) ? n : Infinity });
    }
    if (!out[dept].length) out[dept] = [{ ...FU, list: [], name: [], phase: [], check: Infinity }];
  }
  return out;
}

/** The Tier 1 department whose topics a project uses (Opportunities share their parent's; HC is VN). */
export function topicDept(dept: Dept | null): Tier1Code | null {
  return tier1Of(dept);
}

/** The standing topic a Zoho task belongs to: task name words first, then phase words, then task list words, else Follow-ups. */
export function topicForTask(topics: SetupTopic[], tasklist: string, task: string, phase = ''): string {
  const name = task.trim();
  const ordered = topics.map((t, i) => ({ t, i })).sort((a, b) => a.t.check - b.t.check || a.i - b.i).map((x) => x.t);
  for (const t of ordered) if (t.name.some((re) => re.test(name))) return t.code;
  if (phase && !/^none$/i.test(phase.trim())) for (const t of ordered) if (t.phase.some((re) => re.test(phase))) return t.code;
  for (const t of ordered) if (t.list.some((re) => re.test(tasklist || ''))) return t.code;
  return topics.some((t) => t.code === 'FU') ? 'FU' : topics[0]?.code || 'FU';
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
